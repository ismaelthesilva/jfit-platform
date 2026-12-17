/* Buying a plan with Stripe: the pure parts, then a server in CLOUD_MODE against a stand-in. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { formEncode, checkStripeSignature, readSubscription } from '../billing/stripe.js';
import { cloudWorld } from './cloud-server.mjs';
import { fakeStripe } from './fake-stripe.mjs';
import { openDb } from '../storage/pg/db.js';

const WHSEC = 'whsec_' + 'w'.repeat(32);
const sign = (raw, ts = Math.floor(Date.now() / 1000), secret = WHSEC) => `t=${ts},v1=${crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex')}`;
const unix = iso => Math.floor(Date.parse(iso) / 1000);

test('nested values are form encoded the way Stripe reads them', () => {
  assert.equal(decodeURIComponent(formEncode({ a: { b: 1 }, c: ['x', 'y'], d: null, e: false }).toString()), 'a[b]=1&c[0]=x&c[1]=y&e=false');
});

test('a webhook signature is checked against the bytes and the time', () => {
  const now = Date.now(), ts = Math.floor(now / 1000);
  const ok = header => checkStripeSignature({ secret: WHSEC, header, raw: '{}', now });
  assert.equal(ok(sign('{}', ts)), true);
  assert.equal(ok(sign('{"a":1}', ts)), false);
  assert.equal(ok(sign('{}', ts - 600)), false);
  assert.equal(ok(sign('{}', ts, 'whsec_other')), false);
  assert.equal(ok(''), false);
});

test('a subscription reads as an entitlement', () => {
  const day = 86400, start = 1_800_000_000;
  const sub = (status, over = {}) => ({
    id: 'sub_1', customer: 'cus_1', status, metadata: { userId: 'u' },
    items: { data: [{ price: { metadata: { jfit_plan: 'pro' } }, current_period_start: start, current_period_end: start + 30 * day }] }, ...over
  });
  const at = s => new Date(s * 1000).toISOString();
  assert.equal(readSubscription(sub('active')).periodEndsAt, at(start + 30 * day));
  assert.equal(readSubscription(sub('trialing', { trial_end: start + day })).trialEndsAt, at(start + day));
  assert.equal(readSubscription(sub('past_due')).periodEndsAt, at(start + 7 * day), 'the unpaid period is not given away');
  assert.equal(readSubscription(sub('canceled', { ended_at: start + 5 })).periodEndsAt, at(start + 5));
  assert.equal(readSubscription(sub('unpaid')).status, 'expired');
  assert.equal(readSubscription(sub('incomplete')), null);
  assert.equal(readSubscription(sub('active', { metadata: {} })), null, 'not one of JFit’s');
});

async function world(t) {
  const stripe = await fakeStripe(t);
  const w = await cloudWorld(t);
  const env = { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_API_BASE: stripe.base, TRAINERS: '1', FIRST_USER_ADMIN: '1' };
  await w.start(env);
  await w.register('Boss');
  const ana = await w.register('Ana');
  assert.equal(ana.status, 200, JSON.stringify(ana.body) + w.log);
  const billing = async () => (await w.call('/api/billing', { cookie: ana.cookie })).body;
  const buy = (plan, interval = 'month') => w.call('/api/billing/checkout', { cookie: ana.cookie, body: { plan, interval } });
  // As Stripe calls: no Origin, no cookie.
  const hook = async (event, header) => {
    const raw = JSON.stringify(event);
    const r = await fetch(w.base + '/api/billing/stripe', { method: 'POST', body: raw, headers: { 'Content-Type': 'application/json', 'Stripe-Signature': header ?? sign(raw) } });
    return { status: r.status, body: await r.json() };
  };
  const last = path => stripe.calls.filter(c => c.path === path && c.method === 'POST').at(-1).params;
  return { w, env, stripe, ana, billing, buy, hook, last };
}
const changed = (id, sub) => ({ id, type: 'customer.subscription.updated', data: { object: { id: sub } } });

test('buying: Pro starts a trial with a card, once; Plus keeps its free days', async t => {
  const { w, stripe, ana, billing, buy, hook, last } = await world(t);
  const before = await billing();
  assert.equal(before.checkout, true);
  assert.equal(before.subscribed, false);
  assert.equal(before.proTrial, true);
  assert.deepEqual(before.prices.pro.month, { amount: 3900, currency: 'usd' });
  assert.equal((await w.call('/api/config')).body.allow_guest, false, 'no guests in the cloud');

  assert.equal((await buy('gold')).status, 400);
  assert.equal((await buy('pro')).body.url, 'https://checkout.example/session');
  let session = last('/v1/checkout/sessions');
  assert.equal(session['line_items[0][price]'], 'price_pro_month');
  assert.equal(session['subscription_data[trial_period_days]'], '30');
  assert.equal(session.payment_method_collection, 'always');
  assert.equal(session['subscription_data[metadata][userId]'], ana.user.id);

  await buy('plus', 'year');
  session = last('/v1/checkout/sessions');
  assert.equal(session['subscription_data[trial_period_days]'], undefined);
  assert.ok(Math.abs(Number(session['subscription_data[trial_end]']) - unix(before.trialEndsAt)) <= 1);
  assert.equal(stripe.customers.size, 1, 'one customer per account');

  stripe.subscribe('sub_1', { userId: ana.user.id, customer: 'cus_1' });
  assert.equal((await hook(changed('evt_1', 'sub_1'))).body.applied, true);
  const pro = await billing();
  assert.equal(pro.plan, 'pro');
  assert.equal(pro.status, 'trialing');
  assert.equal(pro.subscribed, true);
  assert.equal(pro.proTrial, false);
  assert.deepEqual(pro.clients, { active: 0, limit: 20 });
  assert.equal((await w.call('/api/trainer/codes', { cookie: ana.cookie, body: {} })).status, 200, 'Pro trains others');
  assert.equal((await buy('plus')).body.code, 'already-subscribed');
  assert.equal((await w.call('/api/billing/portal', { cookie: ana.cookie, body: {} })).body.url, 'https://portal.example/session');
  assert.equal(last('/v1/billing_portal/sessions').configuration, 'bpc_jfit');

  // Canceled: view-only. A second Pro has no trial.
  stripe.subscribe('sub_1', { userId: ana.user.id, customer: 'cus_1', status: 'canceled', ended_at: Math.floor(Date.now() / 1000) - 1 });
  await hook(changed('evt_2', 'sub_1'));
  assert.equal((await billing()).canWrite, false);
  await buy('pro');
  assert.equal(last('/v1/checkout/sessions')['subscription_data[trial_period_days]'], undefined);

});

test('the webhook takes only what Stripe signed, and ignores what is not JFit’s', async t => {
  const { stripe, ana, billing, hook } = await world(t);
  stripe.subscribe('sub_1', { userId: ana.user.id, customer: 'cus_1', status: 'active' });
  assert.equal((await hook(changed('evt_1', 'sub_1'), 't=1,v1=00')).status, 401);
  assert.equal((await billing()).status, 'trialing');
  stripe.subscribe('sub_other', { userId: ana.user.id, customer: 'cus_9', status: 'active', plan: 'bronze' });
  assert.deepEqual((await hook(changed('evt_2', 'sub_other'))).body, { ok: true, ignored: true });
  stripe.down = true;
  assert.equal((await hook(changed('evt_3', 'sub_1'))).status, 502, 'Stripe delivers it again');
  stripe.down = false;
  assert.equal((await hook(changed('evt_3', 'sub_1'))).body.applied, true);
  // Another subscription ending does not take away the one that pays.
  stripe.subscribe('sub_2', { userId: ana.user.id, customer: 'cus_1', status: 'canceled', ended_at: 1 });
  assert.equal((await hook(changed('evt_4', 'sub_2'))).body.ignored, true);
  assert.equal((await billing()).canWrite, true);
});

test('one Pro trial per address: a second one, after deleting and signing up again, starts paying', async t => {
  const { w, env, stripe, ana, hook, last } = await world(t);
  stripe.subscribe('sub_1', { userId: ana.user.id, customer: 'cus_1' });
  await hook(changed('evt_1', 'sub_1'));
  const o = await w.call('/api/login/options', { body: {} });
  assert.equal((await w.call('/api/account/delete', { cookie: ana.cookie, body: { name: 'Ana', cid: o.body.cid, credential: ana.key.assertion(o.body.options.challenge) } })).status, 200);
  // One code a minute per address: the count is cleared rather than waited for.
  await w.stop();
  const db = await openDb(w.url);
  await db.query('delete from rate_limit_hits');
  await db.end();
  await w.start(env);
  const again = await w.register('Ana2', { email: 'ana@example.com' });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  stripe.subscribe('sub_2', { userId: again.user.id, customer: 'cus_2' });
  assert.equal((await hook(changed('evt_2', 'sub_2'))).body.applied, false);
  assert.equal(last('/v1/subscriptions/sub_2').trial_end, 'now');
});

test('deleting an account ends its subscription first, and keeps the account when it cannot', async t => {
  const { w, stripe, ana, buy } = await world(t);
  await buy('pro');
  // A passkey account proves itself again to delete.
  const remove = async () => {
    const o = await w.call('/api/login/options', { body: {} });
    return w.call('/api/account/delete', { cookie: ana.cookie, body: { name: 'Ana', cid: o.body.cid, credential: ana.key.assertion(o.body.options.challenge) } });
  };
  stripe.down = true;
  const kept = await remove();
  assert.equal(kept.status, 502, JSON.stringify(kept.body));
  assert.equal((await w.call('/api/billing', { cookie: ana.cookie })).status, 200, 'still there');
  stripe.down = false;
  assert.equal((await remove()).status, 200);
  assert.deepEqual(stripe.deleted, ['cus_1']);
});

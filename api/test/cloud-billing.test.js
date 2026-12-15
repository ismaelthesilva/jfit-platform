/* Plans and trials in CLOUD_MODE, end to end: the trial, view-only, the signed billing events and
   what a trainer needs; and nothing of it on a self-hosted server. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cloudWorld, ORIGIN, API } from './cloud-server.mjs';
import { boundPort, tempData } from './helpers.mjs';
import { sign } from '../billing/webhook.js';

const SECRET = 'b'.repeat(48);
const day = n => new Date(Date.now() + n * 86400000).toISOString();
let events = 0;

async function send(w, event, { secret = SECRET, ts = Math.floor(Date.now() / 1000), key } = {}) {
  const raw = JSON.stringify(event);
  // As billing sends it: a server's request, with no Origin and no cookie.
  const r = await fetch(w.base + '/api/billing/entitlements', {
    method: 'POST', body: raw,
    headers: { 'Content-Type': 'application/json', 'X-JFit-Timestamp': String(ts), 'X-JFit-Signature': sign(secret, ts, raw), 'Idempotency-Key': key ?? event.eventId }
  });
  return { status: r.status, body: await r.json() };
}
const change = (userId, over) => ({ eventId: 'evt_' + ++events, occurredAt: new Date().toISOString(), userId, plan: 'plus', status: 'expired', ...over });

async function world(t) {
  const w = await cloudWorld(t);
  await w.start({ BILLING_WEBHOOK_SECRET: SECRET, TRAINERS: '1', FIRST_USER_ADMIN: '1', JFIT_BILLING_URL: 'https://example.com/plans' });
  const boss = await w.register('Boss');
  const ana = await w.register('Ana');
  assert.equal(ana.status, 200, JSON.stringify(ana.body) + w.log);
  return { w, boss, ana };
}
const push = (w, who, state, baseRev = 0) => w.call('/api/data', { method: 'PUT', cookie: who.cookie, body: { state, baseRev } });

test('after the trial an account reads everything and changes nothing', async t => {
  const { w, boss, ana } = await world(t);
  const first = (await w.call('/api/billing', { cookie: ana.cookie })).body;
  assert.equal(first.canWrite, true);
  assert.equal(first.plan, 'plus');
  assert.equal(first.status, 'trialing');
  assert.ok(Date.parse(first.trialEndsAt) > Date.now() + 29 * 86400000);
  assert.equal(first.billingUrl, 'https://example.com/plans');
  assert.equal((await push(w, ana, { unit: 'kg' })).status, 200);

  const ended = change(ana.user.id);
  const sent = await send(w, ended);
  assert.equal(sent.status, 200, JSON.stringify(sent.body) + w.log);
  assert.equal(sent.body.applied, true);

  const refused = await push(w, ana, { unit: 'lb' }, 1);
  assert.equal(refused.status, 402);
  assert.equal(refused.body.code, 'view-only');
  assert.equal((await w.call('/api/coach/plan', { cookie: ana.cookie, body: {} })).body.code, 'view-only');
  const kept = (await w.call('/api/data', { cookie: ana.cookie })).body;
  assert.equal(kept.state.unit, 'kg', 'nothing is deleted');
  assert.equal(kept.rev, 1);
  assert.equal((await w.call('/api/billing', { cookie: ana.cookie })).body.reason, 'view-only');
  assert.equal((await w.call('/api/billing', { cookie: boss.cookie })).body.reason, 'admin');

  // Paying opens it again, and that survives a restart.
  await send(w, change(ana.user.id, { status: 'active', periodEndsAt: day(30), eventId: 'paid' }));
  await w.stop();
  await w.start({ BILLING_WEBHOOK_SECRET: SECRET });
  assert.equal((await push(w, ana, { unit: 'lb' }, 1)).status, 200);
  // The same delivery again gets the same answer and changes nothing.
  assert.equal((await send(w, ended)).body.applied, true);
  assert.equal((await w.call('/api/billing', { cookie: ana.cookie })).body.status, 'active');
  assert.equal((await w.call('/api/account/delete', { cookie: ana.cookie, body: { name: 'Ana' } })).status, 403, 'deleting stays behind its proof, not behind a plan');
});

test('the billing endpoint takes only what billing signed', async t => {
  const { w, ana } = await world(t);
  const e = change(ana.user.id);
  assert.equal((await send(w, e, { secret: 'x'.repeat(48) })).body.code, 'signature-invalid');
  assert.equal((await send(w, e, { ts: Math.floor(Date.now() / 1000) - 600 })).body.code, 'timestamp-stale');
  assert.equal((await send(w, e, { key: 'other' })).body.code, 'bad-request');
  assert.equal((await send(w, change('nobody'))).status, 404);
  assert.equal((await send(w, { ...e, padding: 'x'.repeat(20000) })).status, 413);
  assert.equal((await w.call('/api/billing', { cookie: ana.cookie })).body.status, 'trialing', 'none of them changed anything');
  assert.equal((await send(w, e)).status, 200);
  const reused = await send(w, { ...e, status: 'active' });
  assert.equal(reused.status, 409);
  assert.equal(reused.body.code, 'idempotency-mismatch');
  // By e-mail, and with an older state that arrives late.
  const byMail = await send(w, { ...change(undefined, { status: 'active', occurredAt: day(1) }), email: 'ANA@example.com' });
  assert.equal(byMail.body.userId, ana.user.id);
  assert.equal((await send(w, change(ana.user.id, { occurredAt: day(-1) }))).body.reason, 'stale');
});

test('training others takes Pro, and a client of a Pro trainer uses JFit free', async t => {
  const { w, ana } = await world(t);
  const tom = await w.register('Tom');
  assert.equal((await w.call('/api/trainer/codes', { cookie: tom.cookie, body: {} })).body.code, 'pro-required');
  await send(w, change(tom.user.id, { plan: 'pro', status: 'trialing', trialEndsAt: day(30) }));
  assert.deepEqual((await w.call('/api/billing', { cookie: tom.cookie })).body.clients, { active: 0, limit: 20 });

  const code = await w.call('/api/trainer/codes', { cookie: tom.cookie, body: {} });
  assert.equal(code.status, 200, JSON.stringify(code.body) + w.log);
  await send(w, change(ana.user.id));
  assert.equal((await push(w, ana, { unit: 'kg' })).status, 402);
  const preview = await w.call('/api/sharing/code', { cookie: ana.cookie, body: { code: code.body.code } });
  assert.equal(preview.status, 200, 'a view-only member can still connect');
  const linked = await w.call('/api/sharing/connect', { cookie: ana.cookie, body: { code: code.body.code, consent: preview.body.consent, scopes: { workouts: 'view' }, lang: 'en' } });
  assert.equal(linked.status, 200, JSON.stringify(linked.body));
  assert.equal((await push(w, ana, { unit: 'kg' })).status, 402, 'not before the trainer says yes');

  // A trainer whose plan lapsed cannot take anyone on.
  await send(w, change(tom.user.id, { plan: 'pro', status: 'expired' }));
  const answer = () => w.call('/api/trainer/requests/answer', { cookie: tom.cookie, body: { id: linked.body.id, accept: true } });
  assert.equal((await answer()).body.code, 'pro-required');
  await send(w, change(tom.user.id, { plan: 'pro', status: 'active', extraClients: 10 }));
  assert.equal((await answer()).status, 200);
  assert.deepEqual((await w.call('/api/billing', { cookie: tom.cookie })).body.clients, { active: 1, limit: 30 });
  assert.equal((await w.call('/api/billing', { cookie: ana.cookie })).body.reason, 'covered');
  assert.equal((await push(w, ana, { unit: 'kg' })).status, 200);
});

test('a self-hosted server has no billing and refuses nothing', async t => {
  const data = tempData();
  let log = '';
  const child = spawn(process.execPath, ['server.js'], { cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', DATA_DIR: data, ORIGIN, RP_ID: 'localhost', BILLING_WEBHOOK_SECRET: SECRET } });
  child.stdout.on('data', d => log += d);
  child.stderr.on('data', d => log += d);
  t.after(() => child.kill('SIGTERM'));
  const base = `http://127.0.0.1:${await boundPort(child, () => log)}`;
  assert.equal((await fetch(base + '/api/billing')).status, 404);
  assert.equal((await fetch(base + '/api/billing/entitlements', { method: 'POST', body: '{}' })).status, 404);
});

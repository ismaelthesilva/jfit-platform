/* The plan rules, the signed billing events and the route lists, without a server. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migratedDb, wipe, silent } from './pg-helpers.mjs';
import { createWriteQueue } from '../storage/pg/queue.js';
import { createBillingStore } from '../billing/store.js';
import { createAccess } from '../billing/access.js';
import { rowAccess, clientsOf, trialEnd, PRO_CLIENTS } from '../billing/plans.js';
import { sign, checkSignature, parseEvent, applyEvent } from '../billing/webhook.js';
import { NEEDS_PLAN, NEEDS_PRO, ALWAYS_OPEN, isOpen } from '../billing/gate.js';

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOW = Date.parse('2027-03-01T12:00:00Z');
const at = days => new Date(NOW + days * 86400000).toISOString();

test('a row allows changes while it is active, in trial, or paid up to a later day', () => {
  assert.equal(rowAccess(null, NOW), false);
  assert.equal(rowAccess({ plan: 'free', status: 'active' }, NOW), false);
  assert.equal(rowAccess({ plan: 'plus', status: 'active' }, NOW), true);
  assert.equal(rowAccess({ plan: 'plus', status: 'expired', periodEndsAt: at(9) }, NOW), false);
  for (const [status, field] of [['trialing', 'trialEndsAt'], ['past_due', 'periodEndsAt'], ['canceled', 'periodEndsAt']]) {
    assert.equal(rowAccess({ plan: 'pro', status, [field]: at(1) }, NOW), true, status);
    assert.equal(rowAccess({ plan: 'pro', status, [field]: at(-1) }, NOW), false, status);
    assert.equal(rowAccess({ plan: 'pro', status }, NOW), false, status);
  }
  assert.equal(trialEnd(NOW), at(30));
});

test('clients are members with an active trainer grant, each counted once', () => {
  const g = (memberId, extra = {}) => ({ memberId, kind: 'trainer', granteeId: 't', status: 'active', ...extra });
  assert.equal(clientsOf([g('a'), g('a'), g('b'), g('c', { status: 'pending' }), g('d', { kind: 'lead' }), g('e', { granteeId: 'other' })], 't').size, 2);
});

async function world(t) {
  const db = await migratedDb();
  await wipe(db);
  const queue = createWriteQueue({ log: silent });
  const open = () => createBillingStore({ db, queue });
  const store = await open();
  const users = new Map();
  const org = { grants: [], gyms: [], staff: [] };
  const user = (id, extra = {}) => { const u = { id, email: `${id}@example.com`, emailVerifiedAt: at(-1), ...extra }; users.set(id, u); return u; };
  const emailHash = e => 'h:' + e;
  let now = NOW;
  const access = createAccess({
    store, emailHash, userById: id => users.get(id) || null, isExempt: u => !!u.admin, now: () => now,
    org: { get: () => org, gym: id => org.gyms.find(x => x.id === id), staffOf: (gymId, userId) => org.staff.some(s => s.gymId === gymId && s.userId === userId) }
  });
  t.after(async () => { await queue.idle(); await db.end(); });
  return { db, queue, open, store, access, org, user, emailHash, later: days => { now += days * 86400000; } };
}

test('an account starts a 30 day trial, then is view-only', async t => {
  const w = await world(t);
  const ana = w.user('ana');
  assert.deepEqual(w.access.of(ana), { canWrite: true, reason: 'trialing' });
  assert.equal(w.store.get('ana').trialEndsAt, at(30));
  w.later(31);
  assert.deepEqual(w.access.of(ana), { canWrite: false, reason: 'view-only' });
  assert.deepEqual(w.access.of(w.user('boss', { admin: true })), { canWrite: true, reason: 'admin' });
  await w.queue.idle();
  const again = await w.open();
  assert.deepEqual(again.get('ana'), { ...w.store.get('ana'), clientLimit: null, stripeCustomerId: null, stripeSubscriptionId: null, occurredAt: null });
  assert.equal(again.claim('h:ana@example.com', 'plus').userId, 'ana');
});

test('one trial per confirmed address, also after the account is deleted', async t => {
  const w = await world(t);
  w.access.ensureRow(w.user('first'));
  w.store.remove('first');
  const second = w.user('second', { email: 'first@example.com' });
  assert.deepEqual(w.access.of(second), { canWrite: false, reason: 'view-only' });
  assert.equal(w.store.get('second').status, 'expired');
  // An imported account without a confirmed address still gets its month.
  assert.equal(w.access.of(w.user('old', { email: null, emailVerifiedAt: null })).canWrite, true);
});

test('members of a Pro trainer use it free, and a trainer takes on 20 clients plus the extras', async t => {
  const w = await world(t);
  const coach = w.user('coach'), member = w.user('member');
  w.access.ensureRow(member);
  assert.equal(w.access.refuseClient(coach, 'member').body.code, 'pro-required');
  w.store.save('coach', { plan: 'pro', status: 'active', clientLimit: PRO_CLIENTS });
  w.later(31);
  assert.equal(w.access.of(member).canWrite, false);
  w.org.grants.push({ kind: 'trainer', memberId: 'member', granteeId: 'coach', status: 'active' });
  assert.deepEqual(w.access.of(member), { canWrite: true, reason: 'covered' });
  // A studio grant covers only while the trainer still works there.
  w.org.grants[0].gymId = 'g1';
  w.org.gyms.push({ id: 'g1' });
  assert.equal(w.access.of(member).canWrite, false);
  w.org.staff.push({ gymId: 'g1', userId: 'coach' });
  assert.equal(w.access.of(member).canWrite, true);

  for (let i = 1; i < 20; i++) w.org.grants.push({ kind: 'trainer', memberId: 'm' + i, granteeId: 'coach', status: 'active' });
  assert.equal(w.access.refuseClient(coach, 'member'), null, 'already a client');
  assert.deepEqual(w.access.refuseClient(coach, 'new').body, { error: 'your plan has no room for another client', code: 'client-limit', limit: 20, active: 20 });
  w.store.save('coach', { plan: 'pro', status: 'active', clientLimit: 30 });
  assert.equal(w.access.refuseClient(coach, 'new'), null);
  w.store.save('coach', { plan: 'pro', status: 'canceled', periodEndsAt: at(1), clientLimit: 30 });
  assert.equal(w.access.of(member).canWrite, false, 'the trainer stopped paying');
  assert.equal(w.org.grants.length, 20, 'and nothing was removed');
});

test('a signature holds for one body, one secret and five minutes', () => {
  const secret = 's'.repeat(32), raw = '{"a":1}', ts = String(NOW / 1000);
  const headers = { 'x-jfit-timestamp': ts, 'x-jfit-signature': sign(secret, ts, raw) };
  const check = (over = {}) => checkSignature({ secret, headers, raw, now: NOW, ...over });
  assert.equal(check(), null);
  assert.equal(check({ now: NOW + 299000 }), null);
  assert.equal(check({ now: NOW + 301000 }), 'timestamp-stale');
  assert.equal(check({ now: NOW - 301000 }), 'timestamp-stale');
  assert.equal(check({ raw: '{"a":2}' }), 'signature-invalid');
  assert.equal(check({ secret: 't'.repeat(32) }), 'signature-invalid');
  assert.equal(check({ headers: { 'x-jfit-timestamp': ts } }), 'signature-invalid');
});

const event = over => ({ eventId: 'evt_1', occurredAt: at(0), userId: 'ana', plan: 'pro', status: 'active', ...over });

test('only a whole event is read', () => {
  assert.equal(parseEvent(JSON.stringify(event())).eventId, 'evt_1');
  for (const over of [{ eventId: '' }, { occurredAt: 'yesterday' }, { plan: 'gold' }, { status: 'on' }, { userId: undefined }, { status: 'trialing' }, { extraClients: -1 }, { extraClients: 1.5 }]) {
    assert.equal(parseEvent(JSON.stringify(event(over))), null, JSON.stringify(over));
  }
  assert.equal(parseEvent('nope'), null);
  assert.equal(parseEvent('[]'), null);
});

test('events set the row, an older one never replaces a newer one, and a plan is tried once', async t => {
  const w = await world(t);
  const ana = w.user('ana');
  const apply = over => applyEvent({ store: w.store, emailHash: w.emailHash, user: ana, event: parseEvent(JSON.stringify(event(over))), bodyHash: 'x', now: NOW });
  const trial = apply({ eventId: 'e1', status: 'trialing', trialEndsAt: at(30), extraClients: 10 });
  assert.equal(trial.applied, true);
  assert.equal(trial.entitlement.clientLimit, 30);
  assert.equal(apply({ eventId: 'e2', status: 'trialing', trialEndsAt: at(31), occurredAt: at(1) }).applied, true, 'the running trial, updated');
  assert.equal(apply({ eventId: 'e3', occurredAt: at(-1), status: 'expired' }).reason, 'stale');
  assert.equal(w.store.get('ana').status, 'trialing');
  w.store.save('ana', { ...w.store.get('ana'), status: 'expired' }, { claim: { hash: 'h:ana@example.com', plan: 'pro', endsAt: at(-1) } });
  assert.equal(apply({ eventId: 'e4', occurredAt: at(2), status: 'trialing', trialEndsAt: at(40) }).reason, 'trial-used');
  assert.equal(apply({ eventId: 'e5', occurredAt: at(3), status: 'active' }).applied, true, 'paying is always possible');
  await w.queue.idle();
  assert.equal((await w.store.event('e1')).result.applied, true);
  assert.equal(await w.store.event('nothing'), null);
});

test('every route that changes something is open, needs a plan or needs Pro', () => {
  const spec = fs.readFileSync(path.join(API, 'openapi.yaml'), 'utf8');
  const paths = spec.slice(spec.indexOf('\npaths:'), spec.indexOf('\ncomponents:'));
  const changing = [];
  let route = null;
  for (const line of paths.split('\n')) {
    const p = /^ {2}(\/[^:]*(?:\.ics)?):\s*$/.exec(line);
    if (p) { route = p[1]; continue; }
    const m = /^ {4}(post|put|patch|delete):/.exec(line);
    if (m && route) changing.push(`${m[1].toUpperCase()} ${route}`);
  }
  assert.ok(changing.length > 80, String(changing.length));
  const lists = key => [NEEDS_PLAN.has(key), NEEDS_PRO.has(key), isOpen(key)].filter(Boolean).length;
  assert.deepEqual(changing.filter(k => lists(k) !== 1), []);
  assert.deepEqual([...NEEDS_PLAN, ...NEEDS_PRO, ...ALWAYS_OPEN].filter(k => !changing.includes(k)), [], 'and the lists name no route that is not there');
});

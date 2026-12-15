/* End to end in CLOUD_MODE on PGlite: accounts, the training document with its revisions, a
   trainer connection, restarts, and the refusals to boot. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { cloudWorld, API } from './cloud-server.mjs';
import { openPostgresBackend } from '../storage/pg/backend.js';
import { openDb } from '../storage/pg/db.js';
import { createBillingStore } from '../billing/store.js';
import { createOrgStore } from '../trainers/org-store.js';
import { currentConsent } from '../consent.js';
import { silent } from './pg-helpers.mjs';

// The server is stopped while the test looks at its database: PGlite takes one process at a time.
async function inDb(world, fn) {
  const db = await openDb(world.url);
  try { return await fn(db); } finally { await db.end(); }
}

test('an account and its document live in Postgres, with the same revision rules', async t => {
  const w = await cloudWorld(t);
  await w.start();
  const a = await w.register('Ana');
  assert.equal(a.status, 200, JSON.stringify(a.body) + w.log);
  const state = { unit: 'kg', workouts: [{ id: 'w1', d: '2026-01-01', note: 'x\u0000y' }], routines: [] };
  const first = await w.call('/api/data', { method: 'PUT', cookie: a.cookie, body: { state } });
  assert.equal(first.status, 200, JSON.stringify(first.body) + w.log);
  const second = await w.call('/api/data', { method: 'PUT', cookie: a.cookie, body: { state: { ...state, unit: 'lb' }, baseRev: first.body.rev } });
  assert.equal(second.status, 200);
  const stale = await w.call('/api/data', { method: 'PUT', cookie: a.cookie, body: { state, baseRev: first.body.rev } });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.rev, second.body.rev);
  assert.equal(stale.body.state.unit, 'lb');

  await w.stop();
  assert.ok(!fs.existsSync(path.join(w.dataDir, 'db.json')), 'no account file');
  assert.ok(!fs.existsSync(path.join(w.dataDir, 'secret')), 'no secret file');
  assert.deepEqual(fs.readdirSync(w.dataDir).filter(f => f.startsWith('state-')), []);
  await inDb(w, async db => {
    assert.equal((await db.query('select name from users')).rows[0].name, 'Ana');
    assert.equal(Number((await db.query('select rev from user_state')).rows[0].rev), second.body.rev);
    assert.ok((await db.query("select 1 from audit_events where ev = 'auth.register.ok'")).rows.length);
    // Something else wrote the document while the server was down.
    await db.query(`update user_state set doc = '{"_rev":41,"unit":"kg","workouts":[],"routines":[]}', rev = 41`);
  });

  await w.start();
  const read = await w.call('/api/data', { cookie: a.cookie });
  assert.equal(read.status, 200);
  assert.equal(read.body.state._rev, 41, 'the session and the document survive a restart');
});

test('a trainer connects to a member, and it is stored', async t => {
  const w = await cloudWorld(t);
  await w.start({ TRAINERS: '1' });
  const coach = await w.register('Coach');
  const member = await w.register('Mel');
  await w.stop();
  await inDb(w, async db => {
    const b = await openPostgresBackend({ db, log: silent });
    createOrgStore({ store: b.org }).setFreeTrainer(coach.user.id, true);
    // Training others takes Pro (test/cloud-billing.test.js).
    (await createBillingStore({ db: b.db, queue: b.queue })).save(coach.user.id, { plan: 'pro', status: 'active' });
    await b.queue.idle();
  });
  await w.start({ TRAINERS: '1' });
  const code = await w.call('/api/trainer/codes', { cookie: coach.cookie, body: {} });
  assert.equal(code.status, 200, JSON.stringify(code.body));
  const { v, hash } = currentConsent('trainer');
  const linked = await w.call('/api/sharing/connect', { cookie: member.cookie, body: { code: code.body.code, consent: { v, hash }, scopes: { workouts: 'view' }, lang: 'en' } });
  assert.equal(linked.status, 200, JSON.stringify(linked.body));
  const ok = await w.call('/api/trainer/requests/answer', { cookie: coach.cookie, body: { id: linked.body.id, accept: true } });
  assert.equal(ok.body.status, 'active');
  await w.stop();
  await inDb(w, async db => {
    const g = (await db.query('select status, member_id, grantee_id from grants')).rows[0];
    assert.deepEqual([g.status, g.member_id, g.grantee_id], ['active', member.user.id, coach.user.id]);
    assert.equal((await db.query('select count(*) as n from consents')).rows[0].n.toString(), '1');
    assert.ok((await db.query('select 1 from share_log where user_id = $1', [member.user.id])).rows.length);
  });
});

test('CLOUD_MODE does not start on a database without the migrations, or without its secrets', async t => {
  const w = await cloudWorld(t);
  const boot = env => new Promise(resolve => {
    const child = spawn(process.execPath, ['server.js'], { cwd: API, env: { ...process.env, ...w.env, ...env } });
    let out = '';
    child.stdout.on('data', d => out += d);
    child.stderr.on('data', d => out += d);
    child.on('exit', code => resolve({ code, out }));
  });
  const bare = await boot({ JFIT_DATABASE_URL: 'pglite:' + path.join(w.root, 'empty') });
  assert.equal(bare.code, 1);
  assert.match(bare.out, /migrations are not applied/);
  const unreachable = await boot({ JFIT_DATABASE_URL: 'postgres://u:hunter2@127.0.0.1:1/none' });
  assert.equal(unreachable.code, 1);
  assert.match(unreachable.out, /cannot be reached/);
  assert.ok(!unreachable.out.includes('hunter2'));
  const unsecured = await boot({ APP_SECRET: '' });
  assert.equal(unsecured.code, 1);
  assert.match(unsecured.out, /APP_SECRET/);
});

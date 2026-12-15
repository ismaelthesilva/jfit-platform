/* Sign-up and recovery by e-mail in CLOUD_MODE, end to end; and nothing of it on a self-hosted
   server. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { cloudWorld, ORIGIN, API } from './cloud-server.mjs';
import { softPasskey, boundPort, tempData } from './helpers.mjs';

const from = ip => ({ 'X-Forwarded-For': ip });

test('an account is only made for a confirmed address, one per address', async t => {
  const w = await cloudWorld(t);
  await w.start();
  assert.equal((await w.call('/api/config')).body.cloud, true);
  assert.equal((await w.call('/api/register/options', { body: { name: 'Ana' } })).body.code, 'email-unverified');
  assert.equal((await w.call('/api/register/password', { body: { name: 'Ana', password: 'correct horse battery' } })).status, 404);

  const a = await w.register('Ana', { email: 'Ana@Example.com' });
  assert.equal(a.status, 200, JSON.stringify(a.body) + w.log);
  assert.equal(w.mails().at(-1).to, 'ana@example.com');

  const again = await w.confirm('ana@example.com');
  // within a minute of the first code
  assert.equal(again.status, 429);
  assert.equal(again.body.code, 'rate-limited');
  assert.ok(again.body.retryAfter > 0);

  const locked = await w.call('/api/account/email', { cookie: a.cookie, body: { email: 'x@example.com' } });
  assert.equal(locked.status, 404, 'the confirmed address cannot be changed');
});

test('the answers do not tell whether an address has an account', async t => {
  const w = await cloudWorld(t);
  await w.start();
  await w.register('Ana');
  await w.stop();
  await w.start();   // the minute between two codes is in the database, so use other addresses below
  const known = await w.call('/api/email/start', { body: { email: 'bea@example.com' }, headers: from('10.9.0.1') });
  const unknown = await w.call('/api/email/start', { body: { email: 'nobody@example.com' }, headers: from('10.9.0.2') });
  assert.deepEqual(known.body, unknown.body);
  assert.equal(known.status, unknown.status);
  assert.equal(w.mails().length, 3);
  const bad = await w.call('/api/email/verify', { body: { email: 'bea@example.com', code: '000000x' }, headers: from('10.9.0.3') });
  assert.equal(bad.status, 400);
  assert.match(bad.body.code, /^code-/);
  assert.equal((await w.call('/api/email/start', { body: { email: 'not an address' } })).body.code, 'email-invalid');
});

test('recovery by e-mail adds a passkey and ends every earlier session', async t => {
  const w = await cloudWorld(t);
  await w.start();
  // signed up without waiting out the minute: an imported account with an unconfirmed address
  const a = await w.register('Ana', { email: 'ana@example.com' });
  await w.stop();
  const { openDb } = await import('../storage/pg/db.js');
  const db = await openDb(w.url);
  await db.query('delete from rate_limit_hits');
  await db.end();
  await w.start();

  const c = await w.confirm('ana@example.com', 'recover');
  assert.equal(c.status, 200, JSON.stringify(c.body) + w.log);
  assert.deepEqual([c.body.account, c.body.name], [true, 'Ana']);
  assert.equal((await w.call('/api/register/options', { body: { name: 'Ana 2', ticket: c.body.ticket } })).body.code, 'account-exists');

  const key = softPasskey(ORIGIN);
  const o = await w.call('/api/email/recover/options', { body: { ticket: c.body.ticket } });
  assert.equal(o.status, 200);
  const v = await w.call('/api/email/recover/verify', { body: { cid: o.body.cid, credential: key.attestation(o.body.options.challenge) } });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.equal(v.body.user.id, a.user.id);
  assert.equal((await w.call('/api/me', { cookie: a.cookie })).status, 401, 'the old session ended');
  assert.equal((await w.call('/api/me', { cookie: v.cookie })).status, 200);
  assert.equal((await w.call('/api/email/recover/options', { body: { ticket: c.body.ticket } })).status, 403, 'the ticket is used');

  // the new passkey signs in
  const l = await w.call('/api/login/options', { body: {} });
  const in2 = await w.call('/api/login/verify', { body: { cid: l.body.cid, credential: key.assertion(l.body.options.challenge) } });
  assert.equal(in2.status, 200, JSON.stringify(in2.body));
  await w.stop();
  const audit = await openDb(w.url);
  const rows = (await audit.query('select data::text as d from audit_events')).rows.map(r => r.d).join();
  await audit.end();
  assert.match(rows, /auth\.recovery\.ok/);
  assert.ok(!rows.includes('@'), 'no address in the activity log');
});

test('CLOUD_MODE needs a mailer', async t => {
  const w = await cloudWorld(t);
  const child = spawn(process.execPath, ['server.js'], { cwd: API, env: { ...process.env, ...w.env, JFIT_MAILER: '', RESEND_API_KEY: '' } });
  let out = '';
  child.stderr.on('data', d => out += d);
  assert.equal(await new Promise(r => child.on('exit', r)), 1);
  assert.match(out, /needs a mailer/);
});

test('a self-hosted server has none of it', async t => {
  const dir = tempData();
  const child = spawn(process.execPath, ['server.js'], { cwd: API, env: { ...process.env, PORT: '0', DATA_DIR: dir, ORIGIN, RP_ID: 'localhost', CLOUD_MODE: '', JFIT_DATABASE_URL: '' } });
  t.after(() => { child.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${await boundPort(child)}`;
  for (const p of ['/api/email/start', '/api/email/verify', '/api/email/recover/options', '/api/email/recover/verify']) {
    const r = await fetch(base + p, { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 404, p);
  }
  assert.equal((await (await fetch(base + '/api/config')).json()).cloud, undefined);
  const o = await fetch(base + '/api/register/options', { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: '{"name":"Ana"}' });
  assert.equal(o.status, 200, 'sign-up needs no e-mail');
  assert.ok(fs.existsSync(path.join(dir, 'secret')));
});

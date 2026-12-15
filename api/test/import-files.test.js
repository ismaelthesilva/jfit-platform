/* The one-shot importer (storage/import-files.js): a self-hosted folder into Postgres. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { importData } from '../storage/import-files.js';
import { openPostgresBackend } from '../storage/pg/backend.js';
import { migratedDb, wipe, silent } from './pg-helpers.mjs';

let db;
before(async () => { db = await migratedDb(); });
after(async () => { await db.end(); });

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jfit-import-'));
  const put = (f, v) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v)); };
  put('db.json', { users: [{ id: 'u1', name: 'Ana', email: 'a@x.ch' }], creds: [{ id: 'c1', userId: 'u1', publicKey: 'k' }], subs: [], invites: [] });
  put('state-u1.json', { _rev: 7, workouts: [] });
  put('state-ghost.json', { _rev: 1 });
  put('watch-u1.json', { snapshot: 1 });
  put('share/u1.json', { log: [] });
  put('org.json', { v: 1, trainers: [{ userId: 'u1', since: 1700000000000, until: null }] });
  put('integrations/u-u1.json', { v: 1, connections: [{ id: 'i1' }] });
  put('coach.json', { enabled: false });
  put('coach-auth-u1.json', { data: 'sealed' });
  put('coach/u1.json', { history: [] });
  put('audit.log', '{"id":1,"ts":1,"ev":"auth.register.ok"}\n');
  return dir;
}
const snapshot = dir => fs.readdirSync(dir, { recursive: true }).sort().map(f => {
  const full = path.join(dir, f);
  return fs.statSync(full).isFile() ? `${f}:${fs.readFileSync(full, 'utf8')}` : f;
});
const run = (dir, over = {}) => importData({ dataDir: dir, db, log: () => {}, ...over });

test('a dry run counts and writes nothing', async () => {
  await wipe(db);
  const dir = folder();
  const r = await run(dir, { dryRun: true });
  assert.equal(r.count.users, 1);
  assert.equal(r.count.state, 1);
  assert.equal((await db.query('select count(*) as n from users')).rows[0].n.toString(), '0');
});

test('it imports everything once, leaves the source alone, and never overwrites', async () => {
  await wipe(db);
  const dir = folder();
  const before = snapshot(dir);
  const first = await run(dir);
  assert.deepEqual(Object.keys(first.count).sort(), ['audit events', 'coach credentials', 'coach records', 'coach settings', 'creds', 'integrations', 'org rows', 'share', 'state', 'users', 'watch']);
  assert.ok(first.skipped.some(s => s.includes('ghost')));
  assert.deepEqual(snapshot(dir), before);

  await db.query(`update user_state set doc = '{"_rev":9}', rev = 9`);
  const second = await run(dir);
  assert.deepEqual(second.count, {});

  const b = await openPostgresBackend({ db, log: silent });
  assert.equal(b.state.read('u1')._rev, 9);
  assert.equal(b.accounts.load().users[0].email, 'a@x.ch');
  assert.equal(b.org.load().trainers[0].userId, 'u1');
  assert.deepEqual(b.integrations.read('u1'), [{ id: 'i1' }]);
});

test('a folder without accounts is refused', async () => {
  await assert.rejects(run(fs.mkdtempSync(path.join(os.tmpdir(), 'jfit-none-'))), /no db\.json/);
});

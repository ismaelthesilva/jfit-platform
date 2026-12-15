/* The file adapters of the accounts, integrations, coach and audit stores (storage/*-file.js):
   the same files the server wrote inline. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFileAccountsAdapter, AccountsUnreadable } from '../storage/accounts-file.js';
import { createAccountsStore } from '../storage/accounts.js';
import { createFileIntegrationStore } from '../storage/integrations-file.js';
import { createFileCoachStore } from '../storage/coach-file.js';
import { createFileAuditStore } from '../storage/audit-file.js';
import { useBackend, stateStoreFor, coachStoreFor } from '../storage/backend.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jfit-files-'));
const mode = f => fs.statSync(f).mode & 0o777;

test('accounts: a new instance starts with empty lists and saves both files, private', () => {
  const file = path.join(tmp(), 'db.json');
  const store = createAccountsStore({ adapter: createFileAccountsAdapter({ file }) });
  assert.deepEqual(store.db, { users: [], creds: [], subs: [], invites: [], deviceLinks: [] });
  assert.ok(!fs.existsSync(file));
  const seen = [];
  const off = store.onSave(db => seen.push(db.users.length));
  store.db.users.push({ id: 'u1', name: 'Ana' });
  store.save();
  off();
  store.save();
  assert.deepEqual(seen, [1]);
  assert.equal(fs.readFileSync(file, 'utf8'), fs.readFileSync(file + '.bak', 'utf8'));
  assert.equal(mode(file), 0o600);
});

test('accounts: a cut-short file is kept aside and the copy used', () => {
  const file = path.join(tmp(), 'db.json');
  const a = createFileAccountsAdapter({ file });
  a.save({ users: [{ id: 'u1' }] });
  fs.writeFileSync(file, '{"users":[');
  assert.equal(a.load().users[0].id, 'u1');
  assert.ok(fs.readdirSync(path.dirname(file)).some(f => f.startsWith('db.json.unreadable-')));
});

test('accounts: with neither file readable it refuses', () => {
  const file = path.join(tmp(), 'db.json');
  fs.writeFileSync(file, 'nope');
  assert.throws(() => createFileAccountsAdapter({ file }).load(), AccountsUnreadable);
});

test('integrations: rows and the outbox round trip, nothing is made before init', () => {
  const dir = path.join(tmp(), 'integrations');
  const s = createFileIntegrationStore({ dir });
  assert.ok(!fs.existsSync(dir));
  s.init();
  assert.deepEqual(s.read('u1'), []);
  assert.equal(s.readOutbox(), null);
  s.write('u1', [{ id: 'c1' }]);
  s.writeOutbox({ jobs: [] });
  assert.deepEqual(s.read('u1'), [{ id: 'c1' }]);
  assert.deepEqual(s.readOutbox(), { jobs: [] });
  assert.equal(mode(path.join(dir, 'u-u1.json')), 0o600);
  s.write('u1', []);
  assert.ok(!fs.existsSync(path.join(dir, 'u-u1.json')));
  s.remove('u1');
});

test('coach: settings, credentials and job records round trip', () => {
  const dir = tmp();
  const s = createFileCoachStore({ dir });
  assert.equal(s.readConfig(), null);
  s.writeConfig({ enabled: true });
  assert.deepEqual(s.readConfig(), { enabled: true });
  assert.equal(mode(path.join(dir, 'coach.json')), 0o600);
  assert.equal(s.readAuth('u1'), null);
  s.writeAuth('u1', { data: 'sealed' });
  assert.deepEqual(s.readAuth('u1'), { data: 'sealed' });
  assert.ok(fs.existsSync(path.join(dir, 'coach-auth-u1.json')));
  assert.equal(s.removeAuth('u1'), true);
  assert.equal(s.removeAuth('u1'), false);
  assert.deepEqual(s.jobIds(), []);
  s.writeJob('u1', { history: [] });
  assert.deepEqual(s.jobIds(), ['u1']);
  assert.deepEqual(s.readJob('u1'), { history: [] });
  s.removeJob('u1');
  s.removeJob('u1');
  assert.equal(s.readJob('u1'), null);
});

test('audit: appended events are read back, a torn line is dropped, replace and clear', () => {
  const file = path.join(tmp(), 'audit.log');
  const s = createFileAuditStore({ file });
  assert.deepEqual(s.rows(), []);
  s.append({ id: 1, ev: 'a' });
  s.append({ id: 2, ev: 'b' });
  fs.appendFileSync(file, '{"id":3,');
  assert.deepEqual(s.rows().map(r => r.id), [1, 2]);
  s.replace([{ id: 2, ev: 'b' }]);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"id":2,"ev":"b"}\n');
  s.clear();
  s.clear();
  assert.ok(!fs.existsSync(file));
});

test('the backend hands out the file stores until another one is chosen', () => {
  const dir = tmp();
  assert.equal(stateStoreFor(dir), stateStoreFor(dir));
  assert.equal(coachStoreFor(dir), coachStoreFor(dir));
  const other = { state: {}, coach: {} };
  useBackend(other);
  assert.equal(stateStoreFor(dir), other.state);
  assert.equal(coachStoreFor(dir), other.coach);
  useBackend(null);
});

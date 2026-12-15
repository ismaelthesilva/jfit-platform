/* One set of expectations, run against the file adapters and the Postgres adapters (on PGlite).
   `open()` gives the stores; `settle()` waits for writes; `open()` again is a restart. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFileStateStore } from '../storage/state-file.js';
import { createFileWatchStore } from '../storage/watch-file.js';
import { createFileShareStore } from '../storage/share-file.js';
import { createFileAccountsAdapter } from '../storage/accounts-file.js';
import { createFileOrgStore } from '../storage/org-file.js';
import { createFileIntegrationStore } from '../storage/integrations-file.js';
import { createFileCoachStore } from '../storage/coach-file.js';
import { createFileAuditStore } from '../storage/audit-file.js';
import { createAccountsStore } from '../storage/accounts.js';
import { createOrgStore } from '../trainers/org-store.js';
import { createStore as createConnections } from '../integrations/store.js';
import { createOutbox } from '../integrations/outbox.js';
import { deriveKey } from '../integrations/crypto.js';
import { openPostgresBackend } from '../storage/pg/backend.js';
import { migratedDb, wipe, silent } from './pg-helpers.mjs';

let db;
before(async () => { db = await migratedDb(); });
after(async () => { await db.end(); });

const files = {
  name: 'files',
  async fresh() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jfit-conf-'));
    fs.mkdirSync(path.join(dir, 'integrations'));
    return async () => ({
      state: createFileStateStore({ dir }), watch: createFileWatchStore({ dir }),
      share: createFileShareStore({ dir: path.join(dir, 'share') }),
      accounts: createFileAccountsAdapter({ file: path.join(dir, 'db.json') }),
      org: createFileOrgStore({ file: path.join(dir, 'org.json') }),
      integrations: createFileIntegrationStore({ dir: path.join(dir, 'integrations') }),
      coach: createFileCoachStore({ dir }), audit: createFileAuditStore({ file: path.join(dir, 'audit.log') }),
      settle: async () => {}
    });
  }
};
const postgres = {
  name: 'postgres',
  async fresh() {
    await wipe(db);
    return async () => {
      const b = await openPostgresBackend({ db, log: silent });
      return { ...b, settle: () => b.queue.idle() };
    };
  }
};

const USERS = ['u1', 'a', 'b-2', 'evil'].map(id => ({ id, name: id, created: '2026-01-02T03:04:05.000Z' }));
// The per-member tables reference the account, so the accounts come first, as at sign-up.
async function withUsers(open) {
  const s = await open();
  createAccountsStore({ adapter: s.accounts });
  s.accounts.save({ users: USERS, creds: [], subs: [], invites: [], deviceLinks: [] });
  await s.settle();
  return s;
}

for (const impl of [files, postgres]) {
  for (const kind of ['state', 'watch', 'share']) {
    test(`${impl.name} ${kind}: write, read, restart, remove`, async () => {
      const open = await impl.fresh();
      const s = await withUsers(open);
      assert.equal(s[kind].read('u1'), null);
      assert.equal(s[kind].readStrict('u1'), null);
      assert.equal(s[kind].stat('u1'), null);
      const doc = { _rev: 1, note: 'a\u0000b é 💪 \ud800', list: [3, 1, 2] };
      s[kind].write('u1', JSON.stringify(doc));
      assert.deepEqual(s[kind].read('u1'), doc);
      const first = s[kind].stat('u1');
      s[kind].write('u1', JSON.stringify({ _rev: 2, note: 'longer than before, so the key moves' }));
      assert.notDeepEqual(s[kind].stat('u1'), first);
      await s.settle();
      const again = await open();
      assert.equal(again[kind].read('u1')._rev, 2);
      assert.deepEqual(again[kind].ids(), ['u1']);
      again[kind].remove('u1');
      again[kind].remove('u1');
      assert.equal(again[kind].read('u1'), null);
      await again.settle();
      assert.deepEqual((await open())[kind].ids(), []);
    });

    test(`${impl.name} ${kind}: ids are sanitised`, async () => {
      const s = await withUsers(await impl.fresh());
      s[kind].write('../evil', '{"x":1}');
      await s.settle();
      assert.deepEqual(s[kind].ids(), ['evil']);
      assert.deepEqual(s[kind].read('evil'), { x: 1 });
    });
  }

  test(`${impl.name} accounts: every field, order and list survives a restart`, async () => {
    const open = await impl.fresh();
    const s = await open();
    const store = createAccountsStore({ adapter: s.accounts });
    assert.deepEqual(store.db.users, []);
    store.db.users.push({ id: 'u2', name: 'Zed', email: 'z@x.ch', sv: 3, anything: { nested: [1] } });
    store.db.users.push({ id: 'u1', name: 'Ana\u0000', email: 'z@x.ch', admin: true, created: '2026-01-02T03:04:05.000Z' });
    store.db.creds.push({ id: 'c1', userId: 'u2', publicKey: 'k', counter: 4, transports: ['internal'], name: 'Phone' });
    store.db.creds.push({ id: 'orphan', userId: 'gone', publicKey: 'k' });
    store.db.subs.push({ endpoint: 'https://p/1', userId: 'u2', keys: { p256dh: 'a', auth: 'b' } });
    store.db.invites.push({ code: 'ABC', createdBy: 'u1', note: 'x' });
    store.db.deviceLinks.push({ h: 'hh', userId: 'u2', exp: 1790000000000 });
    store.db.apiTokens = [{ id: 't1', userId: 'u2', h: 'x', name: 'n', scopes: { workouts: 'read' } }];
    store.db.watchLinks = [{ h: 'w', userId: 'u2' }];
    store.save();
    await s.settle();
    const back = createAccountsStore({ adapter: (await open()).accounts }).db;
    assert.deepEqual(back, JSON.parse(JSON.stringify(store.db)));

    store.db.users = store.db.users.filter(u => u.id !== 'u2');
    store.db.creds = [];
    store.db.users[0].name = 'Anna';
    delete store.db.watchLinks;
    store.save();
    await s.settle();
    const later = createAccountsStore({ adapter: (await open()).accounts }).db;
    assert.deepEqual(later.users.map(u => u.name), ['Anna']);
    assert.deepEqual(later.creds, []);
    assert.equal(later.watchLinks, undefined);
  });

  test(`${impl.name} org: gyms, connections and consents survive a restart`, async () => {
    const open = await impl.fresh();
    const s = await open();
    const org = createOrgStore({ store: s.org });
    const gym = org.createGym({ name: 'Iron' });
    org.setStaff(gym.id, 't', 'trainer', true);
    org.setStaff(gym.id, 't', 'lead', true);
    org.setFreeTrainer('t', true);
    const { code } = org.createCode({ ownerId: 't', gymId: gym.id });
    const { grant } = org.connect({ memberId: 'm', code: org.findCode(code), scopes: { workouts: 'view' }, lang: 'en' });
    org.answer('t', grant.id, true);
    await s.settle();
    const back = createOrgStore({ store: (await open()).org });
    assert.deepEqual(back.get(), org.get());
    back.removeUser('m');
    await s.settle();
  });

  test(`${impl.name} integrations: connections and the outbox survive a restart`, async () => {
    const open = await impl.fresh();
    const s = await open();
    const key = deriveKey('s'.repeat(64));
    const conn = createConnections({ adapter: s.integrations, key });
    conn.add('u1', { id: 'c1', provider: 'webhook', secrets: { url: conn.seal('u1', 'c1', 'url', 'https://x') } });
    const box = createOutbox({ adapter: s.integrations, deliver: async () => ({ ok: true }) });
    box.enqueue({ id: 'j1', key: 'k1', uid: 'u1', conn: 'c1', provider: 'webhook', ev: 'workout', payload: { a: 1 } });
    await s.settle();
    const again = await open();
    const back = createConnections({ adapter: again.integrations, key });
    assert.equal(back.reveal('u1', back.get('u1', 'c1'), 'url'), 'https://x');
    assert.equal(createOutbox({ adapter: again.integrations, deliver: async () => ({ ok: true }) })
      .enqueue({ id: 'j2', key: 'k1', uid: 'u1' }), 'duplicate');
    back.remove('u1', 'c1');
    await again.settle();
    assert.deepEqual((await open()).integrations.read('u1'), []);
  });

  test(`${impl.name} coach: settings, credentials and jobs survive a restart`, async () => {
    const open = await impl.fresh();
    const s = await open();
    assert.equal(s.coach.readConfig(), null);
    s.coach.writeConfig({ enabled: true });
    s.coach.writeAuth('u1', { data: 'sealed' });
    s.coach.writeJob('u1', { history: [{ id: 'j' }] });
    await s.settle();
    const again = await open();
    assert.deepEqual(again.coach.readConfig(), { enabled: true });
    assert.deepEqual(again.coach.readAuth('u1'), { data: 'sealed' });
    assert.deepEqual(again.coach.jobIds(), ['u1']);
    assert.equal(again.coach.removeAuth('u1'), true);
    assert.equal(again.coach.removeAuth('u1'), false);
    again.coach.removeJob('u1');
    assert.equal(again.coach.readJob('u1'), null);
    await again.settle();
    assert.equal((await open()).coach.readJob('u1'), null);
  });

  test(`${impl.name} audit: events in order, retention and clear`, async () => {
    const open = await impl.fresh();
    const s = await open();
    for (const id of [1, 2, 3]) s.audit.append({ id, ts: 1000 + id, ev: 'auth.x', name: 'n' });
    await s.settle();
    const again = await open();
    assert.deepEqual(again.audit.rows().map(r => r.id), [1, 2, 3]);
    again.audit.replace(again.audit.rows().slice(1));
    await again.settle();
    assert.deepEqual((await open()).audit.rows().map(r => r.id), [2, 3]);
    again.audit.clear();
    again.audit.append({ id: 4, ts: 2000, ev: 'admin.audit.clear' });
    await again.settle();
    assert.deepEqual((await open()).audit.rows().map(r => r.id), [4]);
  });
}

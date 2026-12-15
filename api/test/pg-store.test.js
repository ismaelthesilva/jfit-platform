/* What only the Postgres adapters have: compare-and-set, undo of a refused write, held responses,
   and the checks at boot. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDb } from '../storage/pg/db.js';
import { openPostgresBackend, BootError } from '../storage/pg/backend.js';
import { Conflict } from '../storage/pg/mirror.js';
import { holdResponse } from '../storage/pg/http.js';
import { cloudConfig } from '../cloud.js';
import { migratedDb, wipe, silent } from './pg-helpers.mjs';

let db;
before(async () => { db = await migratedDb(); });
after(async () => { await db.end(); });

async function open(over = {}) {
  await wipe(db);
  await db.query("insert into users (id, name, name_key) values ('u1', 'u1', 'u1')");
  return openPostgresBackend({ db: { ...db, ...over }, log: silent });
}

test('a write made elsewhere is a conflict: memory takes the stored document', async () => {
  const b = await open();
  await b.queue.run(async ctx => {
    b.state.write('u1', '{"_rev":1}');
    await b.queue.idle();
    assert.equal(ctx.errors.length, 0);
  });
  await db.query("update user_state set doc = '{\"_rev\":9}', rev = 9");
  const errors = await b.queue.run(async ctx => {
    b.state.write('u1', '{"_rev":2}');
    b.state.write('u1', '{"_rev":3}');
    await b.queue.idle();
    return ctx.errors;
  });
  assert.ok(errors[0] instanceof Conflict);
  assert.equal(errors.length, 2, 'the write made on top of it is dropped too');
  assert.equal(b.state.read('u1')._rev, 9);
  assert.equal((await db.query('select rev from user_state')).rows[0].rev.toString(), '9');
});

test('refresh picks up what another writer stored', async () => {
  const b = await open();
  b.state.write('u1', '{"_rev":1}');
  await b.queue.idle();
  await db.query("update user_state set doc = '{\"_rev\":5}', rev = 5");
  assert.equal(b.state.read('u1')._rev, 1);
  await b.state.refresh('u1');
  assert.equal(b.state.read('u1')._rev, 5);
});

test('a write the database refuses is undone in memory and reported', async () => {
  let down = false;
  const b = await open({ query: (t, p) => (down ? Promise.reject(new Error('down')) : db.query(t, p)) });
  b.state.write('u1', '{"_rev":1}');
  await b.queue.idle();
  down = true;
  const errors = await b.queue.run(async ctx => { b.state.write('u1', '{"_rev":2}'); await b.queue.idle(); return ctx.errors; });
  assert.equal(errors.length, 1);
  assert.equal(b.state.read('u1')._rev, 1);
});

test('accounts that could not be saved go with the next save', async () => {
  let down = true;
  const b = await open({ tx: fn => (down ? Promise.reject(new Error('down')) : db.tx(fn)) });
  const data = b.accounts.load();
  data.users = [{ id: 'u1', name: 'u1' }, { id: 'u2', name: 'two' }];
  b.accounts.save(data);
  await b.queue.idle();
  down = false;
  data.users.push({ id: 'u3', name: 'three' });
  b.accounts.save(data);
  await b.queue.idle();
  assert.equal((await db.query("select count(*) as n from users where id in ('u2','u3')")).rows[0].n.toString(), '2');
});

test('a response waits for the writes, and is replaced when one fails', async () => {
  const b = await open();
  let release;
  const server = http.createServer((req, res) => b.queue.run(async ctx => {
    holdResponse(res, ctx, () => ({ status: 503, body: { code: 'storage-unavailable' } }));
    b.queue.push(async () => {
      await new Promise(r => { release = r; });
      if (req.url === '/bad') throw new Error('nope');
    });
    res.writeHead(200, { 'Set-Cookie': 's=1' });
    res.end('ok');
  }));
  await new Promise(r => server.listen(0, r));
  for (const [url, status, cookie] of [['/good', 200, 's=1'], ['/bad', 503, null]]) {
    let answered = false;
    release = null;
    const p = fetch(`http://127.0.0.1:${server.address().port}${url}`).then(r => { answered = true; return r; });
    while (!release) await new Promise(r => setTimeout(r, 5));
    await new Promise(r => setTimeout(r, 30));
    assert.equal(answered, false);
    release();
    const r = await p;
    assert.equal(r.status, status);
    assert.equal(r.headers.get('set-cookie'), cookie);
    await r.text();
  }
  server.close();
});

test('boot refuses a database without the migrations, and one that cannot be reached', async () => {
  const empty = await openDb('pglite:memory');
  await assert.rejects(openPostgresBackend({ db: empty }), e => e instanceof BootError && /migrations are not applied/.test(e.message));
  await empty.end();
  await assert.rejects(openPostgresBackend({ url: 'postgres://nobody:secretpw@127.0.0.1:1/none' }),
    e => e instanceof BootError && /cannot be reached/.test(e.message) && !e.message.includes('secretpw'));
});

test('cloud mode needs both variables, and its secrets', () => {
  assert.equal(cloudConfig({}, silent).on, false);
  assert.equal(cloudConfig({ JFIT_DATABASE_URL: 'postgres://x' }, silent).on, false);
  assert.equal(cloudConfig({ CLOUD_MODE: '1' }, silent).on, false);
  assert.equal(cloudConfig({ CLOUD_MODE: '1', JFIT_DATABASE_URL: 'pglite:memory' }, silent).problems.length, 2);
  assert.deepEqual(cloudConfig({ CLOUD_MODE: '1', JFIT_DATABASE_URL: 'pglite:memory', APP_SECRET: 'x'.repeat(40), VAPID_PUBLIC_KEY: 'a', VAPID_PRIVATE_KEY: 'b' }, silent).problems, []);
});

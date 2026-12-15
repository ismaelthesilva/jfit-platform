/* The pieces of e-mail verification (email/): codes and limits in the database, tickets, mailer. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCodes, createTickets, newCode, CODE_TTL_MS, TICKET_TTL_MS } from '../email/codes.js';
import { mailerFrom, resendMailer, codeMail } from '../email/mailer.js';
import { migratedDb, wipe } from './pg-helpers.mjs';

let db, t = Date.parse('2026-12-01T10:00:00Z');
before(async () => { db = await migratedDb(); });
after(async () => { await db.end(); });
const make = async () => { await wipe(db); return createCodes({ db, secret: 's'.repeat(64), now: () => t }); };
const wrong = code => String((+code + 1) % 1000000).padStart(6, '0');

test('a code is six digits, works once, and neither it nor the address is stored', async () => {
  assert.match(newCode(), /^\d{6}$/);
  const c = await make();
  const code = await c.issue('a@x.ch', 'verify');
  const row = (await db.query('select * from email_codes')).rows[0];
  assert.ok(!JSON.stringify(row).includes('a@x.ch') && !JSON.stringify(row).includes(`"${code}"`));
  assert.equal(await c.check('b@x.ch', code), 'expired', 'another address');
  assert.equal(await c.check('a@x.ch', code), 'ok');
  assert.equal(await c.check('a@x.ch', code), 'expired');
});

test('ten minutes, then it is gone', async () => {
  const c = await make();
  const code = await c.issue('a@x.ch', 'verify');
  t += CODE_TTL_MS;
  assert.equal(await c.check('a@x.ch', code), 'expired');
});

test('five tries, even with the right code afterwards', async () => {
  const c = await make();
  const code = await c.issue('a@x.ch', 'verify');
  for (let i = 0; i < 5; i++) assert.equal(await c.check('a@x.ch', wrong(code)), 'invalid');
  assert.equal(await c.check('a@x.ch', code), 'attempts');
});

test('a new code replaces the older one', async () => {
  const c = await make();
  const first = await c.issue('a@x.ch', 'verify');
  t += 1000;
  const second = await c.issue('a@x.ch', 'recover');
  if (first !== second) assert.equal(await c.check('a@x.ch', first), 'invalid');
  assert.equal(await c.check('a@x.ch', second), 'ok');
});

test('limits count per name and key, open again after the window, and are swept', async () => {
  const c = await make();
  assert.equal(await c.limit('startCooldown', 'a@x.ch'), 0);
  const wait = await c.limit('startCooldown', 'a@x.ch');
  assert.ok(wait > 0 && wait <= 60);
  assert.equal(await c.limit('startCooldown', 'b@x.ch'), 0);
  t += 61000;
  assert.equal(await c.limit('startCooldown', 'a@x.ch'), 0);
  t += 2 * 86400000;
  await c.sweep();
  assert.equal((await db.query('select count(*) as n from rate_limit_hits')).rows[0].n.toString(), '0');
});

test('a ticket names its address until it is burned or runs out', () => {
  let now = 0;
  const tickets = createTickets({ now: () => now });
  const a = tickets.issue('a@x.ch');
  assert.equal(tickets.email(a), 'a@x.ch');
  assert.equal(tickets.email('nope'), null);
  tickets.burn(a);
  assert.equal(tickets.email(a), null);
  const b = tickets.issue('b@x.ch');
  now = TICKET_TTL_MS;
  assert.equal(tickets.email(b), null);
});

test('the mailer is chosen by the environment, and Resend gets no address in its errors', async () => {
  assert.equal(mailerFrom({}), null);
  assert.equal(mailerFrom({ RESEND_API_KEY: 'k' }), null, 'a sender is needed too');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jfit-mail-')), 'out');
  await mailerFrom({ JFIT_MAILER: 'file:' + file }).send({ to: 'a@x.ch', text: 'hi' });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).to, 'a@x.ch');
  let sent;
  const ok = resendMailer({ apiKey: 'k', from: 'no-reply@example.com', fetchFn: async (url, o) => { sent = { url, ...o }; return { ok: true }; } });
  await ok.send({ to: 'a@x.ch', ...codeMail('012345', { lang: 'pt-BR' }) });
  assert.equal(sent.url, 'https://api.resend.com/emails');
  assert.match(JSON.parse(sent.body).subject, /Seu código do JFit: 012345/);
  assert.match(codeMail('1').subject, /Your JFit code/);
  const bad = resendMailer({ apiKey: 'k', from: 'x', fetchFn: async () => ({ ok: false, status: 422 }) });
  await assert.rejects(bad.send({ to: 'secret@x.ch' }), e => e.message === 'resend answered 422');
});

/* A server in CLOUD_MODE on a PGlite folder, for the end-to-end tests. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as webpush from 'web-push';
import { boundPort, softPasskey } from './helpers.mjs';
import { migratedDb } from './pg-helpers.mjs';

export const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ORIGIN = 'http://localhost:8080';

export async function cloudWorld(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jfit-cloud-'));
  const dataDir = path.join(root, 'data');
  const url = 'pglite:' + path.join(root, 'pg');
  await (await migratedDb(url)).end();
  const vapid = webpush.generateVAPIDKeys();
  const outbox = path.join(root, 'mail.jsonl');
  const env = {
    PORT: '0', DATA_DIR: dataDir, ORIGIN, RP_ID: 'localhost', CLOUD_MODE: '1', JFIT_DATABASE_URL: url,
    APP_SECRET: 'k'.repeat(64), JFIT_MAILER: 'file:' + outbox, TRUST_PROXY: '1', VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey
  };
  let child = null, ips = 0;
  const world = {
    root, dataDir, url, env, log: '', base: '',
    async start(over = {}) {
      child = spawn(process.execPath, ['server.js'], { cwd: API, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env, ...over } });
      child.stdout.on('data', d => world.log += d);
      child.stderr.on('data', d => world.log += d);
      world.base = `http://127.0.0.1:${await boundPort(child, () => world.log)}`;
    },
    async stop() {
      if (!child || child.exitCode !== null) return;
      const gone = new Promise(r => child.once('exit', r));
      child.kill('SIGTERM');
      await gone;
    },
    async call(route, { method, body, cookie, headers = {} } = {}) {
      const r = await fetch(world.base + route, {
        method: method || (body ? 'POST' : 'GET'),
        headers: { Origin: ORIGIN, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
        body: typeof body === 'string' ? body : body ? JSON.stringify(body) : undefined
      });
      const text = await r.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: r.status, body: json, cookie: r.headers.get('set-cookie')?.split(';')[0] || '' };
    },
    mails: () => (fs.existsSync(outbox) ? fs.readFileSync(outbox, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []),
    lastCode: () => /\b\d{6}\b/.exec(world.mails().at(-1).text)[0],
    /** Confirms an address, each from its own network address so the limits stay out of the way. */
    async confirm(email, purpose = 'verify') {
      const headers = { 'X-Forwarded-For': `10.0.${++ips % 250}.1` };
      const s = await world.call('/api/email/start', { body: { email, purpose }, headers });
      if (s.status !== 200) return s;
      return world.call('/api/email/verify', { body: { email, code: world.lastCode() }, headers });
    },
    /** Signs up with a confirmed e-mail and a passkey; returns { user, cookie, key }. */
    async register(name, extra = {}) {
      const key = softPasskey(ORIGIN);
      const { email = `${name.toLowerCase()}@example.com`, ...rest } = extra;
      const c = await world.confirm(email);
      const o = await world.call('/api/register/options', { body: { name, ticket: c.body.ticket, ...rest } });
      if (o.status !== 200) return { status: o.status, body: o.body };
      const v = await world.call('/api/register/verify', { body: { cid: o.body.cid, credential: key.attestation(o.body.options.challenge) } });
      return { status: v.status, body: v.body, user: v.body.user, cookie: v.cookie, key };
    }
  };
  t.after(async () => { await world.stop(); fs.rmSync(root, { recursive: true, force: true }); });
  return world;
}

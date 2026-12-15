#!/usr/bin/env node
/* Copies a self-hosted DATA_DIR into the Postgres of JFit Cloud.
 *
 *   DATA_DIR=/path/to/data JFIT_DATABASE_URL=… node storage/import-files.js [--dry-run]
 *
 * It only ever reads the source. It only ever ADDS to the database: a row that is already there is
 * left as it is, so running it again imports what is new and never overwrites what the cloud has
 * changed since. Stop the cloud API first: it holds the accounts in memory and would not see them.
 *
 * Sealed secrets (integrations, coach credentials) and session cookies are bound to the source's
 * DATA_DIR/secret: set APP_SECRET on the cloud API to its contents, or they cannot be read there.
 * Passkeys are bound to the source's domain (RP_ID). Uploaded media and the shared library are
 * not imported.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createFileAccountsAdapter } from './accounts-file.js';
import { createFileOrgStore } from './org-file.js';
import { createFileStateStore } from './state-file.js';
import { createFileWatchStore } from './watch-file.js';
import { createFileShareStore } from './share-file.js';
import { createFileIntegrationStore } from './integrations-file.js';
import { createFileCoachStore } from './coach-file.js';
import { createFileAuditStore } from './audit-file.js';
import { openPostgresBackend } from './pg/backend.js';
import { recordKey, ACCOUNT_TABLES } from './pg/accounts.js';

const listed = (dir, re) => {
  try { return fs.readdirSync(dir).map(f => re.exec(f)?.[1]).filter(Boolean); }
  catch { return []; }
};
// The org lists have no single id column: a record without one is the same record if it says the same.
const orgKey = r => r.id || [r.gymId, r.userId, r.role, r.since].join('|');

export async function importData({ dataDir, url, db = null, dryRun = false, log = console.log }) {
  if (!fs.existsSync(dataDir)) throw new Error(`no such folder: ${dataDir}`);
  const source = {
    accounts: createFileAccountsAdapter({ file: path.join(dataDir, 'db.json') }).load(),
    org: createFileOrgStore({ file: path.join(dataDir, 'org.json') }).load(),
    state: createFileStateStore({ dir: dataDir }),
    watch: createFileWatchStore({ dir: dataDir }),
    share: createFileShareStore({ dir: path.join(dataDir, 'share') }),
    integrations: createFileIntegrationStore({ dir: path.join(dataDir, 'integrations') }),
    coach: createFileCoachStore({ dir: dataDir }),
    audit: createFileAuditStore({ file: path.join(dataDir, 'audit.log') })
  };
  if (!source.accounts) throw new Error('there is no db.json in that folder');

  const target = await openPostgresBackend({ url, db });
  const count = {}, skipped = [];
  const add = (what, n = 1) => { count[what] = (count[what] || 0) + n; };
  try {
    const errors = await target.queue.run(async ctx => {
      // accounts first: the per-member tables reference them
      const data = target.accounts.load();
      for (const list of ACCOUNT_TABLES) {
        data[list] ||= [];
        const have = new Set(data[list].map(r => recordKey(list, r)));
        for (const rec of source.accounts[list] || []) {
          const key = recordKey(list, rec);
          if (!key || have.has(key)) continue;
          have.add(key);
          data[list].push(rec);
          add(list);
        }
      }
      for (const [name, value] of Object.entries(source.accounts)) {
        if (ACCOUNT_TABLES.includes(name) || data[name] !== undefined) continue;
        data[name] = value;
        add(name);
      }
      if (!dryRun) target.accounts.save(data);

      const users = new Set((data.users || []).map(u => u.id));
      for (const kind of ['state', 'watch', 'share']) {
        for (const uid of source[kind].ids()) {
          if (!users.has(uid)) { skipped.push(`${kind} of ${uid}: no such account`); continue; }
          const doc = source[kind].readStrict(uid);
          if (doc === source[kind].UNREADABLE) { skipped.push(`${kind} of ${uid}: the file cannot be read`); continue; }
          if (target[kind].stat(uid)) continue;
          add(kind);
          if (!dryRun) target[kind].write(uid, JSON.stringify(doc));
        }
      }

      if (source.org) {
        const merged = target.org.load() || { v: 1 };
        let added = 0;
        for (const [list, rows] of Object.entries(source.org)) {
          if (!Array.isArray(rows)) continue;
          merged[list] ||= [];
          const have = new Set(merged[list].map(orgKey));
          for (const rec of rows) if (!have.has(orgKey(rec))) { merged[list].push(rec); have.add(orgKey(rec)); added++; }
        }
        if (added) { add('org rows', added); if (!dryRun) target.org.save(JSON.stringify(merged)); }
      }

      for (const uid of listed(path.join(dataDir, 'integrations'), /^u-([A-Za-z0-9_-]+)\.json$/)) {
        const list = source.integrations.read(uid);
        if (!list.length || target.integrations.read(uid).length) continue;
        add('integrations');
        if (!dryRun) target.integrations.write(uid, list);
      }
      const outbox = fs.existsSync(path.join(dataDir, 'integrations', 'outbox.json')) && source.integrations.readOutbox();
      if (outbox && !target.integrations.readOutbox()) { add('outbox'); if (!dryRun) target.integrations.writeOutbox(outbox); }

      const cfg = source.coach.readConfig();
      if (cfg && !target.coach.readConfig()) { add('coach settings'); if (!dryRun) target.coach.writeConfig(cfg); }
      for (const uid of listed(dataDir, /^coach-auth-([A-Za-z0-9_-]+)\.json$/)) {
        const auth = source.coach.readAuth(uid);
        if (!auth || target.coach.readAuth(uid)) continue;
        add('coach credentials');
        if (!dryRun) target.coach.writeAuth(uid, auth);
      }
      for (const uid of source.coach.jobIds()) {
        const rec = source.coach.readJob(uid);
        if (!rec || target.coach.readJob(uid)) continue;
        add('coach records');
        if (!dryRun) target.coach.writeJob(uid, rec);
      }

      // An activity log that already has events is the cloud's own; two logs cannot be interleaved.
      const rows = source.audit.rows();
      if (rows.length && !target.audit.rows().length) {
        add('audit events', rows.length);
        if (!dryRun) for (const r of rows) target.audit.append(r);
      }

      await target.queue.idle();
      return ctx.errors;
    });
    for (const d of ['uploads', 'shared']) {
      if (fs.existsSync(path.join(dataDir, d))) skipped.push(`${d}/: files are not imported`);
    }
    log(dryRun ? 'dry run, nothing written. Would import:' : 'imported:');
    for (const [what, n] of Object.entries(count)) log(`  ${what}: ${n}`);
    if (!Object.keys(count).length) log('  nothing new');
    for (const s of skipped) log(`skipped  ${s}`);
    if (errors.length) throw new Error(`${errors.length} write(s) failed; run it again after fixing the cause`);
    return { count, skipped };
  } finally {
    await target.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.env.JFIT_DATABASE_URL;
  if (!url || !process.env.DATA_DIR) { console.error('Set DATA_DIR (the folder to import) and JFIT_DATABASE_URL.'); process.exit(2); }
  try { const u = new URL(url); console.log(`target: ${u.protocol === 'pglite:' ? url : u.hostname + u.pathname}`); }
  catch { console.error('The connection string is not a valid URL.'); process.exit(2); }
  try { await importData({ dataDir: process.env.DATA_DIR, url, dryRun: process.argv.includes('--dry-run') }); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}

/* Every Postgres adapter, opened together: what server.js uses in CLOUD_MODE instead of the files.
 * Opening checks that the database answers and that the migrations are applied, and fails with a
 * message an operator can act on. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, safeError } from './db.js';
import { createWriteQueue } from './queue.js';
import { createPgDocStore, stateRev } from './docs.js';
import { createPgAccountsAdapter } from './accounts.js';
import { createPgOrgStore } from './org.js';
import { createPgIntegrationStore, createPgCoachStore } from './files.js';
import { createPgAuditStore } from './audit.js';
import { migrationFiles, checksum } from '../migrate.js';

const MIGRATIONS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

export class BootError extends Error {}

export async function assertMigrated(db) {
  let applied;
  try {
    const there = (await db.query("select to_regclass('schema_migrations') as t")).rows[0]?.t;
    applied = new Map(there ? (await db.query('select name, checksum from schema_migrations')).rows.map(r => [r.name, r.checksum]) : []);
  } catch (e) { throw new BootError(`the database cannot be reached: ${safeError(e)}`); }
  const pending = migrationFiles(MIGRATIONS).filter(f => !applied.has(f));
  if (pending.length) throw new BootError(`migrations are not applied (${pending.join(', ')}): run "npm run migrate" with JFIT_DATABASE_URL_UNPOOLED first`);
  for (const f of migrationFiles(MIGRATIONS)) {
    if (applied.get(f) !== checksum(fs.readFileSync(path.join(MIGRATIONS, f), 'utf8'))) throw new BootError(`${f} differs from what was applied to the database`);
  }
}

/** `url` is opened here; tests may hand over an already open `db` instead. */
export async function openPostgresBackend({ url, db = null, log = console }) {
  let own = false;
  if (!db) {
    try { db = await openDb(url); own = true; }
    catch (e) { throw new BootError(`the database cannot be opened: ${safeError(e)}`); }
  }
  try {
    await assertMigrated(db);
    const queue = createWriteQueue({ log });
    const ctx = { db, queue };
    return {
      db,
      queue,
      accounts: await createPgAccountsAdapter(ctx),
      org: await createPgOrgStore(ctx),
      state: await createPgDocStore({ ...ctx, table: 'user_state', revFrom: stateRev }),
      watch: await createPgDocStore({ ...ctx, table: 'watch_state' }),
      share: await createPgDocStore({ ...ctx, table: 'share_log' }),
      integrations: await createPgIntegrationStore(ctx),
      coach: await createPgCoachStore(ctx),
      audit: await createPgAuditStore(ctx),
      async close() { await queue.idle(); if (own) await db.end(); }
    };
  } catch (e) {
    if (own) await db.end().catch(() => {});
    if (e instanceof BootError) throw e;
    throw new BootError(`the database cannot be read: ${safeError(e)}`);
  }
}

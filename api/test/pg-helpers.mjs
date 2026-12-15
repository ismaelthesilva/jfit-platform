/* A PGlite database with the migrations applied, for the tests of the Postgres adapters. */
import { openDb } from '../storage/pg/db.js';
import { migrate } from '../storage/migrate.js';

export const silent = { log() {}, warn() {}, error() {} };

// JFIT_TEST_DATABASE_URL runs the adapter tests against a real Postgres instead. The tests empty
// every table, so only a database on this machine is accepted.
function testUrl() {
  const url = process.env.JFIT_TEST_DATABASE_URL;
  if (!url) return 'pglite:memory';
  if (!['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('JFIT_TEST_DATABASE_URL must be a database on localhost');
  return url;
}

export async function migratedDb(url = testUrl()) {
  const db = await openDb(url);
  await migrate(db, { log: () => {} });
  return db;
}

export async function wipe(db) {
  const { rows } = await db.query("select tablename from pg_tables where schemaname = 'public' and tablename <> 'schema_migrations'");
  await db.query(`truncate ${rows.map(r => r.tablename).join(', ')} cascade`);
}

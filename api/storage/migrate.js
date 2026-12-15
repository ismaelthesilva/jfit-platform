#!/usr/bin/env node
/* Applies api/storage/migrations/*.sql, in file-name order, to the Postgres in DATABASE_URL_UNPOOLED
 * (the direct connection; the pooled one is for the running server). Each file runs once, inside its
 * own transaction, and is recorded in schema_migrations with a checksum: a file that was applied and
 * then edited stops the run instead of drifting. A second process cannot apply the same file twice
 * (advisory lock).
 *
 *   node storage/migrate.js            apply what is pending
 *   node storage/migrate.js --status   list applied and pending files, change nothing
 *
 * Needs `pg`. Self-hosted instances on the file adapter never run this.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
const LOCK_KEY = 7430211;   // arbitrary, only has to be the same in every process of this project

export const migrationFiles = (dir = DIR) => fs.readdirSync(dir).filter(f => /^\d+_.+\.sql$/.test(f)).sort();
export const checksum = text => crypto.createHash('sha256').update(text).digest('hex');

/** `client` is a connected pg Client (or anything with .query(text, params)). Returns { applied, skipped }. */
export async function migrate(client, { dir = DIR, statusOnly = false, log = console.log } = {}) {
  await client.query('select pg_advisory_lock($1)', [LOCK_KEY]);
  try {
    await client.query(`create table if not exists schema_migrations (
      name text primary key, checksum text not null, applied_at timestamptz not null default now())`);
    const done = new Map((await client.query('select name, checksum from schema_migrations')).rows.map(r => [r.name, r.checksum]));
    const applied = [], skipped = [];
    for (const name of migrationFiles(dir)) {
      const text = fs.readFileSync(path.join(dir, name), 'utf8');
      const sum = checksum(text);
      if (done.has(name)) {
        if (done.get(name) !== sum) throw new Error(`${name} was applied and has changed since; add a new migration instead of editing it`);
        skipped.push(name);
        continue;
      }
      if (statusOnly) { log(`pending  ${name}`); continue; }
      log(`applying ${name}`);
      await client.query('begin');
      try {
        await client.query(text);
        await client.query('insert into schema_migrations (name, checksum) values ($1, $2)', [name, sum]);
        await client.query('commit');
      } catch (e) { await client.query('rollback'); throw new Error(`${name}: ${e.message}`); }
      applied.push(name);
    }
    for (const n of skipped) log(`applied  ${n}`);
    return { applied, skipped };
  } finally {
    await client.query('select pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // JFIT_DATABASE_URL_UNPOOLED wins, so a shell that also holds another project's DATABASE_URL_UNPOOLED
  // (jackie-platform) can never point this at the wrong database by accident.
  const url = process.env.JFIT_DATABASE_URL_UNPOOLED || process.env.DATABASE_URL_UNPOOLED;
  if (!url) { console.error('JFIT_DATABASE_URL_UNPOOLED is not set (the direct, non-pooled connection string).'); process.exit(2); }
  if (/-pooler\./.test(url)) { console.error('That is the pooled connection (-pooler). Migrations need the direct one.'); process.exit(2); }
  try { const u = new URL(url); console.log(`target: ${u.protocol === 'pglite:' ? url : u.hostname + u.pathname}`); } catch { console.error('The connection string is not a valid URL.'); process.exit(2); }
  let client;
  if (url.startsWith('pglite:')) client = await (await import('./pg/db.js')).openDb(url);
  else {
    const { default: pg } = await import('pg');
    client = new pg.Client({ connectionString: url });
    await client.connect();
  }
  try {
    const r = await migrate(client, { statusOnly: process.argv.includes('--status') });
    console.log(r.applied.length ? `done: ${r.applied.length} applied` : 'nothing to apply');
  } catch (e) { console.error(e.message); process.exitCode = 1; }
  finally { await client.end(); }
}

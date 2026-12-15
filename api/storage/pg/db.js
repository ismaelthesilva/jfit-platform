/* The database handle of the Postgres adapters: { query(text, params), tx(fn), end() }.
 * A `pglite:<folder>` (or `pglite:memory`) URL opens PGlite in this process, for tests and local
 * trials; it is a development dependency and is not in the Docker image. Anything else goes to
 * `pg` with a small pool (the server's URL is the pooled one). */

export async function openDb(url) {
  if (url.startsWith('pglite:')) {
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = url.slice('pglite:'.length);
    const pglite = new PGlite(dir && dir !== 'memory' ? dir : undefined);
    await pglite.waitReady;
    // Without parameters a text may hold several statements (the migrations).
    const run = on => async (text, params) => (params ? on.query(text, params) : (await on.exec(text)).at(-1) || { rows: [] });
    const count = r => ({ rows: r.rows || [], rowCount: r.affectedRows || r.rows?.length || 0 });
    const wrap = on => { const q = run(on); return async (text, params) => count(await q(text, params)); };
    return {
      query: wrap(pglite),
      tx: fn => pglite.transaction(t => fn({ query: wrap(t) })),
      end: () => pglite.close()
    };
  }
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 10000, query_timeout: 30000 });
  // An idle connection the database closed must not take the process down.
  pool.on('error', e => console.error('postgres: idle connection lost', e.code || e.message));
  return {
    query: (text, params) => pool.query(text, params),
    async tx(fn) {
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query('begin');
        const out = await fn(client);
        await client.query('commit');
        return out;
      } catch (e) {
        await client.query('rollback').catch(() => { broken = true; });
        throw e;
      } finally { client.release(broken); }
    },
    end: () => pool.end()
  };
}

// An error message for the log, without any connection string in it.
export const safeError = e => String(e?.code ? `${e.code} ${e.message}` : e?.message || e).replace(/postgres(ql)?:\/\/\S+/gi, '<database url>');

/* One table of whole documents, mirrored in memory: every row is loaded at boot, reads are answered
 * from memory, and a write goes to memory at once and to the database through the write queue.
 *
 * Each row has a `rev`. An update only takes if the row still has the rev this process last saw
 * (compare-and-set); if another writer got there first the row is read again, memory takes the
 * stored document, and the request that wrote gets a Conflict. A write the database refused is
 * undone in memory, so nothing unsaved is ever served as saved.
 */

export class Conflict extends Error {
  constructor(table, key, doc) { super(`${table} ${key} was written by someone else`); this.table = table; this.key = key; this.doc = doc; }
}

/** `key`/`doc` are the column names; `revFrom(text)` may suggest the next rev (the document's own). */
export async function createMirror({ db, queue, table, key, doc, revFrom = () => 0, extra = {}, tracked = true }) {
  const rows = new Map();   // key -> { text, saved: { text, rev } | null, ver, epoch, waiting }
  let clock = 0;
  const select = `select ${key}::text as k, ${doc}::text as d, rev from ${table}`;
  const entry = (k, saved = null) => ({ text: saved?.text ?? null, saved, ver: ++clock, epoch: 0, waiting: 0 });
  for (const r of (await db.query(select)).rows) rows.set(r.k, entry(r.k, { text: r.d, rev: Number(r.rev) }));

  async function reload(k, e) {
    const r = (await db.query(`${select} where ${key} = $1`, [k])).rows[0];
    e.saved = r ? { text: r.d, rev: Number(r.rev) } : null;
    e.text = e.saved?.text ?? null;
    e.ver = ++clock;
  }

  async function save(k, e, text) {
    if (text === null) {
      await db.query(`delete from ${table} where ${key} = $1`, [k]);
      e.saved = null;
      return;
    }
    const prev = e.saved;
    const rev = Math.max(revFrom(text), (prev?.rev || 0) + 1);
    const names = [key, doc, 'rev', ...Object.keys(extra)];
    const values = [k, text, rev, ...Object.values(extra).map(f => f(k))];
    const res = prev
      ? await db.query(`update ${table} set ${doc} = $1, rev = $2 where ${key} = $3 and rev = $4`, [text, rev, k, prev.rev])
      : await db.query(`insert into ${table} (${names.join(', ')}) values (${names.map((_, i) => '$' + (i + 1)).join(', ')}) on conflict (${key}) do nothing`, values);
    if (!res.rowCount) {
      await reload(k, e);
      throw new Conflict(table, k, e.saved?.text ?? null);
    }
    e.saved = { text, rev };
  }

  function put(k, text) {
    let e = rows.get(k);
    if (!e) { e = entry(k); rows.set(k, e); }
    e.text = text;
    e.ver = ++clock;
    e.waiting++;
    const epoch = e.epoch;
    let conflicted = false;
    queue.push(async () => {
      // A write made on top of one that failed would put the failed change back: drop it.
      if (epoch !== e.epoch) throw new Error(`${table} ${k}: an earlier write failed`);
      await save(k, e, text);
      e.waiting--;
    }, {
      tracked,
      onFail: err => {
        e.waiting--;
        if (err instanceof Conflict) conflicted = true;
        if (epoch !== e.epoch) return;
        e.epoch++;
        if (!conflicted) { e.text = e.saved?.text ?? null; e.ver = ++clock; }
      }
    });
  }

  return {
    get: k => rows.get(k)?.text ?? null,
    stat(k) { const e = rows.get(k); return e && e.text !== null ? { mtimeMs: e.ver, size: e.text.length } : null; },
    keys: () => [...rows].filter(([, e]) => e.text !== null).map(([k]) => k),
    put: (k, text) => put(k, text),
    remove: k => put(k, null),
    /** Picks up what another writer (the importer, a restore) stored since this row was read. */
    async refresh(k) {
      const e = rows.get(k);
      if (e?.waiting) return;
      const r = (await db.query(`select rev from ${table} where ${key} = $1`, [k])).rows[0];
      if ((r ? Number(r.rev) : null) === (e?.saved?.rev ?? null) || e?.waiting) return;
      const target = e || entry(k);
      rows.set(k, target);
      await reload(k, target);
    }
  };
}

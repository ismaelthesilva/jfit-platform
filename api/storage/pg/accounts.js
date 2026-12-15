/* The Postgres adapter of the accounts store (storage/accounts.js). The server changes its in-memory
 * `db` and saves it whole; this works out which rows changed since the last committed save and
 * writes only those, in one transaction. A save that fails leaves the difference in place, so the
 * next one carries it again. */
import crypto from 'node:crypto';

const sha = v => crypto.createHash('sha256').update(String(v)).digest('hex');
const str = v => (v == null ? null : String(v).replace(/\u0000/g, ''));
const time = v => { const d = v == null ? null : new Date(v); return d && !Number.isNaN(d.getTime()) ? d : null; };
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);

// list of db -> table, its key column, the key of a record, and the typed copies of 001.
const LISTS = {
  users: { table: 'users', pk: 'id', key: u => u.id, cols: u => ({
    name: str(u.name) || '', name_key: str(u.name)?.normalize('NFKC').trim().toLowerCase() || '', email: str(u.email) || null,
    email_verified_at: time(u.emailVerifiedAt), pw: u.pw ? JSON.stringify(u.pw) : null, admin: u.admin === true,
    owner: u.owner === true, session_version: num(u.sv), disabled: !!u.disabled, created_at: time(u.created) || new Date() }) },
  creds: { table: 'passkeys', pk: 'id', key: c => c.id, cols: c => ({
    user_id: str(c.userId) || '', public_key: str(c.publicKey) || '', counter: num(c.counter),
    transports: Array.isArray(c.transports) ? c.transports.map(str) : [], name: str(c.name) }) },
  subs: { table: 'push_subscriptions', pk: 'endpoint', key: s => s.endpoint, cols: s => ({
    user_id: str(s.userId) || '', device_id: str(s.deviceId), keys: JSON.stringify(s.keys || {}) }) },
  invites: { table: 'invites', pk: 'id', key: i => i.code, cols: i => ({ hash: sha(i.code), created_by: str(i.createdBy) }) },
  deviceLinks: { table: 'device_links', pk: 'hash', key: l => l.h || l.hash || sha(JSON.stringify(l)), cols: l => ({
    user_id: str(l.userId) || '', expires_at: time(l.exp) || new Date(0) }) },
  apiTokens: { table: 'api_tokens', pk: 'id', key: t => t.id, cols: t => ({
    user_id: str(t.userId) || '', h: str(t.h) || '', name: str(t.name), scopes: JSON.stringify(t.scopes || {}) }) }
};

/** What identifies a record of one of the account lists. */
export const recordKey = (list, rec) => String(LISTS[list].key(rec) ?? '');
export const ACCOUNT_TABLES = Object.keys(LISTS);

function snapshot(db) {
  const out = { meta: new Map() };
  for (const name of Object.keys(db)) {
    if (LISTS[name]) continue;
    out.meta.set(name, JSON.stringify(db[name]));
  }
  for (const [name, def] of Object.entries(LISTS)) {
    const rows = new Map();
    for (const rec of db[name] || []) {
      const k = rec && def.key(rec);
      if (k != null && k !== '') rows.set(String(k), JSON.stringify(rec));
    }
    out[name] = rows;
  }
  return out;
}

async function upsert(q, table, pk, row) {
  const names = Object.keys(row);
  await q.query(`insert into ${table} (${names.join(', ')}) values (${names.map((_, i) => '$' + (i + 1)).join(', ')})
    on conflict (${pk}) do update set ${names.filter(n => n !== pk && n !== 'created_at').map(n => `${n} = excluded.${n}`).join(', ')}`,
  Object.values(row));
}

export async function createPgAccountsAdapter({ db, queue }) {
  const loaded = {};
  for (const [name, def] of Object.entries(LISTS)) {
    loaded[name] = (await db.query(`select data::text as d from ${def.table} where data is not null order by ord`)).rows.map(r => JSON.parse(r.d));
  }
  for (const r of (await db.query('select key, data::text as d from accounts_meta')).rows) loaded[r.key] = JSON.parse(r.d);
  let committed = snapshot(loaded);

  async function write(next) {
    const changes = [];
    for (const [name, def] of Object.entries(LISTS)) {
      const gone = [...committed[name].keys()].filter(k => !next[name].has(k));
      const changed = [...next[name]].filter(([k, text]) => committed[name].get(k) !== text);
      if (gone.length || changed.length) changes.push({ def, gone, changed });
    }
    const meta = [...next.meta].filter(([k, text]) => committed.meta.get(k) !== text);
    const metaGone = [...committed.meta.keys()].filter(k => !next.meta.has(k));
    if (!changes.length && !meta.length && !metaGone.length) return;
    await db.tx(async q => {
      // Removals first, so a key or a unique value that moved is free again.
      for (const { def, gone } of changes) for (const k of gone) await q.query(`delete from ${def.table} where ${def.pk} = $1`, [k]);
      for (const { def, changed } of changes) {
        for (const [k, text] of changed) await upsert(q, def.table, def.pk, { [def.pk]: k, ...def.cols(JSON.parse(text)), data: text });
      }
      for (const [k, text] of meta) await upsert(q, 'accounts_meta', 'key', { key: k, data: text });
      for (const k of metaGone) await q.query('delete from accounts_meta where key = $1', [k]);
    });
    committed = next;
  }

  return {
    load: () => structuredClone(loaded),
    save(data) {
      const next = snapshot(data);
      queue.push(() => write(next));
    }
  };
}

/* The Postgres adapter of the org store (storage/org-file.js). The document is small; a list that
 * changed is written again whole, in one transaction, so its order and every field are kept. */

const time = v => { const d = v == null ? null : new Date(v); return d && !Number.isNaN(d.getTime()) ? d : null; };
const s = v => (v == null ? null : String(v).replace(/\u0000/g, ''));
const at = v => time(v) || new Date(0);

// list of the document -> [table, typed columns, column that holds the record]
const LISTS = {
  gyms: ['gyms', g => ({ id: g.id, name: s(g.name) || '', contact: s(g.contact), disabled: !!g.disabled, created_at: at(g.created) })],
  staff: ['staff', r => ({ gym_id: r.gymId, user_id: r.userId, role: r.role === 'lead' ? 'lead' : 'trainer', since: at(r.since), until: time(r.until), source: s(r.source) })],
  trainers: ['trainers', r => ({ user_id: r.userId, since: at(r.since), until: time(r.until), source: s(r.source) })],
  memberships: ['memberships', r => ({ gym_id: r.gymId, user_id: r.userId, since: at(r.since), until: time(r.until) })],
  grants: ['grants', g => ({ id: g.id, member_id: g.memberId, kind: g.kind, grantee_id: g.granteeId, gym_id: g.gymId || null,
    scopes: JSON.stringify(g.scopes || {}), status: g.status, pair_id: g.pairId || null, consent_id: g.consentId || null,
    offer_until: time(g.offerUntil), created_at: at(g.created), updated_at: at(g.updated), ended_at: time(g.endedAt), ended_by: s(g.endedBy) })],
  consents: ['consents', c => ({ id: c.id, member_id: c.memberId || '' }), 'record'],
  codes: ['connect_codes', c => ({ id: c.id, hash: c.hash, kind: c.kind, owner_id: c.ownerId, gym_id: c.gymId || null, uses: c.uses || 0,
    max_uses: c.maxUses || 1, expires_at: time(c.expires), created_at: at(c.created), revoked_at: time(c.revokedAt) })]
};

export async function createPgOrgStore({ db, queue }) {
  const loaded = {};
  for (const [list, [table, , col = 'data']] of Object.entries(LISTS)) {
    loaded[list] = (await db.query(`select ${col}::text as d from ${table} order by ord`)).rows.map(r => JSON.parse(r.d));
  }
  const empty = Object.values(loaded).every(l => !l.length);
  const committed = Object.fromEntries(Object.keys(LISTS).map(k => [k, JSON.stringify(loaded[k])]));
  return {
    load: () => (empty ? null : structuredClone(loaded)),
    save(text) {
      const doc = JSON.parse(text);
      queue.push(async () => {
        const changed = Object.keys(LISTS).map(k => [k, JSON.stringify(doc[k] || [])]).filter(([k, v]) => committed[k] !== v);
        if (!changed.length) return;
        await db.tx(async q => {
          for (const [list] of changed) {
            const [table, cols, col = 'data'] = LISTS[list];
            await q.query(`delete from ${table}`);
            for (const rec of doc[list] || []) {
              const row = { ...cols(rec), [col]: JSON.stringify(rec) };
              const names = Object.keys(row);
              await q.query(`insert into ${table} (${names.join(', ')}) values (${names.map((_, i) => '$' + (i + 1)).join(', ')})`, Object.values(row));
            }
          }
        });
        for (const [k, v] of changed) committed[k] = v;
      });
    }
  };
}

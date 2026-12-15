/* The Postgres adapter of the activity log (storage/audit-file.js). A log that cannot be written
 * must not break signing in, so no answer waits for these writes. */

export async function createPgAuditStore({ db, queue }) {
  let rows = (await db.query('select data::text as d from audit_events order by seq')).rows.map(r => JSON.parse(r.d));
  const write = job => queue.push(job, { tracked: false });
  return {
    rows: () => rows.slice(),
    append(rec) {
      const text = JSON.stringify(rec);
      rows.push(JSON.parse(text));
      write(() => db.query('insert into audit_events (eid, at, actor_id, ev, data, ip) values ($1, $2, $3, $4, $5, $6)',
        [rec.id, new Date(rec.ts || Date.now()), rec.uid || null, String(rec.ev), text, rec.ip || null]));
    },
    replace(keep) {
      rows = keep.slice();
      const ids = keep.map(r => r.id);
      write(() => db.query('delete from audit_events where not (eid = any($1::bigint[]))', [ids]));
    },
    clear() { rows = []; write(() => db.query('delete from audit_events')); }
  };
}

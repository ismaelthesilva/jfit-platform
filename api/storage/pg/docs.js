/* The Postgres adapters of the per-member documents (state, watch, share log), with the interface
 * of storage/file-doc.js. */
import { createMirror } from './mirror.js';
import { UNREADABLE, safeUid } from '../file-doc.js';

export async function createPgDocStore({ db, queue, table, revFrom }) {
  const m = await createMirror({ db, queue, table, key: 'user_id', doc: 'doc', revFrom });
  const parse = t => { try { return JSON.parse(t); } catch { return undefined; } };
  return {
    UNREADABLE,
    read(uid) { const t = m.get(safeUid(uid)); return t === null ? null : parse(t) ?? null; },
    readStrict(uid) { const t = m.get(safeUid(uid)); if (t === null) return null; const v = parse(t); return v === undefined ? UNREADABLE : v; },
    write(uid, text) { m.put(safeUid(uid), text); },
    remove(uid) { m.remove(safeUid(uid)); },
    stat: uid => m.stat(safeUid(uid)),
    ids: () => m.keys(),
    refresh: uid => m.refresh(safeUid(uid))
  };
}

// The state row's rev follows the document's own `_rev`.
export const stateRev = text => { try { return Number(JSON.parse(text)?._rev) || 0; } catch { return 0; } };

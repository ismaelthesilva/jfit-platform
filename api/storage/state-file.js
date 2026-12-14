/* The member's training document on disk: DATA_DIR/state-<uid>.json (docs/CLOUD_STORAGE.md).
 *
 * This is the file adapter of the state store: exactly what server.js did inline before, behind a
 * small interface, so a Postgres adapter can sit next to it. Everything here is SYNCHRONOUS on
 * purpose: server.js relies on read-modify-write with nothing running in between (see
 * writeStateAs), and the self-hosted version keeps that guarantee.
 *
 *   read(uid)        document, or null when it is missing or unreadable
 *   readStrict(uid)  document, null when there is none, UNREADABLE when a file is there but cannot be read
 *   write(uid, text) durably replaces the document (temporary file, fsync, rename, fsync of the directory)
 *   remove(uid)      deletes it; a missing one is not an error
 *   stat(uid)        { mtimeMs, size } or null; the key of the callers' caches
 *   ids()            every uid that has a document
 */
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from '../durable.js';

export const UNREADABLE = Symbol('unreadable');

// The same sanitising the server always used for a file name: an id that sanitises to nothing
// names no file at all.
export const safeUid = uid => String(uid).replace(/[^a-zA-Z0-9_-]/g, '');

export function createFileStateStore({ dir }) {
  const file = uid => path.join(dir, 'state-' + safeUid(uid) + '.json');
  return {
    UNREADABLE,
    file,   // for tests and diagnostics only; nothing outside the adapter should build the path
    read(uid) {
      try { return JSON.parse(fs.readFileSync(file(uid), 'utf8')); } catch { return null; }
    },
    readStrict(uid) {
      let raw;
      try { raw = fs.readFileSync(file(uid), 'utf8'); }
      catch (e) { return e.code === 'ENOENT' ? null : UNREADABLE; }
      try { return JSON.parse(raw); } catch { return UNREADABLE; }
    },
    write(uid, text) { atomicWrite(file(uid), text); },
    remove(uid) {
      try { fs.unlinkSync(file(uid)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    },
    stat(uid) {
      try { const s = fs.statSync(file(uid)); return { mtimeMs: s.mtimeMs, size: s.size }; } catch { return null; }
    },
    ids() {
      try { return fs.readdirSync(dir).filter(f => /^state-[a-zA-Z0-9_-]+\.json$/.test(f)).map(f => f.slice(6, -5)); }
      catch { return []; }
    }
  };
}

/* One JSON document per member on disk: what the per-member file adapters in this folder share
 * (docs/CLOUD_STORAGE.md). Everything here is SYNCHRONOUS on purpose, like the code it replaced.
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

// The same sanitising the server always used for a file name: nothing in an id can leave the folder.
export const safeUid = uid => String(uid).replace(/[^a-zA-Z0-9_-]/g, '');

// `prefix` comes before the id in the file name. `mode` is the file's permission bits; with
// `dirMode` the folder is created (with those bits) on the first write.
export function createFileDocStore({ dir, prefix = '', mode, dirMode }) {
  const file = uid => path.join(dir, prefix + safeUid(uid) + '.json');
  const name = new RegExp('^' + prefix + '([a-zA-Z0-9_-]+)\\.json$');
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
    write(uid, text) {
      if (dirMode != null) fs.mkdirSync(dir, { recursive: true, mode: dirMode });
      atomicWrite(file(uid), text, mode);
    },
    remove(uid) {
      try { fs.unlinkSync(file(uid)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    },
    stat(uid) {
      try { const s = fs.statSync(file(uid)); return { mtimeMs: s.mtimeMs, size: s.size }; } catch { return null; }
    },
    ids() {
      try { return fs.readdirSync(dir).map(f => name.exec(f)?.[1]).filter(Boolean); }
      catch { return []; }
    }
  };
}

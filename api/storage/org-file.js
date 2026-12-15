/* The studios-and-grants document on disk: DATA_DIR/org.json plus org.json.bak
 * (trainers/org-store.js, docs/CLOUD_STORAGE.md). The file adapter of the org store:
 *
 *   load()      the stored object, or null when there is nothing usable (no file yet, or a damaged
 *               file and no good copy). A damaged file is kept aside first. Any other read error
 *               (EACCES, EIO) is thrown, so the server does not start as if it were empty.
 *   save(text)  durably replaces the document, then keeps a second copy of what was written.
 *
 * Synchronous on purpose, like the code it replaced.
 */
import fs from 'node:fs';
import { atomicWrite } from '../durable.js';

const parse = t => { const v = JSON.parse(t); if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object'); return v; };

export function createFileOrgStore({ file, now = Date.now }) {
  return {
    load() {
      let raw;
      try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
      try { return parse(raw); } catch (err) {
        try { fs.copyFileSync(file, `${file}.unreadable-${now()}`); } catch { /* stays where it is */ }
        console.error(`org.json cannot be read (${err.message}); trying org.json.bak`);
        // Without either file nobody shares anything until it is restored, which is the safe way to fail.
        try { return parse(fs.readFileSync(file + '.bak', 'utf8')); } catch { return null; }
      }
    },
    save(text) {
      atomicWrite(file, text, 0o600);
      try { atomicWrite(file + '.bak', text, 0o600); } catch (e) { console.error('org.json.bak could not be written', e.message); }
    }
  };
}

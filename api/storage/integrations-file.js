/* The integrations on disk: DATA_DIR/integrations/u-<uid>.json (one profile's connections, their
 * secrets already sealed by integrations/crypto.js) and outbox.json, the queue of owed deliveries
 * (docs/CLOUD_STORAGE.md). The file adapter of both; nothing is created before init().
 *
 *   init()               makes the folder
 *   read(uid)            the profile's connection rows, [] when there are none or it cannot be read
 *   write(uid, list)     replaces them; an empty list removes the file
 *   remove(uid)          removes them; none is not an error
 *   readOutbox()         the stored queue, or null
 *   writeOutbox(value)   replaces it
 */
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from '../durable.js';

export const safeUid = uid => String(uid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);

export function createFileIntegrationStore({ dir, outboxFile = path.join(dir, 'outbox.json') }) {
  const fileOf = uid => path.join(dir, 'u-' + safeUid(uid) + '.json');
  const unlink = f => { try { fs.unlinkSync(f); } catch { /* never written */ } };
  return {
    init() { fs.mkdirSync(dir, { recursive: true }); },
    read(uid) {
      try {
        const doc = JSON.parse(fs.readFileSync(fileOf(uid), 'utf8'));
        return Array.isArray(doc?.connections) ? doc.connections : [];
      } catch (e) {
        if (e.code !== 'ENOENT') console.error('integrations: cannot read the connections of', safeUid(uid), e.message);
        return [];
      }
    },
    write(uid, list) {
      if (!list.length) return unlink(fileOf(uid));
      atomicWrite(fileOf(uid), JSON.stringify({ v: 1, connections: list }), 0o600);
    },
    remove(uid) { unlink(fileOf(uid)); },
    readOutbox() {
      try { return JSON.parse(fs.readFileSync(outboxFile, 'utf8')); }
      catch (e) { if (e.code !== 'ENOENT') console.error('integrations: outbox unreadable, starting empty', e.message); return null; }
    },
    writeOutbox(value) { atomicWrite(outboxFile, JSON.stringify(value), 0o600); }
  };
}

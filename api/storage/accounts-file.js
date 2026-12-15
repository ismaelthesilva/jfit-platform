/* The accounts document on disk: DATA_DIR/db.json plus db.json.bak (users, passkeys, push
 * subscriptions, invites, device links, API tokens; docs/CLOUD_STORAGE.md). The file adapter of
 * the accounts store (storage/accounts.js):
 *
 *   load()    the stored object, or null when there is no file yet (a new instance). A damaged
 *             file is kept aside and db.json.bak used; with neither readable it throws
 *             AccountsUnreadable, and the server must not start.
 *   save(db)  durably replaces the document, then keeps a second copy of what was written.
 */
import fs from 'node:fs';
import { atomicWrite } from '../durable.js';

export class AccountsUnreadable extends Error {}

const parse = text => { const v = JSON.parse(text); if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object'); return v; };

export function createFileAccountsAdapter({ file }) {
  return {
    load() {
      // Every account, passkey and invite. Only a missing file starts empty: an unreadable one (a
      // write cut short by a power loss, a damaged restore) used to boot with no users at all, and
      // the first save then replaced it: every profile locked out, every training history
      // orphaned, and with FIRST_USER_ADMIN the first visitor made admin.
      let raw;
      try { raw = fs.readFileSync(file, 'utf8'); }
      catch (e) { if (e.code === 'ENOENT') return null; throw e; }
      try { return parse(raw); } catch (err) {
        const aside = `${file}.unreadable-${Date.now()}`;
        try { fs.copyFileSync(file, aside); } catch { /* the original stays where it is anyway */ }
        console.error(`db.json cannot be read (${err.message}); kept a copy as ${aside.slice(aside.lastIndexOf('/') + 1)}`);
        try {
          const bak = parse(fs.readFileSync(file + '.bak', 'utf8'));
          console.error('db.json: using db.json.bak, the copy of the last save');
          return bak;
        } catch {
          throw new AccountsUnreadable('db.json: no readable db.json.bak either. Refusing to start: restore db.json from a backup.');
        }
      }
    },
    // 0600: db.json holds passkey credential material.
    // Once the new version is on disk, a second copy of it goes to db.json.bak, the same durable
    // way: load() falls back to it. A copy of the version being replaced, as it used to be, lost
    // whatever the last save wrote (a profile just created) when db.json was later found unreadable.
    // A write cut short leaves the previous db.json.bak whole (temporary file and rename).
    save(db) {
      const text = JSON.stringify(db, null, 2);
      atomicWrite(file, text, 0o600);
      try { atomicWrite(file + '.bak', text, 0o600); }
      catch (e) { console.error('db.json.bak could not be written', e.message); }
    }
  };
}

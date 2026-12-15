/* The accounts store: one in-memory object, `db`, that the server reads directly and saves whole
 * through here, whatever adapter keeps it (storage/accounts-file.js, or Postgres). server.js reads
 * it on every request, so it is loaded once and kept; `db` is never replaced by another object. */
export const ACCOUNT_LISTS = ['users', 'creds', 'subs', 'invites', 'deviceLinks'];

export function createAccountsStore({ adapter }) {
  const db = adapter.load() || {};
  for (const k of ACCOUNT_LISTS) db[k] = db[k] || [];
  const hooks = new Set();
  return {
    db,
    save() {
      adapter.save(db);
      for (const fn of hooks) fn(db);
    },
    /** Called after every save that did not throw. Returns the function that removes it. */
    onSave(fn) { hooks.add(fn); return () => hooks.delete(fn); }
  };
}

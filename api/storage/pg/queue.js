/* Write-through with a synchronous server (docs/CLOUD_STORAGE.md section 3b).
 *
 * The code above the adapters changes memory and returns at once; the adapters queue the matching
 * SQL here, where it runs one statement group at a time, in the order it was made. Each HTTP request
 * collects its own writes (AsyncLocalStorage), and its response is held until they are committed
 * (storage/pg/http.js). A write made outside a request is only logged when it fails. */
import { AsyncLocalStorage } from 'node:async_hooks';
import { safeError } from './db.js';

export function createWriteQueue({ log = console } = {}) {
  let tail = Promise.resolve();
  const als = new AsyncLocalStorage();
  return {
    /** `onFail` undoes what memory assumed. `tracked: false` is bookkeeping no answer waits for. */
    push(job, { onFail, tracked = true } = {}) {
      const ctx = tracked ? als.getStore() : null;
      const waited = ctx && !ctx.done ? ctx : null;
      const p = tail.then(job).catch(e => {
        try { onFail?.(e); } catch (x) { log.error('postgres: undo failed', safeError(x)); }
        log.error('postgres: write failed:', safeError(e));
        waited?.errors.push(e);
      });
      tail = p;
      waited?.pending.push(p);
    },
    /** Runs `fn(ctx)` as one request: its writes are collected in ctx.pending. */
    run(fn) { const ctx = { pending: [], errors: [], done: false }; return als.run(ctx, () => fn(ctx)); },
    /** Runs `fn` outside the current request: its writes hold no answer. */
    quietly: fn => als.exit(fn),
    /** Resolves when everything queued so far has been written. */
    async idle() { let t; do { t = tail; await t; } while (t !== tail); }
  };
}

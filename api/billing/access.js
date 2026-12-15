/* Who may change things on JFit Cloud, and how many members a trainer may take on. Nothing here
 * deletes or hides data: an account without access reads and exports everything it has. */
import { rowAccess, trialEnd, clientLimit, clientsOf } from './plans.js';

export const VIEW_ONLY = { status: 402, body: { error: 'your trial or plan has ended: this account is view-only', code: 'view-only' } };
export const PRO_REQUIRED = { status: 402, body: { error: 'this needs JFit Pro', code: 'pro-required' } };

export function createAccess({ store, org, userById, isExempt, emailHash, now = () => Date.now() }) {
  const hashOf = user => (user.email && user.emailVerifiedAt ? emailHash(user.email) : null);

  /** The account's row; the first time there is none, it starts the 30 day Plus trial. */
  function ensureRow(user) {
    const have = store.get(user.id);
    if (have) return have;
    const hash = hashOf(user);
    const used = hash ? store.claim(hash, 'plus') : null;
    const taken = !!used && used.userId !== user.id;
    const endsAt = used?.userId === user.id ? used.endsAt : trialEnd(now());
    const row = taken
      ? { plan: 'free', status: 'expired', trialEndsAt: null, periodEndsAt: null }
      : { plan: 'plus', status: 'trialing', trialEndsAt: endsAt, periodEndsAt: null };
    store.save(user.id, row, hash && !used ? { claim: { hash, plan: 'plus', endsAt } } : {});
    return row;
  }

  // A live Pro row (or the operator's own account): what training other people takes.
  const isPro = user => {
    if (isExempt(user)) return true;
    const row = ensureRow(user);
    return row.plan === 'pro' && rowAccess(row, now());
  };

  // A member connected to a Pro trainer uses JFit free.
  const covered = user => org.get().grants.some(g => {
    if (g.kind !== 'trainer' || g.memberId !== user.id || g.status !== 'active') return false;
    if (g.gymId && (org.gym(g.gymId)?.disabled || !org.staffOf(g.gymId, g.granteeId, 'trainer'))) return false;
    const trainer = userById(g.granteeId);
    return !!trainer && !trainer.disabled && isPro(trainer);
  });

  function of(user) {
    if (isExempt(user)) return { canWrite: true, reason: 'admin' };
    const row = ensureRow(user);
    if (rowAccess(row, now())) return { canWrite: true, reason: row.status };
    if (covered(user)) return { canWrite: true, reason: 'covered' };
    return { canWrite: false, reason: 'view-only' };
  }

  /** Why `trainer` may not take `memberId` on as a new client, or null. */
  function refuseClient(trainer, memberId) {
    if (isExempt(trainer)) return null;
    const clients = clientsOf(org.get().grants, trainer.id);
    if (clients.has(memberId)) return null;
    if (!isPro(trainer)) return PRO_REQUIRED;
    const limit = clientLimit(store.get(trainer.id));
    if (clients.size < limit) return null;
    return { status: 402, body: { error: 'your plan has no room for another client', code: 'client-limit', limit, active: clients.size } };
  }

  return { ensureRow, of, isPro, covered, refuseClient };
}

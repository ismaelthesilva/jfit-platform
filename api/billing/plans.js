/* The rules of JFit Cloud's plans (docs/CLOUD_STORAGE.md section 6), as pure functions. Prices live
 * in billing (jackie-platform); only the numbers the API enforces are here. */
export const PLANS = ['free', 'plus', 'pro'];
export const STATUSES = ['trialing', 'active', 'past_due', 'canceled', 'expired'];
export const TRIAL_DAYS = 30;
export const PRO_CLIENTS = 20;
const DAY = 86400000;

const after = (when, now) => !!when && Date.parse(when) > now;

/** Whether an entitlement row still allows changes. Anything else is view-only; nothing is deleted. */
export function rowAccess(row, now) {
  if (!row || row.plan === 'free') return false;
  if (row.status === 'active') return true;
  if (row.status === 'trialing') return after(row.trialEndsAt, now);
  // A failed payment or a cancellation keeps what was paid for.
  if (row.status === 'past_due' || row.status === 'canceled') return after(row.periodEndsAt, now);
  return false;
}

export const trialEnd = now => new Date(now + TRIAL_DAYS * DAY).toISOString();
export const clientLimit = row => row?.clientLimit ?? PRO_CLIENTS;

/** The members with a live trainer connection to `trainerId`, each counted once. */
export function clientsOf(grants, trainerId) {
  return new Set(grants.filter(g => g.kind === 'trainer' && g.granteeId === trainerId && g.status === 'active').map(g => g.memberId));
}

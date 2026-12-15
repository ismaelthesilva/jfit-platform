// JFit Cloud's plan as the app words it (GET /api/billing, api/billing/). Pure; the server decides
// what an account may do.

/** How close to its end a trial starts to be mentioned. */
export const ENDING_DAYS = 7
const DAY = 86400000

export const daysLeft = (when, now = Date.now()) => Math.max(0, Math.ceil((Date.parse(when) - now) / DAY))

/** What to say without being asked: the account is view-only, its trial is about to end, or nothing. */
export function planNotice(plan, now = Date.now()) {
  if (!plan) return null
  if (!plan.canWrite) return { kind: 'ended' }
  if (plan.reason !== 'trialing' || !plan.trialEndsAt) return null
  const days = daysLeft(plan.trialEndsAt, now)
  return days <= ENDING_DAYS ? { kind: 'ending', days } : null
}

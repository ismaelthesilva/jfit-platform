// JFit Cloud's plan as the app words it (GET /api/billing, api/billing/). Pure; the server decides
// what an account may do.

/** How close to its end a trial starts to be mentioned. */
export const ENDING_DAYS = 7
/** The free days of a plan (api/billing/plans.js). */
export const TRIAL_DAYS = 30
const DAY = 86400000

export const daysLeft = (when, now = Date.now()) => Math.max(0, Math.ceil((Date.parse(when) - now) / DAY))

/** What to say without being asked: the account is view-only, its trial is about to end, or nothing. */
export function planNotice(plan, now = Date.now()) {
  if (!plan) return null
  if (!plan.canWrite) return { kind: 'ended' }
  // Already bought: the trial ends by itself and the card takes over.
  if (plan.reason !== 'trialing' || !plan.trialEndsAt || plan.subscribed) return null
  const days = daysLeft(plan.trialEndsAt, now)
  return days <= ENDING_DAYS ? { kind: 'ending', days } : null
}

/** A Stripe price (amount in minor units) as money, in the reader's way of writing it. */
export function money({ amount, currency }, locale) {
  const code = String(currency || 'usd').toUpperCase()
  const format = new Intl.NumberFormat(locale, { style: 'currency', currency: code })
  const value = amount / 10 ** format.resolvedOptions().maximumFractionDigits
  return Number.isInteger(value)
    ? new Intl.NumberFormat(locale, { style: 'currency', currency: code, minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(value)
    : format.format(value)
}

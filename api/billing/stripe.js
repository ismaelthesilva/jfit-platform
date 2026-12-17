/* The little of Stripe JFit Cloud uses, over its REST API (no SDK): a form-encoded client, the
 * webhook signature, and how a subscription reads as an entitlement. */
import crypto from 'node:crypto';

export const TOLERANCE_S = 300;
/** How long a failed renewal keeps the account writable while Stripe retries the card. */
export const GRACE_DAYS = 7;
export const INTERVALS = ['month', 'year'];
export const PAID_PLANS = ['plus', 'pro'];
// The prices are found by these lookup keys (scripts/stripe-setup.mjs makes them), so no price id
// is configured anywhere.
export const lookupKey = (plan, interval) => `jfit_${plan}_${interval}`;
/** Subscription statuses that still bill, or may again: a second checkout is refused while one is. */
export const OPEN_SUBSCRIPTION = new Set(['trialing', 'active', 'past_due', 'unpaid', 'paused']);

/** `{ a: { b: 1 }, c: [x] }` as Stripe reads it: a[b]=1&c[0]=x. Empty values are left out. */
export function formEncode(params, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') formEncode(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

export class StripeError extends Error {
  constructor(status, code) {
    // Stripe's message may repeat an e-mail address, so only the status and code are kept.
    super(`stripe answered ${status}${code ? ` (${code})` : ''}`);
    this.status = status;
    this.code = code;
  }
}

export function stripeClient({ secretKey, apiBase = 'https://api.stripe.com', fetchFn = globalThis.fetch }) {
  return async function request(method, path, params, { idempotencyKey } = {}) {
    const form = formEncode(params).toString();
    const inUrl = method === 'GET' || method === 'DELETE';
    const r = await fetchFn(apiBase + path + (inUrl && form ? '?' + form : ''), {
      method,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        ...(inUrl ? {} : { 'Content-Type': 'application/x-www-form-urlencoded' }),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {})
      },
      body: inUrl ? undefined : form,
      signal: AbortSignal.timeout(15000)
    });
    const body = await r.json().catch(() => null);
    if (!r.ok) throw new StripeError(r.status, body?.error?.code);
    return body;
  };
}

/** Whether `header` (Stripe-Signature) signs `raw` with `secret`, recently. */
export function checkStripeSignature({ secret, header, raw, now }) {
  const parts = String(header || '').split(',').map(p => p.split('='));
  const ts = parts.find(([k]) => k === 't')?.[1] || '';
  if (!/^\d{1,12}$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > TOLERANCE_S) return false;
  const want = Buffer.from(crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex'));
  return parts.some(([k, v]) => {
    const given = Buffer.from(v || '');
    return k === 'v1' && given.length === want.length && crypto.timingSafeEqual(given, want);
  });
}

const iso = seconds => (Number.isFinite(seconds) ? new Date(seconds * 1000).toISOString() : null);
const STATUS = { trialing: 'trialing', active: 'active', past_due: 'past_due', canceled: 'canceled', unpaid: 'expired', paused: 'expired' };

/** What a subscription says about the account, or null when it is not one of JFit's or has not
 *  started (`incomplete`: the first payment is still open). */
export function readSubscription(sub) {
  const item = sub?.items?.data?.[0];
  const plan = item?.price?.metadata?.jfit_plan;
  const status = STATUS[sub?.status];
  if (!status || !PAID_PLANS.includes(plan) || !sub.metadata?.userId) return null;
  const start = item.current_period_start ?? sub.current_period_start;
  const end = item.current_period_end ?? sub.current_period_end;
  let periodEndsAt = iso(end);
  // Stripe has already moved the period on to the one that was not paid.
  if (status === 'past_due') periodEndsAt = iso(start + GRACE_DAYS * 86400);
  if (status === 'canceled') periodEndsAt = iso(sub.ended_at ?? sub.canceled_at ?? end);
  return {
    userId: sub.metadata.userId, plan, status, periodEndsAt,
    trialEndsAt: status === 'trialing' ? iso(sub.trial_end) : null,
    stripeCustomerId: typeof sub.customer === 'string' ? sub.customer : sub.customer?.id || null,
    stripeSubscriptionId: sub.id
  };
}

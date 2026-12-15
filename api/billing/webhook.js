/* What jackie-platform sends to change an entitlement (docs/CLOUD_STORAGE.md, "The billing
 * endpoint"): the signature, the body, and applying it once. */
import crypto from 'node:crypto';
import { PLANS, STATUSES, PRO_CLIENTS, rowAccess } from './plans.js';

export const TOLERANCE_S = 300;
export const MAX_BODY = 16 * 1024;

export const sign = (secret, timestamp, raw) => 'v1=' + crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(raw).digest('hex');

/** null, or why the request is not one billing made just now. */
export function checkSignature({ secret, headers, raw, now }) {
  const ts = String(headers['x-jfit-timestamp'] || '');
  const given = Buffer.from(String(headers['x-jfit-signature'] || ''));
  const want = Buffer.from(sign(secret, ts, raw));
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return 'signature-invalid';
  if (!/^\d{1,12}$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > TOLERANCE_S) return 'timestamp-stale';
  return null;
}

const isoTime = v => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const short = v => (typeof v === 'string' && v.length > 0 && v.length <= 255 ? v : null);

/** The event in a clean form, or null when the body is not one. */
export function parseEvent(raw) {
  let b;
  try { b = JSON.parse(raw); } catch { return null; }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  const e = {
    eventId: short(b.eventId), occurredAt: isoTime(b.occurredAt), userId: short(b.userId), email: short(b.email),
    plan: PLANS.includes(b.plan) ? b.plan : null, status: STATUSES.includes(b.status) ? b.status : null,
    trialEndsAt: isoTime(b.trialEndsAt), periodEndsAt: isoTime(b.periodEndsAt), extraClients: b.extraClients ?? null,
    stripeCustomerId: short(b.stripeCustomerId), stripeSubscriptionId: short(b.stripeSubscriptionId)
  };
  if (!e.eventId || !e.occurredAt || !e.plan || !e.status || !(e.userId || e.email)) return null;
  if (e.status === 'trialing' && !e.trialEndsAt) return null;
  if (e.extraClients !== null && !(Number.isInteger(e.extraClients) && e.extraClients >= 0 && e.extraClients <= 100000)) return null;
  return e;
}

/** Applies a new event to `user`'s row and records it. Returns the answer's body. */
export function applyEvent({ store, emailHash, user, event, bodyHash, now, onFail }) {
  const have = store.get(user.id);
  const answer = (applied, row, reason) => ({
    ok: true, applied, ...(reason ? { reason } : {}), userId: user.id,
    entitlement: row && { plan: row.plan, status: row.status, trialEndsAt: row.trialEndsAt, periodEndsAt: row.periodEndsAt, clientLimit: row.clientLimit ?? null }
  });
  const keep = reason => {
    const result = answer(false, have, reason);
    store.save(user.id, null, { event: { id: event.eventId, bodyHash, result }, onFail });
    return result;
  };
  // Deliveries arrive out of order: an older state never replaces a newer one.
  if (have?.occurredAt && Date.parse(event.occurredAt) < Date.parse(have.occurredAt)) return keep('stale');

  let claim = null;
  if (event.status === 'trialing' && user.email && user.emailVerifiedAt) {
    const hash = emailHash(user.email);
    const used = store.claim(hash, event.plan);
    // One trial of a plan per address. An update of the trial that is still running is not a second one.
    const running = used && used.userId === user.id && Date.parse(used.endsAt) > now;
    if (used && !running) return keep('trial-used');
    claim = { hash, plan: event.plan, endsAt: event.trialEndsAt };
  }
  const row = {
    plan: event.plan, status: event.status, trialEndsAt: event.trialEndsAt, periodEndsAt: event.periodEndsAt,
    clientLimit: event.plan === 'pro' ? PRO_CLIENTS + (event.extraClients || 0) : null,
    stripeCustomerId: event.stripeCustomerId || have?.stripeCustomerId || null,
    stripeSubscriptionId: event.stripeSubscriptionId || have?.stripeSubscriptionId || null,
    occurredAt: event.occurredAt
  };
  const result = answer(true, row);
  store.save(user.id, row, { claim, event: { id: event.eventId, bodyHash, result }, onFail });
  return result;
}

export const trains = (row, now) => row.plan === 'pro' && rowAccess(row, now);

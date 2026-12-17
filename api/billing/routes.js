/* GET /api/billing for the app, and the signed endpoint billing writes entitlements through. */
import crypto from 'node:crypto';
import { checkSignature, parseEvent, applyEvent, trains, MAX_BODY } from './webhook.js';
import { clientLimit, clientsOf } from './plans.js';

export function billingRoutes({ json, readSession, audit, secret, store, access, org, emailHash, userById, userByEmail, onPro, billingUrl, checkout = null, now = () => Date.now() }) {
  // The signature covers the bytes as sent, so they are read here rather than parsed by readBody.
  const rawBody = req => new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', d => { size += d.length; if (size <= MAX_BODY) chunks.push(d); });
    req.on('end', () => resolve(size > MAX_BODY ? null : Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
  // Events being applied but not yet committed, so two deliveries at once are not both applied.
  const recent = new Map();

  const routes = {
    'GET /api/billing': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const { canWrite, reason } = access.of(user);
      const row = store.get(user.id);
      json(res, 200, {
        canWrite, reason,
        plan: row?.plan || null, status: row?.status || null, trialEndsAt: row?.trialEndsAt || null, periodEndsAt: row?.periodEndsAt || null,
        ...(row?.plan === 'pro' ? { clients: { active: clientsOf(org.get().grants, user.id).size, limit: clientLimit(row) } } : {}),
        billingUrl: billingUrl || null,
        ...(checkout ? await checkout.describe(user, row) : {})
      });
    }
  };
  const endpoint = {
    'POST /api/billing/entitlements': async (req, res) => {
      const raw = await rawBody(req);
      if (raw === null) return json(res, 413, { error: 'body too large', code: 'too-large' });
      const bad = checkSignature({ secret, headers: req.headers, raw, now: now() });
      if (bad) return json(res, 401, { error: 'the request is not signed by billing', code: bad });
      const event = parseEvent(raw);
      if (!event || req.headers['idempotency-key'] !== event.eventId) return json(res, 400, { error: 'not an entitlement event', code: 'bad-request' });
      const bodyHash = crypto.createHash('sha256').update(raw).digest('hex');
      const stored = await store.event(event.eventId);
      const seen = recent.get(event.eventId) || stored;
      if (seen) {
        if (seen.bodyHash !== bodyHash) return json(res, 409, { error: 'this event id was used for something else', code: 'idempotency-mismatch' });
        return json(res, 200, seen.result);
      }
      const user = event.userId ? userById(event.userId) : userByEmail(event.email);
      if (!user) return json(res, 404, { error: 'no such account', code: 'no-user' });
      // A failed write is answered 503 and forgotten, so the retry is applied.
      const result = applyEvent({ store, emailHash, user, event, bodyHash, now: now(), onFail: () => recent.delete(event.eventId) });
      recent.set(event.eventId, { bodyHash, result });
      setTimeout(() => recent.delete(event.eventId), 60000).unref();
      const row = store.get(user.id);
      if (result.applied) {
        audit(req, 'billing.entitlement', { user, msg: `${row.plan} ${row.status}` });
        if (trains(row, now())) onPro(user);
      }
      json(res, 200, result);
    }
  };
  // Without a shared secret there is nothing to verify, so there is no endpoint.
  return secret ? { ...routes, ...endpoint } : routes;
}

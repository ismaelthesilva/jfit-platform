/* Buying and managing a plan with Stripe: Checkout, the customer portal, and the webhook that
 * writes what Stripe says into the entitlement (docs/CLOUD_STORAGE.md section 11). */
import crypto from 'node:crypto';
import { applyEvent, trains } from './webhook.js';
import { rowAccess, TRIAL_DAYS } from './plans.js';
import {
  checkStripeSignature, readSubscription, lookupKey, INTERVALS, PAID_PLANS, OPEN_SUBSCRIPTION
} from './stripe.js';

const MAX_WEBHOOK = 512 * 1024;
const PRICE_TTL_MS = 10 * 60000;
// Stripe refuses a trial that ends less than two days from now.
const MIN_TRIAL_MS = 49 * 3600000;
const HANDLED = new Set(['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'customer.subscription.paused', 'customer.subscription.resumed']);

export function createStripeBilling({ request, webhookSecret, json, readBody, readSession, audit, store, access, emailHash, userById, onPro, appUrl, now = () => Date.now(), log = console }) {
  const hashOf = user => (user.email && user.emailVerifiedAt ? emailHash(user.email) : null);
  const subscribed = row => !!row?.stripeSubscriptionId && ['trialing', 'active', 'past_due'].includes(row.status);
  const unreachable = (res, e) => {
    log.error('billing:', e.message);
    json(res, 502, { error: 'the payment service did not answer, try again', code: 'billing-unavailable' });
  };

  let cache = null;
  async function prices() {
    if (cache && cache.until > now()) return cache.value;
    const keys = PAID_PLANS.flatMap(p => INTERVALS.map(i => lookupKey(p, i)));
    const list = await request('GET', '/v1/prices', { lookup_keys: keys, active: true, limit: 100 });
    const value = {};
    for (const price of list.data) {
      for (const plan of PAID_PLANS) {
        for (const interval of INTERVALS) {
          if (price.lookup_key === lookupKey(plan, interval)) (value[plan] ||= {})[interval] = { id: price.id, amount: price.unit_amount, currency: price.currency };
        }
      }
    }
    cache = { value, until: now() + PRICE_TTL_MS };
    return value;
  }

  /** What GET /api/billing adds: what can be bought here, and whether it already is. */
  async function describe(user, row) {
    let offered = null;
    try {
      offered = Object.fromEntries(Object.entries(await prices()).map(([plan, byInterval]) =>
        [plan, Object.fromEntries(Object.entries(byInterval).map(([i, p]) => [i, { amount: p.amount, currency: p.currency }]))]));
    } catch (e) { log.error('billing:', e.message); }
    const hash = hashOf(user);
    return { checkout: !!offered && Object.keys(offered).length > 0, prices: offered, subscribed: subscribed(row), proTrial: !(hash && store.claim(hash, 'pro')) };
  }

  async function customerOf(user) {
    const row = access.ensureRow(user);
    if (row.stripeCustomerId) return row.stripeCustomerId;
    const customer = await request('POST', '/v1/customers', { email: user.email, metadata: { userId: user.id } }, { idempotencyKey: `jfit-customer-${user.id}` });
    store.save(user.id, { ...store.get(user.id), stripeCustomerId: customer.id });
    return customer.id;
  }
  const subscriptionsOf = async customer => (await request('GET', '/v1/subscriptions', { customer, status: 'all', limit: 100 })).data;

  /** Before an account is deleted: removing the customer in Stripe ends every subscription and
   *  any checkout still open. Throws when Stripe cannot be asked, so nobody keeps being charged. */
  async function forget(user) {
    const customer = store.get(user.id)?.stripeCustomerId;
    if (!customer) return;
    try { await request('DELETE', `/v1/customers/${encodeURIComponent(customer)}`); }
    catch (e) { if (e.code !== 'resource_missing') throw e; }
  }

  // Events being handled, so two deliveries at once are not both applied.
  const running = new Set();

  async function apply(req, event) {
    const object = event.data?.object;
    const ref = event.type === 'checkout.session.completed' ? object?.subscription : object?.id;
    const subId = typeof ref === 'string' ? ref : ref?.id;
    if (!subId) return { ignored: true };
    // Events arrive late and out of order, so the subscription is read as it is now.
    const occurredAt = new Date(now()).toISOString();
    const sub = await request('GET', `/v1/subscriptions/${encodeURIComponent(subId)}`);
    const read = readSubscription(sub);
    const user = read && userById(read.userId);
    if (!user) return { ignored: true };
    const have = store.get(user.id);
    // An older or abandoned subscription ending must not take away what another one pays for.
    if (have?.stripeSubscriptionId && have.stripeSubscriptionId !== subId && !OPEN_SUBSCRIPTION.has(sub.status) && rowAccess(have, now())) return { ignored: true };
    const result = applyEvent({
      store, emailHash, user, bodyHash: crypto.createHash('sha256').update(event.id).digest('hex'), now: now(),
      event: { ...read, eventId: event.id, occurredAt, extraClients: null }
    });
    // One trial per address: a second one (a plan switched in the portal) starts paying now.
    if (result.reason === 'trial-used' && sub.trial_end * 1000 > now()) {
      await request('POST', `/v1/subscriptions/${encodeURIComponent(subId)}`, { trial_end: 'now', proration_behavior: 'none' });
    }
    if (result.applied) {
      const row = store.get(user.id);
      audit(req, 'billing.entitlement', { user, msg: `${row.plan} ${row.status}` });
      if (trains(row, now())) onPro(user);
    }
    return { applied: !!result.applied };
  }

  // The signature covers the bytes as sent.
  const rawBody = req => new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', d => { size += d.length; if (size <= MAX_WEBHOOK) chunks.push(d); });
    req.on('end', () => resolve(size > MAX_WEBHOOK ? null : Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });

  const routes = {
    'POST /api/billing/checkout': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const { plan, interval } = await readBody(req);
      if (!PAID_PLANS.includes(plan) || !INTERVALS.includes(interval)) return json(res, 400, { error: 'no such plan', code: 'bad-request' });
      if (!hashOf(user)) return json(res, 403, { error: 'confirm your e-mail first', code: 'email-unverified' });
      try {
        const price = (await prices())[plan]?.[interval];
        if (!price) return json(res, 400, { error: 'that plan is not on sale', code: 'bad-request' });
        const customer = await customerOf(user);
        if ((await subscriptionsOf(customer)).some(s => OPEN_SUBSCRIPTION.has(s.status))) {
          return json(res, 409, { error: 'there is already a subscription: change it in the billing portal', code: 'already-subscribed' });
        }
        const trial = {};
        if (plan === 'pro' && !store.claim(hashOf(user), 'pro')) trial.trial_period_days = TRIAL_DAYS;
        // Plus bought during its free trial keeps the days that are left.
        const own = store.get(user.id);
        if (plan === 'plus' && own?.plan === 'plus' && own.status === 'trialing' && Date.parse(own.trialEndsAt) - now() > MIN_TRIAL_MS) {
          trial.trial_end = Math.floor(Date.parse(own.trialEndsAt) / 1000);
        }
        const session = await request('POST', '/v1/checkout/sessions', {
          mode: 'subscription', customer, client_reference_id: user.id,
          line_items: [{ price: price.id, quantity: 1 }],
          // A card is asked for even when nothing is charged today.
          payment_method_collection: 'always',
          subscription_data: { metadata: { userId: user.id }, ...trial },
          success_url: `${appUrl}/?billing=success`, cancel_url: `${appUrl}/`
        });
        json(res, 200, { url: session.url });
      } catch (e) { unreachable(res, e); }
    },
    'POST /api/billing/portal': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const customer = store.get(user.id)?.stripeCustomerId;
      if (!customer) return json(res, 409, { error: 'there is no subscription to manage', code: 'no-subscription' });
      try {
        // The portal set up by scripts/stripe-setup.mjs, which allows switching plans.
        const configs = await request('GET', '/v1/billing_portal/configurations', { active: true, limit: 100 });
        const session = await request('POST', '/v1/billing_portal/sessions', {
          customer, return_url: `${appUrl}/`, configuration: configs.data.find(c => c.metadata?.jfit)?.id
        });
        json(res, 200, { url: session.url });
      } catch (e) { unreachable(res, e); }
    },
    'POST /api/billing/stripe': async (req, res) => {
      const raw = await rawBody(req);
      if (raw === null) return json(res, 413, { error: 'body too large', code: 'too-large' });
      if (!checkStripeSignature({ secret: webhookSecret, header: req.headers['stripe-signature'], raw, now: now() })) {
        return json(res, 401, { error: 'the request is not signed by Stripe', code: 'signature-invalid' });
      }
      let event;
      try { event = JSON.parse(raw); } catch { event = null; }
      if (!event?.id || !event.type) return json(res, 400, { error: 'not a Stripe event', code: 'bad-request' });
      if (!HANDLED.has(event.type) || await store.event(event.id)) return json(res, 200, { ok: true });
      // Still being handled: an error makes Stripe deliver it again later.
      if (running.has(event.id)) return json(res, 409, { error: 'already being handled', code: 'busy' });
      running.add(event.id);
      try { json(res, 200, { ok: true, ...await apply(req, event) }); }
      catch (e) { unreachable(res, e); }
      finally { running.delete(event.id); }
    }
  };

  return { routes, describe, forget };
}

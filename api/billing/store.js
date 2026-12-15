/* Entitlements, trial claims and delivered billing events in Postgres. Entitlements and claims are
 * held in memory (the server reads them on every change it is asked to make) and written through the
 * write queue, so an answer waits for them like for any other write (storage/pg/http.js). */
const iso = v => (v ? new Date(v).toISOString() : null);

const fromRow = r => ({
  plan: r.plan, status: r.status, trialEndsAt: iso(r.trial_ends_at), periodEndsAt: iso(r.period_ends_at),
  clientLimit: r.client_limit, stripeCustomerId: r.stripe_customer_id, stripeSubscriptionId: r.stripe_subscription_id,
  occurredAt: iso(r.occurred_at)
});

const UPSERT = `insert into entitlements (user_id, plan, status, trial_ends_at, period_ends_at, client_limit, stripe_customer_id, stripe_subscription_id, occurred_at, updated_at)
  values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
  on conflict (user_id) do update set plan = $2, status = $3, trial_ends_at = $4, period_ends_at = $5, client_limit = $6,
    stripe_customer_id = $7, stripe_subscription_id = $8, occurred_at = $9, updated_at = now()`;
const upsertValues = (uid, r) => [uid, r.plan, r.status, r.trialEndsAt || null, r.periodEndsAt || null, r.clientLimit ?? null,
  r.stripeCustomerId || null, r.stripeSubscriptionId || null, r.occurredAt || null];
const CLAIM = `insert into trial_claims (email_hash, plan, user_id, ends_at) values ($1, $2, $3, $4)
  on conflict (email_hash, plan) do update set user_id = $3, ends_at = $4`;

export async function createBillingStore({ db, queue }) {
  const rows = new Map((await db.query('select * from entitlements')).rows.map(r => [r.user_id, fromRow(r)]));
  const claims = new Map((await db.query('select * from trial_claims')).rows.map(r => [r.email_hash + '|' + r.plan, { userId: r.user_id, endsAt: iso(r.ends_at) }]));
  const restore = (map, key, was) => () => { if (was === undefined) map.delete(key); else map.set(key, was); };

  return {
    get: uid => rows.get(uid) || null,
    claim: (hash, plan) => claims.get(hash + '|' + plan) || null,
    /** Writes the row, and with it the trial claim and the delivered event, in one transaction. */
    save(uid, row, { claim = null, event = null, onFail } = {}) {
      const key = claim && claim.hash + '|' + claim.plan;
      const undo = [restore(rows, uid, rows.get(uid)), claim && restore(claims, key, claims.get(key))];
      if (row) rows.set(uid, row);
      if (claim) claims.set(key, { userId: uid, endsAt: claim.endsAt });
      queue.push(() => db.tx(async t => {
        if (row) await t.query(UPSERT, upsertValues(uid, row));
        if (claim) await t.query(CLAIM, [claim.hash, claim.plan, uid, claim.endsAt]);
        if (event) await t.query('insert into billing_events (event_id, body_hash, result) values ($1, $2, $3)', [event.id, event.bodyHash, JSON.stringify(event.result)]);
      }), { onFail: () => { undo.forEach(u => u && u()); onFail?.(); } });
    },
    remove(uid) {
      const was = rows.get(uid);
      if (!was) return;
      rows.delete(uid);
      queue.push(() => db.query('delete from entitlements where user_id = $1', [uid]), { onFail: restore(rows, uid, was) });
    },
    async event(id) {
      const r = (await db.query('select body_hash, result from billing_events where event_id = $1', [id])).rows[0];
      return r ? { bodyHash: r.body_hash, result: typeof r.result === 'string' ? JSON.parse(r.result) : r.result } : null;
    }
  };
}

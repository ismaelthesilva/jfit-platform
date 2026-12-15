/* E-mail verification and recovery, registered only in CLOUD_MODE (docs/CLOUD_STORAGE.md section 5).
 * The first two routes answer the same whether or not an account has the address: only someone who
 * reads that mailbox ever learns it. */
import { codeMail } from './mailer.js';
import { CODE_TTL_MS } from './codes.js';

const PURPOSES = new Set(['verify', 'recover']);
const CODE_ERRORS = {
  invalid: [400, { error: 'that code is not right', code: 'code-invalid' }],
  expired: [400, { error: 'that code has expired, ask for a new one', code: 'code-expired' }],
  attempts: [429, { error: 'too many tries, ask for a new code', code: 'code-attempts' }]
};

export function emailRoutes(d) {
  const { json, readBody, text, audit, auditFail, limitAddress, normalizeEmail, codes, tickets, mailer } = d;
  const invalidEmail = res => json(res, 400, { error: 'that is not an e-mail address', code: 'email-invalid' });
  const limited = (res, wait) => json(res, 429, { error: 'too many attempts, try again later', code: 'rate-limited', retryAfter: wait }, { 'Retry-After': String(wait) });
  const unverified = res => json(res, 403, { error: 'confirm your e-mail first', code: 'email-unverified' });
  // Whether any of the named limits is spent, counting this request against each.
  async function throttled(res, checks) {
    let wait = 0;
    for (const [name, who] of checks) wait = Math.max(wait, await codes.limit(name, who));
    if (wait) limited(res, wait);
    return wait > 0;
  }

  return {
    'POST /api/email/start': async (req, res) => {
      const body = await readBody(req);
      const email = normalizeEmail(body.email);
      if (!email) return invalidEmail(res);
      const purpose = PURPOSES.has(body.purpose) ? body.purpose : 'verify';
      // The network address first: one stranger hammering an address must not spend its budget
      // once their own is gone.
      if (await throttled(res, [['startPerAddress', limitAddress(req)]])) return;
      if (await throttled(res, [['startCooldown', email]])) return;
      if (await throttled(res, [['startPerEmail', email]])) return;
      const code = await codes.issue(email, purpose);
      try { await mailer.send({ to: email, ...codeMail(code, { lang: text(body.lang), minutes: CODE_TTL_MS / 60000 }) }); }
      catch (e) {
        console.error('mail not sent:', e.message);
        return json(res, 503, { error: 'the e-mail could not be sent, try again later', code: 'email-unavailable' });
      }
      audit(req, 'auth.code.sent', { msg: purpose });
      json(res, 200, { ok: true, resendAfter: 60 });
    },

    'POST /api/email/verify': async (req, res) => {
      const body = await readBody(req);
      const email = normalizeEmail(body.email);
      if (!email) return invalidEmail(res);
      if (await throttled(res, [['verifyPerAddress', limitAddress(req)]])) return;
      if (await throttled(res, [['verifyPerEmail', email]])) return;
      const verdict = await codes.check(email, text(body.code));
      if (verdict !== 'ok') {
        auditFail(req, 'auth.code.fail', { ok: false, msg: verdict });
        return json(res, ...CODE_ERRORS[verdict]);
      }
      const user = d.accountByEmail(email);
      audit(req, 'auth.code.ok', user ? { user } : {});
      json(res, 200, { ticket: tickets.issue(email), account: !!user, ...(user ? { name: user.name } : {}) });
    },

    // Lost access: a new passkey for the account of a confirmed address. It replaces the admin's
    // recovery code of a self-hosted server, and ends every other session the same way.
    'POST /api/email/recover/options': async (req, res) => {
      const body = await readBody(req);
      const email = tickets.email(text(body.ticket));
      if (!email) return unverified(res);
      const user = d.accountByEmail(email);
      if (!user) return json(res, 404, { error: 'no profile has this e-mail', code: 'no-account' });
      if (user.disabled) return json(res, 403, { error: 'this account is disabled', code: 'disabled' });
      const options = await d.passkeyOptions(user);
      const cid = d.putChallenge({ kind: 'email-recover', challenge: options.challenge, uid: user.id, ticket: text(body.ticket) });
      json(res, 200, { cid, options, id: user.id, name: user.name });
    },

    'POST /api/email/recover/verify': async (req, res) => {
      const body = await readBody(req);
      const c = d.takeChallenge(text(body.cid));
      if (!c || c.kind !== 'email-recover') return json(res, 400, { error: 'challenge expired, try again', code: 'challenge-expired' });
      const before = d.userById(c.uid);
      const cred = await d.newPasskey(req, res, c, body, 'auth.recovery.fail', before || { id: c.uid });
      if (!cred) return;
      // Everything above awaited: check the ticket and the account again.
      if (!tickets.email(c.ticket)) return unverified(res);
      const user = d.userById(c.uid);
      if (!user || user.disabled) return json(res, 403, { error: 'this account is disabled', code: 'disabled' });
      tickets.burn(c.ticket);
      d.recover(req, res, user, cred);
    }
  };
}

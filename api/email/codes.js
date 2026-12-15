/* One-time e-mail codes (docs/CLOUD_STORAGE.md section 5). Six digits, ten minutes, five tries, one
 * use, the newest one only. Only keyed hashes are stored: of the code together with the address,
 * and of the address. Rate limits live in the database, so they survive a restart. */
import crypto from 'node:crypto';

export const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_ATTEMPTS = 5;
// [hits, per milliseconds] per address and per network address.
export const LIMITS = {
  startCooldown: [1, 60 * 1000],
  startPerEmail: [6, 60 * 60 * 1000],
  startPerAddress: [20, 60 * 60 * 1000],
  verifyPerEmail: [15, 60 * 60 * 1000],
  verifyPerAddress: [40, 10 * 60 * 1000]
};

export const newCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

export function createCodes({ db, secret, now = Date.now }) {
  const mac = (kind, value) => crypto.createHmac('sha256', secret).update(`${kind}:${value}`).digest('hex');
  const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };

  return {
    emailHash: email => mac('email', email),

    /** Counts one hit against `name` for `who`. 0, or the seconds to wait. */
    async limit(name, who) {
      const [max, windowMs] = LIMITS[name];
      const t = now(), start = t - (t % windowMs);
      const r = await db.query(`insert into rate_limit_hits (key, window_start, count) values ($1, $2, 1)
        on conflict (key, window_start) do update set count = rate_limit_hits.count + 1 returning count`,
      [`${name}:${mac('limit', who)}`, new Date(start)]);
      return r.rows[0].count > max ? Math.max(1, Math.ceil((start + windowMs - t) / 1000)) : 0;
    },

    /** A new code for the address; the older ones stop working. Returns the code to send. */
    async issue(email, purpose) {
      const code = newCode(), t = now(), hash = mac('email', email);
      await db.tx(async q => {
        await q.query('update email_codes set used_at = $1 where email_hash = $2 and used_at is null', [new Date(t), hash]);
        await q.query('insert into email_codes (id, email_hash, code_hash, purpose, expires_at, created_at) values ($1, $2, $3, $4, $5, $6)',
          [crypto.randomBytes(12).toString('base64url'), hash, mac('code', `${email}:${code}`), purpose, new Date(t + CODE_TTL_MS), new Date(t)]);
      });
      return code;
    },

    /** 'ok' | 'invalid' | 'expired' | 'attempts' */
    async check(email, typed) {
      const t = now();
      const row = (await db.query('select id, code_hash, expires_at from email_codes where email_hash = $1 and used_at is null order by created_at desc limit 1',
        [mac('email', email)])).rows[0];
      if (!row || new Date(row.expires_at).getTime() <= t) return 'expired';
      // The try is counted before the answer is known, so a burst cannot get more than five.
      const tried = await db.query('update email_codes set attempts = attempts + 1 where id = $1 and attempts < $2 returning id', [row.id, MAX_ATTEMPTS]);
      if (!tried.rows.length) return 'attempts';
      if (!same(row.code_hash, mac('code', `${email}:${String(typed).replace(/\D/g, '')}`))) return 'invalid';
      // Single use: only the caller that marks it wins.
      const used = await db.query('update email_codes set used_at = $1 where id = $2 and used_at is null returning id', [new Date(t), row.id]);
      return used.rows.length ? 'ok' : 'expired';
    },

    async sweep() {
      const old = new Date(now() - 24 * 60 * 60 * 1000);
      await db.query('delete from email_codes where expires_at < $1', [old]);
      await db.query('delete from rate_limit_hits where window_start < $1', [old]);
    }
  };
}

/* What a right code buys: a short-lived ticket saying "this caller reads that address". Kept in
   memory like the passkey challenges (one instance). */
export const TICKET_TTL_MS = 20 * 60 * 1000;
export function createTickets({ now = Date.now, max = 5000 } = {}) {
  const m = new Map();
  return {
    issue(email) {
      while (m.size >= max) m.delete(m.keys().next().value);
      const id = crypto.randomBytes(24).toString('base64url');
      m.set(id, { email, exp: now() + TICKET_TTL_MS });
      return id;
    },
    email(id) {
      const t = m.get(id);
      if (!t || t.exp <= now()) { m.delete(id); return null; }
      return t.email;
    },
    burn: id => { m.delete(id); }
  };
}

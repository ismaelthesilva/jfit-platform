/* JFit Cloud (docs/CLOUD_STORAGE.md). Everything the hosted version changes is switched by
 * CLOUD_MODE=1 together with JFIT_DATABASE_URL; without both this is the self-hosted server,
 * unchanged. */
const on = v => /^(1|true|yes|on)$/i.test(v || '');

export function cloudConfig(env = process.env, log = console) {
  const wanted = on(env.CLOUD_MODE);
  const url = String(env.JFIT_DATABASE_URL || '').trim();
  if (!wanted) return { on: false };
  if (!url) {
    log.warn('CLOUD_MODE is set but JFIT_DATABASE_URL is not: running as a self-hosted server on files');
    return { on: false };
  }
  const problems = [];
  const secret = String(env.APP_SECRET || '').trim();
  if (secret.length < 32) problems.push('APP_SECRET (at least 32 characters)');
  const vapid = { publicKey: String(env.VAPID_PUBLIC_KEY || '').trim(), privateKey: String(env.VAPID_PRIVATE_KEY || '').trim() };
  if (!vapid.publicKey || !vapid.privateKey) problems.push('VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY');
  return { on: true, url, secret, vapid, problems };
}

// Settings the hosted version does not offer yet.
export function applyCloudDefaults(env = process.env) {
  env.MEDIA_UPLOADS = '0';
  env.LIBRARY = 'off';
  // Every account starts with a confirmed e-mail: the other ways of making one are off.
  env.PASSWORD_LOGIN = '0';
  // No "continue without account": the hosted version is for accounts, with a plan.
  env.ALLOW_GUEST = '0';
  env.OIDC_ISSUER = '';
}

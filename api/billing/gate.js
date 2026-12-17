/* Which changes a view-only account is refused (402 view-only), and which need Pro. Every route
 * that changes something is in exactly one of the lists, and a test holds them to openapi.yaml:
 * reading, signing in, privacy, leaving and deleting always stay open. */

// Refused when view-only.
export const NEEDS_PLAN = new Set([
  'PUT /api/data', 'PUT /api/token/data', 'PUT /api/media/{hash}',
  'POST /api/coach/plan', 'POST /api/coach/review', 'POST /api/coach/debrief', 'POST /api/coach/ask', 'POST /api/coach/adapt',
  'POST /api/coach/cohort/share', 'POST /api/coach/pending/resolve',
  'POST /api/integrations/connect', 'POST /api/integrations/update', 'POST /api/integrations/test', 'POST /api/integrations/retry',
  'POST /api/shared', 'PATCH /api/shared/{id}', 'DELETE /api/shared/{id}', 'POST /api/shared/{id}/import', 'POST /api/shared/{id}/report',
  'POST /api/gym/code'
]);

// Training other people: refused without a live Pro plan. (Taking on a new client is checked in the
// routes that do it: access.js refuseClient.)
export const NEEDS_PRO = new Set([
  'POST /api/trainer/codes', 'POST /api/trainer/ops', 'POST /api/trainer/assign', 'POST /api/trainer/comment'
]);

// Open to everyone signed in (or signing in).
export const ALWAYS_OPEN = new Set([
  'POST /api/register/options', 'POST /api/register/verify', 'POST /api/register/password',
  'POST /api/login/options', 'POST /api/login/verify', 'POST /api/login/password', 'POST /api/login/password-reset',
  'POST /api/logout', 'POST /api/logout/all',
  'POST /api/email/start', 'POST /api/email/verify', 'POST /api/email/recover/options', 'POST /api/email/recover/verify',
  'POST /api/oidc/app/redeem', 'POST /api/oidc/link', 'POST /api/oidc/unlink',
  'POST /api/oauth/register', 'POST /api/oauth/approve', 'POST /api/oauth/deny', 'POST /api/oauth/token', 'POST /api/oauth/revoke',
  'POST /api/account/delete', 'POST /api/account/password', 'DELETE /api/account/password',
  'POST /api/account/email', 'DELETE /api/account/email',
  'POST /api/account/passkeys/options', 'POST /api/account/passkeys/verify', 'POST /api/account/passkeys/rename', 'DELETE /api/account/passkeys',
  'POST /api/account/device-link', 'POST /api/device-link/options', 'POST /api/device-link/verify',
  'POST /api/tokens', 'POST /api/tokens/revoke',
  // Reading: a calendar feed, and the housekeeping of photos already stored.
  'POST /api/calendar', 'POST /api/calendar/revoke', 'POST /api/media/missing', 'POST /api/media/sweep',
  // Devices: pairing, and the watch relay. What a watch hands over reaches the account only through
  // PUT /api/data, so it waits on the watch or in the box and is not lost.
  'POST /api/pair/create', 'POST /api/pair/redeem',
  'POST /api/watch/pair', 'POST /api/watch/redeem', 'POST /api/watch/unlink', 'PUT /api/watch/snapshot', 'POST /api/watch/ack', 'POST /api/watch/box',
  'POST /api/push/subscribe', 'POST /api/push/unsubscribe', 'POST /api/push/test', 'POST /api/push/rest-timer', 'POST /api/push/rest-timer/cancel',
  'POST /api/activity',
  // Sharing: connecting to a trainer is how a member becomes covered; the rest is leaving, privacy
  // and tidying. Accepting a suggestion is checked in its route.
  'POST /api/sharing/code', 'POST /api/sharing/connect', 'POST /api/sharing/decline', 'POST /api/sharing/update',
  'POST /api/sharing/disconnect', 'POST /api/sharing/leave', 'POST /api/sharing/inbox/seen', 'POST /api/sharing/inbox/answer', 'POST /api/sharing/undo',
  'POST /api/trainer/codes/revoke', 'POST /api/trainer/requests/answer', 'POST /api/trainer/disconnect', 'POST /api/trainer/leave-gym', 'POST /api/gym/staff',
  'POST /api/integrations/disconnect', 'POST /api/coach/forget',
  'POST /api/billing/entitlements', 'POST /api/billing/checkout', 'POST /api/billing/portal', 'POST /api/billing/stripe'
]);
// Everything under /api/admin/ is the operator's and is open as well.
export const isOpen = key => ALWAYS_OPEN.has(key) || / \/api\/admin\//.test(key);

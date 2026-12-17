# JFit Cloud: storage and sign-in design

Status: **built: storage, e-mail sign-up and plans; see "Progress" and [the handoff](CLOUD_STORAGE_HANDOFF.md).**
Scope: the hosted JFit (Plus and Pro plans) on Postgres (Neon). The self-hosted, free version keeps
working exactly as it does today (JSON files in `DATA_DIR`).

## 1. Goals and rules

1. One codebase. Files by default (self-hosted); Postgres when `CLOUD_MODE=1` and
   `JFIT_DATABASE_URL` are both set.
2. Standard Postgres only (no Neon-only features in the schema), so the database can move.
3. Keep today's sync contract: per-user document, server-owned `_rev`, compare-and-set, merge in
   `sync-stamps.js` mirroring `frontend/src/lib/sync-merge.js`. The client does not change.
4. Cloud accounts have a **verified e-mail**. Self-hosted accounts keep the optional e-mail.
5. Billing is part of the API: Stripe Checkout, the customer portal and a webhook (section 11). Only
   the API writes the `entitlements` table.
6. Never commit secrets. Connection strings live in the host's environment and in the local
   `.env.local.jfit` (git-ignored).

## 2. Inventory: everything the API writes today

| Today (`DATA_DIR`) | Written by | Holds | Cloud target |
| --- | --- | --- | --- |
| `db.json` (+ `.bak`) | `server.js` `saveDb()` | `users`, `creds` (passkeys), `subs` (push), `invites`, `deviceLinks`, `apiTokens`, session version per user | tables `users`, `passkeys`, `push_subscriptions`, `invites`, `device_links`, `api_tokens` |
| `state-<uid>.json` | `PUT /api/data` | the member's whole training document, `_rev`, `_wids`, `_ts` | table `user_state` (JSONB + `rev`) |
| `watch-<uid>.json` | watch relay | watch pairing/queue data | table `watch_state` (JSONB) |
| `org.json` (+ `.bak`) | `trainers/org-store.js` | `gyms`, `staff`, `trainers`, `memberships`, `grants`, `consents`, `codes` | tables of the same names |
| `share/<uid>.json` | `share-log.js` | per-member sharing log, inbox, undo | table `share_log` (JSONB per member) |
| `integrations/u-<uid>.json`, `outbox.json` | `integrations/store.js`, `outbox.js` | sealed connections, sync log, send queue | tables `integrations`, `integration_outbox` (still sealed with the app secret) |
| `uploads/<uid>/<sha>.<ext>`, `.gc.json` | `media.js` | progress photos, avatars | object storage + table `media_objects` |
| `shared/items.json`, `blocklist.json`, `shared/media/` | `library/store.js` | the shared routine library | tables `library_items`, `library_blocklist`; files to object storage |
| `coach.json`, `coach-auth-<uid>.json`, `coach/` | `coach/*` | AI coach settings, per-profile credentials, jobs | tables `coach_config`, `coach_auth` (sealed), `coach_jobs` |
| `audit.log` | `audit()` in `server.js` | append-only admin/security events | table `audit_events` (append-only, capped by age/count as today) |
| `vapid.json`, `secret` | first boot | push keys, signing secret | **environment variables** (`VAPID_*`, `APP_SECRET`), not the database |
| in memory | `server.js` | WebAuthn `challenges`, `pairings`, `watchCodes`, `oauthPending/Codes`, rate limits, presence | stays in memory for a single instance; see section 7 |

Operational scripts that go through the admin socket (`recover.js`) are replaced in the cloud by the
e-mail recovery flow in section 5. They stay for self-hosted.

## 3. Storage layer

A thin interface in `api/storage/` with two adapters. The server stops calling `fs` directly for
the data above and calls the interface instead.

```
storage.accounts      load(), save(change)            // users, creds, subs, invites, deviceLinks, apiTokens
storage.state         read(uid), write(uid, doc, expectedRev) -> { ok, rev } | { conflict, current }
storage.org           load(), save(change)
storage.shareLog      read(uid), write(uid, doc)
storage.integrations  read(uid), write(uid, doc), outbox*
storage.media         put/get/delete by (uid, hash), list(uid)
storage.library       items/blocklist/media
storage.audit         append(event), query(filter), clear()
storage.coach         config, auth(uid), jobs
```

`file` adapter = today's code moved behind the interface, byte-for-byte compatible (same files,
same atomic write, same `.bak`). `postgres` adapter = this document. The existing test suite runs
against both adapters.

Today `db.json` and `org.json` are held in memory and rewritten whole on every change. In
Postgres each change is a row-level write in a transaction. The in-memory copy that
`permissions.js` reads on every request becomes a short-lived cache invalidated by writes.

## 3b. Constraint found in the code: the server is synchronous

`server.js` reads and writes with `fs.*Sync` on purpose. For example `writeStateAs()` is described as
"synchronous from read to rename so nothing can write in between", and `db` / `org` are in-memory
objects mutated and saved in the same tick. Atomicity of read-modify-write comes from that.
Postgres calls are asynchronous, so the storage layer cannot be a drop-in `fs` replacement.

Approach for the hosted version (single instance, section 7):
- **Accounts and org** (`db`, `org`) stay as in-memory objects, loaded from Postgres at boot, and every
  change is written through to Postgres before the response is sent (the route awaits the write).
  Reads stay synchronous, so permission checks and all the existing logic are untouched.
- **Per-user state** (`user_state`) is read and written through the interface with `await`, with the
  `rev` compare-and-set in SQL. The routes that touch it (`GET/PUT /api/data`, trainer writes,
  tokens) become `async`; the in-memory `stateCache` stays in front of it.
- A change that is acknowledged to a client is always committed first, the same promise the file
  adapter makes with fsync.
- This is why the first phase is a refactor with the file adapter and green tests, before any
  Postgres traffic.

## 4. Schema (Postgres)

IDs keep the existing formats (`base64url` strings), so exported/imported data keeps its ids.

```sql
-- accounts ---------------------------------------------------------------
create table users (
  id            text primary key,
  name          text not null,
  name_key      text not null,                 -- nameKey(): NFKC, trimmed, lower-case
  email         text,                          -- normalized; unique when set
  email_verified_at timestamptz,
  pw            jsonb,                         -- { h, set } scrypt hash, as today
  admin         boolean not null default false,
  owner         boolean not null default false,
  session_version integer not null default 0,  -- "sign out everywhere"
  disabled      boolean not null default false,
  extra         jsonb not null default '{}',   -- any user field not promoted yet
  created_at    timestamptz not null default now()
);
create unique index users_email_uq on users (email) where email is not null;
create index users_name_key_ix on users (name_key);

create table passkeys (
  id            text primary key,              -- credential id
  user_id       text not null references users(id) on delete cascade,
  public_key    text not null,
  counter       bigint not null default 0,
  transports    text[] not null default '{}',
  name          text,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);
create index passkeys_user_ix on passkeys (user_id);

create table push_subscriptions (
  endpoint text primary key, user_id text not null references users(id) on delete cascade,
  device_id text, keys jsonb not null, created_at timestamptz not null default now()
);
create table invites       (id text primary key, hash text not null, created_by text, uses int not null default 0,
                            max_uses int not null default 1, expires_at timestamptz, created_at timestamptz not null default now());
create table device_links  (hash text primary key, user_id text not null references users(id) on delete cascade, expires_at timestamptz not null);
create table api_tokens    (id text primary key, user_id text not null references users(id) on delete cascade,
                            h text not null unique, name text, scopes jsonb not null, expires_at timestamptz,
                            created_at timestamptz not null default now(), last_used_at timestamptz);

-- the member's training document ------------------------------------------
create table user_state (
  user_id    text primary key references users(id) on delete cascade,
  rev        bigint not null default 0,        -- the server-owned _rev
  doc        jsonb not null,                   -- includes _wids and _ts, exactly as in state-<uid>.json
  updated_at timestamptz not null default now()
);
-- write: update user_state set doc=$1, rev=rev+1, updated_at=now() where user_id=$2 and rev=$3
-- zero rows updated => conflict, return the current doc (same answer as today).

create table watch_state (user_id text primary key references users(id) on delete cascade, doc jsonb not null);
create table share_log   (user_id text primary key references users(id) on delete cascade, doc jsonb not null);

-- trainers, studios, consent (docs/TRAINERS.md) ------------------------------
create table gyms         (id text primary key, name text not null, contact text, disabled boolean not null default false, created_at timestamptz not null default now());
create table staff        (gym_id text not null references gyms(id) on delete cascade, user_id text not null references users(id) on delete cascade,
                           role text not null check (role in ('lead','trainer')), since timestamptz not null, until timestamptz, source text,
                           primary key (gym_id, user_id, since));
create table trainers     (user_id text not null references users(id) on delete cascade, since timestamptz not null, until timestamptz, source text,
                           primary key (user_id, since));
create table memberships  (gym_id text not null references gyms(id) on delete cascade, user_id text not null references users(id) on delete cascade,
                           since timestamptz not null, until timestamptz, primary key (gym_id, user_id, since));
create table grants       (id text primary key, member_id text not null references users(id) on delete cascade,
                           kind text not null check (kind in ('trainer','lead')), grantee_id text not null references users(id) on delete cascade,
                           gym_id text references gyms(id) on delete set null, scopes jsonb not null,
                           status text not null check (status in ('pending','active','ended')),
                           pair_id text, consent_id text, offer_until timestamptz,
                           created_at timestamptz not null, updated_at timestamptz not null, ended_at timestamptz, ended_by text);
create index grants_member_ix  on grants (member_id);
create index grants_grantee_ix on grants (grantee_id, status);
create table consents     (id text primary key, member_id text not null references users(id) on delete cascade, record jsonb not null, created_at timestamptz not null default now());
create table connect_codes(id text primary key, hash text not null unique, kind text not null, owner_id text not null references users(id) on delete cascade,
                           gym_id text references gyms(id) on delete cascade, uses int not null default 0, max_uses int not null,
                           expires_at timestamptz, created_at timestamptz not null default now(), revoked_at timestamptz);

-- integrations, coach, audit -------------------------------------------------
create table integrations       (user_id text primary key references users(id) on delete cascade, sealed jsonb not null);
create table integration_outbox (id text primary key, user_id text references users(id) on delete cascade, job jsonb not null, created_at timestamptz not null default now());
create table coach_config       (id int primary key default 1 check (id = 1), cfg jsonb not null);
create table coach_auth         (user_id text primary key references users(id) on delete cascade, sealed jsonb not null);
create table coach_jobs         (id text primary key, user_id text references users(id) on delete cascade, job jsonb not null, updated_at timestamptz not null default now());
create table audit_events       (seq bigint generated always as identity primary key, at timestamptz not null default now(),
                                 actor_id text, ev text not null, data jsonb not null default '{}', ip text);
create index audit_at_ix on audit_events (at);

-- media (files go to object storage) -------------------------------------------
create table media_objects (user_id text not null references users(id) on delete cascade, hash text not null, ext text not null,
                            bytes bigint not null, unreferenced_since timestamptz, primary key (user_id, hash));
create table library_items     (id text primary key, item jsonb not null);
create table library_blocklist (hash text primary key);

-- billing (read by the API, written by the Stripe webhook) -----------------------
create table entitlements (
  user_id        text primary key references users(id) on delete cascade,
  plan           text not null check (plan in ('free','plus','pro')),
  status         text not null,                -- trialing | active | past_due | canceled | expired
  trial_ends_at  timestamptz,
  period_ends_at timestamptz,
  client_limit   integer,                      -- pro: 20 included + purchased extras; null for others
  stripe_customer_id text, stripe_subscription_id text,
  updated_at     timestamptz not null default now()
);
```

Notes:
- The training document stays one JSONB value on purpose: it is already merged as a whole by the
  client and the server, so splitting it into tables would mean rewriting the sync.
- `extra jsonb` on `users` lets us move every field across on day one and promote columns later.
- Row-level security is not used. The API is the only client; the database user is private to it.

## 5. Sign-up and sign-in in the cloud

Today JFit signs people in by **profile name + passkey** (password optional). The e-mail is optional
and *nothing is ever sent to it* (`password.js`). The cloud needs a verified e-mail, so a new step
is added, **only when `CLOUD_MODE=1`**. Self-hosted behaviour does not change.

Flow:
1. Person enters name, e-mail and password (or starts with the e-mail only).
2. The API creates the account as *unverified* and sends a 6-digit code with Resend.
3. The person enters the code. The e-mail becomes verified (`email_verified_at`).
4. The app offers to register a **passkey** (the part JFit already has). Later sign-ins use the
   passkey; the e-mail code is also the recovery path ("I lost access"), replacing `recover.js`.
5. No sync, no trainer connection and no billing before the e-mail is verified.

Ported from the Veni backend (`ministry-platform/src/server/mobile-auth/`): code TTL 15 min, max 5
attempts, single use (flip `used_at`, only the winner counts), newest code invalidates older ones,
only a hash of the code is stored, constant-time compare, plain e-mail with no links or tracking,
English and Portuguese texts, dev fallback that prints the code to the console without a Resend key.

```sql
create table email_codes (
  id         text primary key,
  user_id    text not null references users(id) on delete cascade,
  code_hash  text not null,
  purpose    text not null default 'verify' check (purpose in ('verify','recover')),
  attempts   int  not null default 0,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index email_codes_user_ix on email_codes (user_id, purpose, created_at desc);
create table rate_limit_hits (key text not null, window_start timestamptz not null, count int not null default 1, primary key (key, window_start));
```

Rate limits for the code endpoints use `rate_limit_hits` (atomic upsert), as in Veni, so they
survive a restart and work with more than one instance.

Passkeys are bound to the domain (`RP_ID`). **Pick the production domain before the first passkey
is registered**; changing it later invalidates every passkey.

## 6. Plans and limits

- **JFit Plus** (members) and **JFit Pro** (trainers). 30-day trial for both, then the free
  view-only state; no data is deleted.
- **Pro includes 20 active clients.** US$39/month, US$390/year. Extra clients US$2/month each, or
  +10 clients for US$15. A client connected to a paying trainer uses JFit free.
- The API enforces the limit with one query over `grants` (active grants where the trainer is the
  grantee, counted per distinct member) against `entitlements.client_limit`.
- Stripe is called by the API itself (section 11). Prices in USD, monthly and yearly. Extra clients
  are not on sale yet.
- Not decided here: card-up-front for the Pro trial, Apple/Google in-app purchase rules, US sales
  tax. Check before store submission.

## 7. Runtime and hosting

- The API is a long-running Node server (websocket admin socket, timers, push). It runs in a
  persistent container (Fly, Railway, Render or a VPS), not on Vercel functions. The Docker image
  already in the repo is the package; Postgres does not go in it.
- Start with **one instance**: WebAuthn `challenges`, `pairings`, `watchCodes`, OAuth codes and
  presence stay in memory. Before running two instances, move `challenges`, `pairings` and the
  OAuth codes into a short-lived table (or Redis) and drop the admin socket for the cloud.
- Neon project `JFit App`, region AWS US East 2 (Ohio), branches `production` and `dev`.
  - API: pooled connection (`-pooler`) in `DATABASE_URL`.
  - Migrations: direct connection in `DATABASE_URL_UNPOOLED`.
  - Production: Launch plan or higher, scale-to-zero off, point-in-time restore on.
  - Test migrations on a Neon branch before production.
- Media: Cloudflare R2 or S3 (decision pending). Postgres holds only `media_objects`.
- Migrations: plain SQL files in `api/storage/migrations/` run by a small runner (no ORM needed in
  the API), applied through the unpooled connection.

## 8. Environment variables (cloud)

| Name | Where | Purpose |
| --- | --- | --- |
| `CLOUD_MODE=1` | API host | with `JFIT_DATABASE_URL`: Postgres adapters and the cloud behaviour |
| `JFIT_DATABASE_URL` | API host, `.env.local.jfit` | pooled connection (secret) |
| `JFIT_DATABASE_URL_UNPOOLED` | migration runs only | direct connection (secret) |
| `APP_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | API host | required in cloud; replace the `secret` and `vapid.json` files (secret) |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | API host | e-mail codes |
| `RP_ID`, `ORIGIN`, `RP_NAME` | API host | passkeys (already used today) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | API host | plans (secrets, section 11) |
| `BILLING_WEBHOOK_SECRET` | API host | optional, signs entitlement updates from elsewhere (secret) |
| `JFIT_BILLING_URL` | API host | where a plan is bought; the web app links to it |

The API host does not read Vercel's variables, and `jackie-platform` does not read the API host's.
Each side only gets what it uses.

## 9. Decisions and open items

Decided (2026-12-13):
1. **Entitlements are written by the API.** The Stripe webhook in `jackie-platform` calls a signed
   endpoint on the JFit API; only the API writes `entitlements`.
2. **Media:** the member's own uploads (progress photos, avatars) go to object storage. The exercise
   clips and stills (`catalogue/media/`) are static files shipped with the app, not stored in the
   database or in the user bucket.
3. **Domain:** `jackiesouto.com`. The app lives at `app.jackiesouto.com` (web and API on one host).
   Passkey `RP_ID=jackiesouto.com`, `ORIGIN=https://app.jackiesouto.com`. Resend sends from a
   verified `jackiesouto.com` address.
4. **Pro trial requires a card up front. Plus trial has no card.**
   The rules as built are under "Plans and trials" in the progress notes.

Open:
- User uploads in the cloud are **off at launch** (`MEDIA_UPLOADS=0`). Cloudflare R2 (proposal) is the
  last step of the build order, when customers ask for progress photos.
- Whether self-hosted users can later import their data into the cloud (state export/import is easy;
  accounts and passkeys re-register).

## 10. Build order (after review)

1. Storage interface + `file` adapter, tests unchanged and green.
2. Postgres adapter and migrations, same tests against a Neon `dev` branch.
3. `CLOUD_MODE`: e-mail code verification (Resend), then passkey, then recovery.
4. `entitlements` + trial logic + client-limit check.
5. (Later) Media to object storage; until then `MEDIA_UPLOADS=0` in the cloud.
6. Billing in `jackie-platform` (Plus/Pro, extras, annual) and the webhook.
7. Staging soak, backup/restore drill, then launch to the first trainers.

### Progress

- Done: migration `001_init.sql` and `storage/migrate.js` (applied on the Neon `dev` branch).
- Done (phase 1, step 1): the member's training document goes through `storage/state-file.js`
  (`read`, `readStrict`, `write`, `remove`, `stat`, `ids`), used by `server.js` and `coach/jobs.js`.
  Same behaviour, same files. `storage/` is copied into the Docker image.
- Done (phase 1, step 2): the watch mailbox goes through `storage/watch-file.js` and the sharing
  log through `storage/share-file.js` (used by `share-log.js`). The three per-member stores share
  `storage/file-doc.js`. Same behaviour, same files.
- Done (phase 1, step 3): `org.json` goes through `storage/org-file.js` (`load`, `save`). The org
  store keeps its in-memory object and its single `mutate()` path; the adapter keeps the `.bak`
  fallback. Same behaviour, same files.
- Done (phase 1, step 4): `db.json` goes through `storage/accounts.js` (the in-memory `db` object,
  `save()`, `onSave()`) over `storage/accounts-file.js` (same recovery: cut-short file, `.bak`,
  refuse to start). The audit log goes through `storage/audit-file.js`, integrations through
  `storage/integrations-file.js`, the coach's three kinds of file through `storage/coach-file.js`;
  `storage/backend.js` picks the adapters for the modules below `server.js`. `secret` and
  `vapid.json` stay as they are (section 8).
- Not moved: the shared library (`shared/`) and uploads, which are files for object storage.
- Next: the Postgres adapter.
- Done (phase 2): Postgres adapters for every store above (`storage/pg/`), migration
  `002_adapters.sql`, the importer `storage/import-files.js`, a conformance suite that runs the same
  tests on files and on Postgres (PGlite; `JFIT_TEST_DATABASE_URL` runs it on a local Postgres), and
  end-to-end server tests in `CLOUD_MODE`.

### How the Postgres adapters work (decided while building)

- **Everything is mirrored in memory**, the per-member documents included, loaded at boot. The
  request-scoped preload of section 3b only re-reads the caller's own state if its `rev` moved.
  Loading per request was not enough: reminders, nudges, the trainer dashboard and the coach read
  other members' documents synchronously, and a miss there would look like an empty profile. Memory
  grows with the stored data; an LRU with a wider preload is the next step if that gets large.
- **Writes** are queued in order. A response is held until its request's writes are committed; if
  one fails the answer is `503 storage-unavailable` (or `409 conflict`, with the stored document for
  `PUT /api/data`) and none of the handler's headers are sent. Bookkeeping writes (activity log,
  last pull, the integrations outbox) hold no answer.
- A failed document write is undone in memory. A failed accounts or org save stays in memory and
  goes with the next save, as a failed file write does today.
- `rev` is a per-row compare-and-set; for `user_state` it follows the document's `_rev`.
- Rows keep the record exactly as the files do (`data` column); the typed columns of 001 are copies.
  002 drops the foreign keys on accounts and org tables (the application owns integrity, and one
  orphan row would fail every later save), and stores documents as `json`, which keeps NUL escapes.
- **One instance only.** A second one would overwrite accounts and org from its own memory.
- With `CLOUD_MODE=1` but no `JFIT_DATABASE_URL` the server warns and runs on files.
- `MEDIA_UPLOADS` and `LIBRARY` are forced off in the cloud: both write files.
- A `pglite:<folder>` URL runs the API on PGlite, for local trials (development dependency).
- Done (phase 3): verified e-mail sign-up and recovery in `CLOUD_MODE` (`api/email/`, migration
  `003_email_signup.sql`, `frontend/src/components/EmailAuth.jsx`).

### E-mail sign-up and recovery (decided while building)

- Order: e-mail, code, then name and passkey. No unverified account is ever created, so section 5's
  "unverified user" and its `email_codes.user_id` are not used; a code is tied to a keyed hash of
  the address. A right code buys a 20 minute in-memory ticket that registration and recovery take.
- Code: 6 digits, **10 minutes** (the doc's earlier 15 is replaced), 5 tries, single use, newest
  only. Limits per address: 1 a minute, 6 an hour to send, 15 an hour to try; per network address:
  20 an hour to send, 40 per 10 minutes to try. Set `TRUST_PROXY=1` behind a proxy.
- `POST /api/email/start` answers the same for every address. Only a right code tells its sender
  whether a profile exists.
- Recovery adds a passkey and ends every session, scoped token, pairing code and device link.
- Off in the cloud so every account has a confirmed address: password sign-in and OIDC.
  `POST /api/account/email` is therefore not served. Imported accounts keep their unconfirmed
  address; a code to it recovers the account and confirms it.
- Mailer: `RESEND_API_KEY` + `RESEND_FROM_EMAIL`, or `JFIT_MAILER=console` / `file:<path>` for local
  trials. Without one `CLOUD_MODE` does not start.
- Done (phase 4): plans, trials, view-only, the client limit and the signed billing endpoint
  (`api/billing/`, migration `004_entitlements.sql`, `frontend/src/components/Plan.jsx`).

### Plans and trials (decided while building)

- **Plus trial:** starts with the account, 30 days, no card. An account without a row (imported
  from a self-hosted server) starts it the first time it is asked about.
- **Pro trial:** only billing records it (`status: trialing`), after it has the card.
- **One trial per plan per confirmed e-mail.** `trial_claims` keeps a keyed hash of the address
  (with `APP_SECRET`, so rotating that secret forgets the claims) and outlives the account. A Plus
  member can still try Pro.
- **Write access:** `active`; `trialing` until `trial_ends_at`; `past_due` and `canceled` until
  `period_ends_at`; admins always; a member with an active connection to a trainer whose Pro (paid
  or in trial) is live. Otherwise the account is view-only.
- **View-only** refuses with `402 view-only` what `api/billing/gate.js` lists; a test holds every
  changing route in `openapi.yaml` to one of its lists. Reading, exporting, signing in, connecting
  to a trainer, leaving and deleting stay open. The app keeps unsent changes on the device and
  sends them once the account can write again. No plan logic deletes data.
- **Pro:** needed to make invite codes, change, assign or comment, and to take on a client. The
  limit is 20 distinct members with an active trainer grant plus `extraClients`; it is checked when
  a connection is accepted. Lowering it ends nothing. Billing turning a Pro on also gives the
  account the free-trainer role (`TRAINERS=1` must be set).
- The store apps (Android, iPhone) show the state but no link to buy: their payment rules.

## 11. Plans with Stripe

With `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (`api/billing/stripe.js`, `stripe-routes.js`;
no SDK). Decided 2026-12-17, replacing the billing in `jackie-platform`.

- `node scripts/stripe-setup.mjs` (Plus US$9 or US$90 a year, Pro US$39 or US$390) makes the products, the prices
  (found by their lookup keys `jfit_<plan>_<month|year>`, so no price id is configured) and the
  customer portal. Test mode unless `--live`.
- Checkout always takes a card. Pro starts with 30 free days, once per address. Plus has its free
  30 days without Stripe; bought during them, the days left are kept.
- The webhook is `POST /api/billing/stripe`, with `customer.subscription.created`, `.updated`,
  `.deleted`, `.paused`, `.resumed` and `checkout.session.completed`. It reads the subscription back
  from Stripe, so order does not matter. A failed renewal stays writable for 7 days.
- Deleting an account deletes its Stripe customer first, which ends the subscription. If Stripe does
  not answer, nothing is deleted.
- Changing plan, card and cancelling happen in the portal.

Locally this prints the webhook secret and forwards the events:

```bash
stripe listen --events checkout.session.completed,customer.subscription.created,customer.subscription.updated,customer.subscription.deleted,customer.subscription.paused,customer.subscription.resumed --forward-to localhost:3000/api/billing/stripe
```

### The signed entitlement endpoint (optional)

Another billing system can write a plan directly. Without `BILLING_WEBHOOK_SECRET` it is off.

`POST https://app.jackiesouto.com/api/billing/entitlements`, only with `CLOUD_MODE` and
`BILLING_WEBHOOK_SECRET` (32 characters or more, the same on both sides).

| Header | Value |
| --- | --- |
| `Content-Type` | `application/json` |
| `X-JFit-Timestamp` | Unix time in seconds, at most 300 s from the API's clock |
| `X-JFit-Signature` | `v1=` + hex HMAC-SHA256(secret, timestamp + `.` + the raw body) |
| `Idempotency-Key` | the body's `eventId` |

Body (up to 16 KB). Each event is the whole state of the account's plan, not a difference.

| Field | | |
| --- | --- | --- |
| `eventId` | required | unique per change, e.g. the Stripe event id |
| `occurredAt` | required | ISO 8601; an event older than the stored one is not applied |
| `userId` or `email` | one required | the JFit account id, or its confirmed address |
| `plan` | required | `free`, `plus`, `pro` |
| `status` | required | `trialing`, `active`, `past_due`, `canceled`, `expired` |
| `trialEndsAt` | for `trialing` | ISO 8601 |
| `periodEndsAt` | | access for `past_due` and `canceled` lasts until then; send it |
| `extraClients` | | Pro clients bought on top of 20; absent means none |
| `stripeCustomerId`, `stripeSubscriptionId` | | stored for reference |

```js
const raw = JSON.stringify(event)
const ts = Math.floor(Date.now() / 1000)
const signature = 'v1=' + crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex')
await fetch(url, { method: 'POST', body: raw, headers: { 'Content-Type': 'application/json',
  'X-JFit-Timestamp': String(ts), 'X-JFit-Signature': signature, 'Idempotency-Key': event.eventId } })
```

```json
{ "eventId": "evt_1Q", "occurredAt": "2027-01-05T10:00:00Z", "email": "trainer@example.com",
  "plan": "pro", "status": "trialing", "trialEndsAt": "2027-02-04T10:00:00Z", "extraClients": 0 }
```

```json
{ "ok": true, "applied": true, "userId": "u_abc",
  "entitlement": { "plan": "pro", "status": "trialing", "trialEndsAt": "2027-02-04T10:00:00.000Z",
                   "periodEndsAt": null, "clientLimit": 20 } }
```

| Status | `code` or `reason` | What to do |
| --- | --- | --- |
| 200 | `applied: true` | done |
| 200 | `applied: false`, `stale` | a newer state is stored: nothing |
| 200 | `applied: false`, `trial-used` | this address already had a trial of the plan: end the trial in Stripe or charge |
| 400 | `bad-request` | fix the event; do not retry |
| 401 | `signature-invalid`, `timestamp-stale` | check the secret and the clock; sign again |
| 404 | `no-user` | no such account (not signed up yet, or deleted) |
| 409 | `idempotency-mismatch` | the `eventId` was used with another body |
| 413 | `too-large` | |
| 503 | `storage-unavailable` | deliver again |

A repeated delivery of the same `eventId` and body returns the first answer. Sign it again with the
current time.

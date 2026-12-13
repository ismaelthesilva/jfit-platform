-- 001_init.sql: schema of the hosted JFit (Postgres). See docs/CLOUD_STORAGE.md.
-- Plain Postgres only (no vendor features). Applied by storage/migrate.js inside one transaction.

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

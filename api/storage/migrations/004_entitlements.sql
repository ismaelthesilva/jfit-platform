-- 004_entitlements.sql: what plans and trials need on top of the entitlements table of 001.

-- As 002 did for the other tables: the application owns referential integrity (one orphan row must
-- not make a later save of the accounts fail). Deleting an account deletes its row in code.
alter table entitlements
  drop constraint entitlements_user_id_fkey,
  add column occurred_at timestamptz;          -- when billing says the last change happened

-- One trial of each plan per confirmed e-mail: a keyed hash of the address, never the address. It
-- outlives the account, so deleting and signing up again does not start a second trial.
create table trial_claims (
  email_hash text not null,
  plan       text not null,
  user_id    text not null,
  ends_at    timestamptz not null,
  claimed_at timestamptz not null default now(),
  primary key (email_hash, plan)
);

-- Every change billing has delivered, so a repeated delivery is answered and not applied again.
create table billing_events (
  event_id    text primary key,
  body_hash   text not null,
  result      json not null,
  received_at timestamptz not null default now()
);

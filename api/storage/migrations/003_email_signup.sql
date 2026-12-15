-- 003_email_signup.sql: a code is sent to an address before any account exists, so email_codes is
-- keyed by a keyed hash of the address (never the address itself), not by a user.
alter table email_codes
  drop constraint email_codes_user_id_fkey,
  alter column user_id drop not null,
  add column email_hash text not null default '';
create index email_codes_email_ix on email_codes (email_hash, purpose, created_at desc);
create index rate_limit_hits_window_ix on rate_limit_hits (window_start);

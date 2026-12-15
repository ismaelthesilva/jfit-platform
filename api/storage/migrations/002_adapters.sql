-- 002_adapters.sql: what the Postgres adapters (storage/pg/) need on top of 001.
-- The API keeps every record exactly as the file adapters do, so each row carries the record itself
-- and the typed columns of 001 are copies for querying.

-- accounts: the record, and the order of the lists
alter table users              add column data json, add column ord bigint generated always as identity;
alter table passkeys           add column data json, add column ord bigint generated always as identity;
alter table push_subscriptions add column data json, add column ord bigint generated always as identity;
alter table invites            add column data json, add column ord bigint generated always as identity;
alter table device_links       add column data json, add column ord bigint generated always as identity;
alter table api_tokens         add column data json, add column ord bigint generated always as identity;
create table accounts_meta (key text primary key, data json not null);  -- every other list of db.json

-- The application owns referential integrity, as it does with files: one orphan row must not make
-- every later save of the accounts fail.
alter table passkeys           drop constraint passkeys_user_id_fkey;
alter table push_subscriptions drop constraint push_subscriptions_user_id_fkey;
alter table device_links       drop constraint device_links_user_id_fkey;
alter table api_tokens         drop constraint api_tokens_user_id_fkey;
alter table api_tokens         drop constraint api_tokens_h_key;

-- Self-hosted profiles may share an unverified e-mail; a verified one is unique.
drop index users_email_uq;
create unique index users_email_uq on users (email) where email is not null and email_verified_at is not null;
create index users_email_ix on users (email) where email is not null;

-- per-member documents: json (not jsonb) keeps the text exactly as written, NUL escapes included
alter table user_state  alter column doc type json using doc::json;
alter table watch_state alter column doc type json using doc::json, add column rev bigint not null default 0;
alter table share_log   alter column doc type json using doc::json, add column rev bigint not null default 0;

-- studios and grants: the lead grant's grantee is a gym, a deleted trainer's grants stay with the
-- member, and two roles may start in the same millisecond
alter table staff         drop constraint staff_pkey, drop constraint staff_gym_id_fkey, drop constraint staff_user_id_fkey,
                          add column data json, add column ord bigint generated always as identity;
alter table trainers      drop constraint trainers_pkey, drop constraint trainers_user_id_fkey,
                          add column data json, add column ord bigint generated always as identity;
alter table memberships   drop constraint memberships_pkey, drop constraint memberships_gym_id_fkey, drop constraint memberships_user_id_fkey,
                          add column data json, add column ord bigint generated always as identity;
alter table gyms          add column data json, add column ord bigint generated always as identity;
alter table grants        drop constraint grants_member_id_fkey, drop constraint grants_grantee_id_fkey, drop constraint grants_gym_id_fkey,
                          add column data json, add column ord bigint generated always as identity;
alter table consents      drop constraint consents_member_id_fkey, alter column record type json using record::json,
                          add column ord bigint generated always as identity;
alter table connect_codes drop constraint connect_codes_owner_id_fkey, drop constraint connect_codes_gym_id_fkey,
                          drop constraint connect_codes_hash_key, add column data json, add column ord bigint generated always as identity;

-- integrations and coach
alter table integrations       drop constraint integrations_user_id_fkey, alter column sealed type json using sealed::json,
                               add column rev bigint not null default 0;
alter table integration_outbox drop constraint integration_outbox_user_id_fkey, alter column job type json using job::json,
                               add column rev bigint not null default 0;
alter table coach_config       alter column cfg type json using cfg::json, add column rev bigint not null default 0;
alter table coach_auth         drop constraint coach_auth_user_id_fkey, alter column sealed type json using sealed::json,
                               add column rev bigint not null default 0;
alter table coach_jobs         drop constraint coach_jobs_user_id_fkey, alter column job type json using job::json,
                               add column rev bigint not null default 0;

-- activity log: the event as written, and its own id
alter table audit_events alter column data type json using data::json, add column eid bigint;
create index audit_eid_ix on audit_events (eid);

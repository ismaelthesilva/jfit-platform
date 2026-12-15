# JFit Cloud: handoff

Design and decisions: [CLOUD_STORAGE.md](CLOUD_STORAGE.md). Nothing was pushed and no pull request
was opened. No Neon database was touched; the tests run on PGlite (the storage adapter tests were
also run once on a local Postgres 17). Self-hosted installs behave as before: every cloud
behaviour needs `CLOUD_MODE=1` and `JFIT_DATABASE_URL`.

## Branches, in merge order

Each one is built on the one before it.

| Branch | What it holds | API tests | Frontend tests |
| --- | --- | --- | --- |
| (`main` before) | | 1101 | 10101 |
| `feat/cloud-storage-org-json` | `org.json` behind a storage adapter | 1106 | 10101 |
| `feat/cloud-storage-accounts` | accounts, audit log, integrations and coach files behind adapters | 1113 | 10101 |
| `feat/cloud-storage-postgres` | Postgres adapters, migration 002, cloud boot, importer | 1148 | 10101 |
| `feat/cloud-storage-email-signup` | verified e-mail sign-up and recovery (API and screens), migration 003 | 1160 | 10108 |
| `feat/cloud-storage-entitlements` | plans, trials, view-only, client limit, billing endpoint, migration 004, this file | 1173 | 10116 |

A few timing or machine dependent tests failed once in a full run and passed alone and on the next
run: the "Dec 1 from 18:00" push test, the 507 low-disk test, the phone token renewal test and the
OIDC "provider proof" test.

## Environment variables

On the API host. "Secret" means: never in the repo, never in logs.

| Name | Secret | Needed | Purpose |
| --- | --- | --- | --- |
| `CLOUD_MODE=1` | | yes | turns the cloud behaviour on |
| `JFIT_DATABASE_URL` | yes | yes | Postgres, pooled connection |
| `JFIT_DATABASE_URL_UNPOOLED` | yes | migrations only | Postgres, direct connection |
| `APP_SECRET` | yes | yes, 32+ characters | signs sessions, seals stored secrets, keys the e-mail hashes. Keep it safe: a new value signs everyone out, loses sealed connections and forgets used trials |
| `VAPID_PUBLIC_KEY` | | yes | push |
| `VAPID_PRIVATE_KEY` | yes | yes | push (`npx web-push generate-vapid-keys`) |
| `RESEND_API_KEY` | yes | yes (or `JFIT_MAILER`) | e-mail codes |
| `RESEND_FROM_EMAIL` | | with Resend | `no-reply@jackiesouto.com` |
| `JFIT_MAILER` | | local only | `console` or `file:<path>` instead of Resend |
| `BILLING_WEBHOOK_SECRET` | yes | for billing, 32+ characters | the same value in `jackie-platform` |
| `JFIT_BILLING_URL` | | | the page where a plan is bought |
| `RP_ID`, `ORIGIN`, `RP_NAME` | | yes | `jackiesouto.com`, `https://app.jackiesouto.com` |
| `TRAINERS=1` | | for Pro | trainer features are off without it |
| `TRUST_PROXY=1` | | behind a proxy | otherwise every visitor shares one rate limit |
| `ADMIN_UIDS` or `FIRST_USER_ADMIN=1` | | yes | your own admin account |
| `DATA_DIR` | | yes | still used for a few local files; keep it on a volume |

`JFIT_TEST_DATABASE_URL` (tests only, localhost only) runs the adapter tests on a real Postgres.

Set for you in cloud mode, whatever the environment says: `MEDIA_UPLOADS=0`, `LIBRARY=off`,
`PASSWORD_LOGIN=0`, no OIDC.

**Check after every deploy:** `/api/config` must answer `"cloud": true`. With `CLOUD_MODE=1` and no
`JFIT_DATABASE_URL` the server only warns and runs as a self-hosted server on files.

## Runbook

### Migrations: the Neon `dev` branch first

Never production first. In `api/`, with the **dev** branch's direct (not `-pooler`) connection
string in your shell:

```bash
read -rs JFIT_DATABASE_URL_UNPOOLED && export JFIT_DATABASE_URL_UNPOOLED   # paste, not echoed
npm ci
npm run migrate        # prints the target host and database: read it before trusting it
npm run migrate        # a second run must apply nothing
unset JFIT_DATABASE_URL_UNPOOLED
```

Always set the `JFIT_` variable: the runner falls back to `DATABASE_URL_UNPOOLED`, which in your
shell may be another project's database. Then start the API against `dev` (pooled string), do the
checklist below, and only then run the same commands with the production string.

### Importing a self-hosted data folder

Stop the cloud API first. `APP_SECRET` must be the content of the source's `secret` file, or the
sealed integration and coach secrets cannot be opened.

```bash
export DATA_DIR=/path/to/the/copy/of/data
read -rs JFIT_DATABASE_URL && export JFIT_DATABASE_URL
node storage/import-files.js --dry-run     # says what it would add, writes nothing
node storage/import-files.js               # only adds missing rows; running it again is safe
```

It never changes the source. Media and the shared library are not imported. Passkeys only work if
the old server used the same `RP_ID`; otherwise people recover by e-mail code (if their profile has
an e-mail) and add a new passkey.

### Running cloud mode locally (PGlite, no database server)

```bash
cd api && npm ci
mkdir -p ../.local-cloud
export JFIT_DATABASE_URL_UNPOOLED=pglite:$PWD/../.local-cloud/pg
npm run migrate
npx web-push generate-vapid-keys           # copy the two keys below
CLOUD_MODE=1 JFIT_DATABASE_URL=$JFIT_DATABASE_URL_UNPOOLED \
  APP_SECRET=$(openssl rand -hex 32) VAPID_PUBLIC_KEY=… VAPID_PRIVATE_KEY=… \
  JFIT_MAILER=console RP_ID=localhost ORIGIN=http://localhost:5173 DATA_DIR=../.local-cloud/data \
  TRAINERS=1 FIRST_USER_ADMIN=1 BILLING_WEBHOOK_SECRET=$(openssl rand -hex 32) npm start
# second terminal
cd frontend && npm ci && npm run dev       # http://localhost:5173
```

The codes are printed in the API's terminal. Do not commit `.local-cloud/`. PGlite allows one
process at a time, so stop the API before migrating or importing. For a local Postgres instead, use
its `postgres://` URL in both variables.

## What is left for you, outside this repo

1. **`jackie-platform`:** Plus and Pro products, monthly and annual prices, extra clients (US$2
   each or +10 for US$15), card-required Pro trial, and the caller of the billing endpoint
   (contract in CLOUD_STORAGE.md section 11). Handle `applied: false, trial-used`.
2. **Account deletion does not cancel a Stripe subscription.** The API does not tell billing. Add a
   way to cancel (a billing portal link, or a job that checks for deleted accounts) before selling.
3. **Host variables** as above, on the API host. In Vercel only what `jackie-platform` needs:
   `BILLING_WEBHOOK_SECRET` and the API's address.
4. **Resend:** verify `jackiesouto.com` (SPF, DKIM) and create the API key.
5. **Hosting:** the API container at `app.jackiesouto.com` as a persistent container, **exactly one
   instance**, with the web container in front so app and API share the origin. No serverless.
6. **Neon:** production on a paid plan, scale-to-zero off, point-in-time restore on.
7. **Before the stores:** Apple and Google purchase rules, sales tax, privacy policy and terms that
   name Neon and Resend. The store apps deliberately show no link to buy.
8. **Later:** Cloudflare R2 for members' own photos and videos.
9. **AGPL:** the hosted version must offer its source to its users.

## Manual test checklist

Local or against the `dev` branch. Not done by me: nothing was clicked through in a real browser or
on a phone, no real e-mail was sent, and the Docker images were not built.

1. `/api/config` says `"cloud": true`.
2. Create a profile: e-mail, code, name, passkey. The first one is your admin.
3. Resend button counts down; a wrong code is refused; a real Resend mail arrives and reads well.
4. Sign out, sign in with name and passkey. Log a workout, reload, it is there.
5. "Lost access?": e-mail, code, new passkey. The other sessions are signed out.
6. Second account: Settings shows the trial date. Send a billing event with `status: expired`:
   the banner says view-only, a new change is refused and stays on the device, export works.
7. Send `status: active`: the change syncs.
8. Trainer: send a `pro` event, make a code, connect from the view-only account, accept. That
   member can write again.
9. A self-hosted `docker compose up` still shows the old sign-up screen and no plan anywhere.

## Decisions I took that you may want to change

- Accounts and organisation data are mirrored in memory and written through before the answer;
  one instance only.
- No unverified accounts: e-mail, code, then name and passkey. Codes live 10 minutes (the older
  draft said 15). A confirmed e-mail cannot be changed yet.
- Password sign-in, OIDC, uploads and the shared library are off in cloud mode.
- One trial **per plan** per e-mail, so a Plus member can still try Pro.
- A trainer whose Pro is in trial covers their members, like a paying one.
- Lowering a trainer's extra clients ends no connection; the limit only applies to new ones.
- Accounts imported without a plan get a Plus trial the first time they are seen.
- Billing turning a Pro on gives the account the free-trainer role; turning it off does not take
  the role away, it only refuses trainer actions.
- Watches and their relay stay usable in view-only; what they recorded reaches the account once it
  can write again.
- Scheduled AI coach reviews skip view-only accounts.

Nothing is blocked. The CHANGELOG is untouched, to be written at release time.

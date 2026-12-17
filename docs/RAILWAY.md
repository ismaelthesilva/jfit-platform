# JFit Cloud on Railway

Two services from this repository, in one Railway project. The database stays on Neon
([CLOUD_STORAGE.md](CLOUD_STORAGE.md)), so Railway runs no Postgres. Everything secret goes into
the service's **Variables**, never into this repository.

```
browser and phone apps ──> web (nginx, public domain) ──> api (private, one instance) ──> Neon
```

## 1. The `api` service

The name matters: the web service reaches it as `api.railway.internal`.

| Setting | Value |
|---|---|
| Source | this repository, branch `main` |
| Root Directory | `/api` |
| Pre-deploy Command | `node storage/migrate.js` |
| Volume | mount path `/data` |
| Public networking | none |
| Replicas | 1, never more (some state lives in memory) |

| Variable | Value |
|---|---|
| `CLOUD_MODE` | `1` |
| `TRAINERS` | `1` |
| `PORT` | `3000` |
| `DATA_DIR` | `/data` |
| `TRUST_PROXY` | `1` |
| `RP_ID` | `jackiesouto.com` |
| `ORIGIN` | `https://app.jackiesouto.com` |
| `JFIT_DATABASE_URL` | Neon, pooled connection (the host has `-pooler`) |
| `JFIT_DATABASE_URL_UNPOOLED` | Neon, direct connection, same branch |
| `APP_SECRET` | new, from `openssl rand -hex 32` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | new, from `npx web-push generate-vapid-keys` |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | from Resend, with a verified domain |
| `STRIPE_SECRET_KEY` | test mode first |
| `STRIPE_WEBHOOK_SECRET` | from the webhook in step 4 |

Keep `APP_SECRET` and the VAPID keys once people have accounts: changing them signs everyone out
and drops their notification subscriptions.

## 2. The `web` service

| Setting | Value |
|---|---|
| Source | this repository, branch `main` |
| Root Directory | `/` |
| Public networking | custom domain `app.jackiesouto.com`, target port `8080` |

| Variable | Value |
|---|---|
| `RAILWAY_DOCKERFILE_PATH` | `web/Dockerfile` |
| `GITCRYPT_KEY_BASE64` | the key that unlocks the exercise media: `base64 -i ~/jfit-git-crypt.key` |
| `NGINX_PORT` | `8080` |
| `BACKEND` | `api.railway.internal` |
| `PORT` | `3000` (the API's port) |
| `RESOLVER` | `auto` |
| `NGINX_ENTRYPOINT_LOCAL_RESOLVERS` | `1` |
| `CF_CONNECTING_IP` | `$http_x_real_ip` |

`CF_CONNECTING_IP` hands the API the visitor's address from Railway's `X-Real-IP`, so sign-in limits
count each visitor and not Railway's proxy. It is named for Cloudflare, but any trusted header works.

`GITCRYPT_KEY_BASE64` lets Railway decrypt the media while it builds, so whoever can see this
project's variables can decrypt it too. The key is not in the final image. Without the variable the
build stops.

## 3. The domain

Railway shows a `CNAME` and a `TXT` record when the custom domain is added. Create both where the DNS
of `jackiesouto.com` is managed. The website on `jackiesouto.com` itself is not affected.

Passkeys are tied to `RP_ID`, so set up the domain before creating real accounts.

## 4. Stripe webhook

In the Stripe dashboard, still in test mode, add the endpoint
`https://app.jackiesouto.com/api/billing/stripe` with these events, and put its signing secret in
`STRIPE_WEBHOOK_SECRET`:

`checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`,
`customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`

## 5. Check

- `https://app.jackiesouto.com/api/health` answers `"ok":true`.
- Sign up with a real address: the code arrives by e-mail.
- An exercise shows its animation.
- A test card (`4242 4242 4242 4242`) buys Pro, and the plan appears in Settings.

## Plans

The Free plan puts services to sleep, so rest and workout reminders are missed. Use it to try the
setup, and move to Hobby before the first customer.

## Going live

Point both database variables at the Neon `production` branch, run `node scripts/stripe-setup.mjs
--live`, and replace both Stripe variables with the live ones.

# LendLoop

A neighborhood tool-lending board built with Next.js (App Router, TypeScript, Tailwind CSS), Clerk, Convex, n8n, and Mailpit.

Signed-out visitors see only tool names and categories. Signed-in neighbors can list tools, request dates, approve or decline requests, mark returns, and receive email updates and overdue reminders.

## Walkthrough

**1. Public view (signed out)** — Shows only tool names and categories for available items, with zero neighbor PII in the payload.

![Public landing page](docs/screenshots/01-public-landing.png)

**2. Browse catalog (signed in)** — Filter by category, search, check availability, see trusted lender badges, and borrow or book future dates.

![Browse tools view](docs/screenshots/02-browse.png)

**3. Automated workflows (n8n)** — All three workflows auto-import via Docker: request notifications (`01`), daily overdue reminders (`02`), and error handling (`03`, intentionally shown as `Inactive` because n8n runs Error Trigger workflows automatically).

![n8n workflows list](docs/screenshots/07-n8n-workflows.png)

**4. Delivered emails (Mailpit)** — Borrow requests, approvals, and overdue reminders sent as plain text through Mailpit.

![Mailpit inbox with 3 delivered emails](docs/screenshots/10-mailpit-inbox.png)

<details>
<summary>More walkthrough screenshots (modals, listings, incoming, mobile, and n8n canvases)</summary>

**Borrow request modal**
![Borrow request modal](docs/screenshots/03-borrow-modal.png)

**My listings (active loan locked from edits/removal)**
![My listings view](docs/screenshots/04-my-listings.png)

**Incoming requests (live delivery status & Mark returned)**
![Incoming requests view](docs/screenshots/05-incoming.png)

**Mobile responsive view (`390×844`)**
![Signed-in mobile view](docs/screenshots/06-mobile.png)

**Workflow 01 — Request Notifications (HMAC → 202 → claim-before-send → status callback)**
![Workflow 01 canvas](docs/screenshots/08-n8n-workflow-01.png)

**Workflow 02 — Daily Overdue Reminders (loop → claim-before-send → Mailpit → status write-back)**
![Workflow 02 canvas](docs/screenshots/09-n8n-workflow-02.png)

</details>

## Architecture

```mermaid
flowchart LR
  U[Browser] -->|Auth & UI| N[Next.js :3000]
  N -->|JWT| C[Clerk]
  N -->|Queries & Mutations| V[Convex :3210]
  V -.->|HTTP Actions :3211| H[Convex HTTP Router]
  V -->|Signed Webhook| W1[n8n 01: Notifications :5678]
  W1 -->|202 + Claim| H
  W1 -->|SMTP| M[Mailpit :1025 / UI :8025]
  W1 -->|Signed Status| H
  W2[n8n 02: Overdue Reminders] -->|Signed GET + Claim| H
  W2 -->|SMTP| M
  W2 -->|Signed Status| H
  W1 -.->|on error| W3[n8n 03: Error Handler]
  W2 -.->|on error| W3
  W3 -->|Sanitized Log| H
  W3 -->|Ops Alert| M
```

- Loan mutations insert an `automationEvents` row and schedule `internal.automation.dispatchEvent` with only `{ eventId }`; emails are fetched right before send.
- Workflow 01 validates HMAC, returns `202`, claims `/api/n8n/notification-claim` before SMTP, and posts `delivered` or `failed` back.
- Workflow 02 loops one overdue loan at a time (`batchSize: 1`), claims `/api/n8n/reminder-claim` before sending, and saves `reminderDate` so re-runs skip duplicates.
- Locally, `n8n` reaches Convex HTTP Actions at `http://host.docker.internal:3211`; `n8n-init` imports the credential and workflows once, activates `01` and `02`, and exits.

## Local setup

Requires Node.js 20+, Docker, and a free [Clerk](https://clerk.com) account.

### 1. Install and configure Clerk

```bash
npm install
cp .env.example .env.local
cp .env.example .env
openssl rand -hex 32   # LENDLOOP_OUTBOUND_HMAC_SECRET
openssl rand -hex 32   # LENDLOOP_INBOUND_HMAC_SECRET
openssl rand -hex 16   # N8N_ENCRYPTION_KEY
```

Add your Clerk keys and `NEXT_PUBLIC_CONVEX_URL` to `.env.local`, and the HMAC secrets plus `N8N_ENCRYPTION_KEY` to `.env`.

In **Clerk Dashboard → Configure → JWT Templates**, create a template named `convex` with:

```json
{
  "email": "{{user.primary_email_address}}",
  "email_verified": "{{user.email_verified}}",
  "name": "{{user.full_name}}",
  "publicMetadata": "{{user.public_metadata}}"
}
```

### 2. Start Convex and set backend env vars

```bash
npx convex dev   # choose local/anonymous dev if prompted
```

In another terminal:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-instance.clerk.accounts.dev
npx convex env set ADMIN_EMAILS you@example.com
npx convex env set LENDLOOP_OUTBOUND_HMAC_SECRET <outbound-secret>
npx convex env set LENDLOOP_INBOUND_HMAC_SECRET <inbound-secret>
npx convex env set N8N_REQUEST_WEBHOOK_URL http://localhost:5678/webhook/lendloop-request-event
```

### 3. Start n8n and Mailpit

```bash
docker compose up -d
```

- **n8n:** http://localhost:5678 (create a local owner account on first visit; workflows `01` and `02` are already active).
- **Mailpit:** http://localhost:8025

### 4. Seed demo data and run the app

```bash
npx convex run seed:seedDemoData
npm run dev
```

Open http://localhost:3000, sign in with Clerk, then attach sample data:

```bash
npx convex run seed:attachDemoDataToUser '{"email":"you@example.com"}'
```

- **Workflow 01:** Borrow any tool → check **My requests** and Mailpit.
- **Workflow 02:** Open **02 - LendLoop Overdue Reminders** in n8n → click **Test workflow** → check Mailpit and **Admin**.
- **Workflow 03:** Break `POST Notification Claim` in Workflow 01 and run an active webhook (Error Trigger skips manual clicks) → check **Admin** and Mailpit (`ops@lendloop.local`), then restore it.

### 5. Checks and tests

```bash
npm run typecheck && npm test && npm run build && npm run lint
```

## Environment variables

| Variable | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk publishable key |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk server secret |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | Convex API URL (`http://127.0.0.1:3210` locally) |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex | Clerk JWT issuer URL |
| `ADMIN_EMAILS` | Convex | Admin email allowlist (verified emails only) |
| `LENDLOOP_OUTBOUND_HMAC_SECRET` | Convex + `.env` | Signs Convex → n8n webhooks (≥32 chars) |
| `LENDLOOP_INBOUND_HMAC_SECRET` | Convex + `.env` | Signs n8n → Convex requests (≥32 chars) |
| `N8N_REQUEST_WEBHOOK_URL` | Convex | Workflow 01 webhook URL |
| `ALLOW_ASOF_OVERRIDE` | Convex | Keep `false`/unset in prod; enables `?asOf=` testing |
| `N8N_ENCRYPTION_KEY` | `.env` | Persists n8n credentials across restarts |
| `CONVEX_SITE_URL` | `.env` | Convex HTTP Actions URL reachable from Docker |

## Security and privacy notes

- **Live JWT RBAC:** Admin access is evaluated per request from verified Clerk claims (`publicMetadata.role === "admin"` or verified email in `ADMIN_EMAILS`).
- **Data minimization:** Public query returns only `{ _id, name, category }`; neighbor views strip emails and auth IDs; `lastError` is admin-only; only verified emails are stored.
- **Internal boundary:** All n8n helpers in `convex/automation.ts` are `internal*`, unreachable from browsers.
- **Signed webhooks:** Separate inbound/outbound HMAC-SHA256 secrets, canonical string `v1.<dir>.<ts>.<METHOD>.<path>.<idempotencyKey>.<body>`, `[-300s, +30s]` skew window, GET nonce replay checks, claim-before-send, JSON-only 32 KB limit, and `no-store` headers.
- **Logs & limits:** n8n drops successful execution payloads and prunes after 72h; plain-text emails strip CRLF; error logs scrub emails, tokens, digests, and URL credentials. Requests are capped (180-day horizon, 3/tool, 15/user), overdue loans block new borrows, admin actions append to `auditLogs`, and Docker binds to `127.0.0.1`. `next.config.ts` sets standard security headers and HSTS.

## What I'd change for production

- **Secret isolation:** Set `N8N_BLOCK_ENV_ACCESS_IN_NODE=true`, enable external task runners, and move HMAC keys into Secrets Manager/KMS credentials (or an edge signer).
- **Rotation & lifecycle:** Add `X-LendLoop-Key-Id` dual-key rotation and Svix-verified Clerk `user.updated`/`user.deleted` webhooks for sync and erasure.
- **Scale & hosting:** Denormalize active/overdue counts with pagination; deploy Next.js on Vercel (tight CSP), Convex Cloud, self-hosted n8n on Postgres behind TLS/WAF, and SES/Postmark (SPF/DKIM/DMARC).
- **Observability & healthcare:** Ship scrubbed logs to Datadog/Sentry. For clinical platforms like Fluence, these same patterns pair with HIPAA/SOC 2 controls (KMS encryption, BAAs, session timeouts, and access reviews).

## Project structure

```text
lendloop/
├── convex/            # schema, auth, clock, users, tools, loans, automation, http, crons, seed + tests
├── docs/screenshots/  # walkthrough images
├── n8n/               # Mailpit SMTP credential + 01/02/03 workflow JSONs
├── src/               # Next.js App Router, components, constants, middleware
├── tests/             # constants + n8n workflow/HMAC tests
└── docker-compose.yml
```

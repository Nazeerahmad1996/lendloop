# LendLoop

A neighborhood tool-lending board built with Next.js (App Router, TypeScript, Tailwind CSS), Clerk, Convex, n8n, and Mailpit.

Signed-out visitors can see only tool names and categories. Signed-in neighbors can list tools, request dates, approve or decline requests, mark returns, and get email updates and overdue reminders.

## Architecture

```mermaid
flowchart LR
  U[Browser] -->|Auth & UI| N[Next.js :3000]
  N -->|JWT| C[Clerk]
  N -->|Queries & Mutations| V[Convex :3210]
  V -.->|HTTP Actions :3211| H[Convex HTTP Router]
  V -->|Signed Webhook| W1[n8n 01: Request Notifications :5678]
  W1 -->|202 + Claim| H
  W1 -->|SMTP| M[Mailpit :1025 / UI :8025]
  W1 -->|Signed Status| H
  W2[n8n 02: Daily Overdue Reminders] -->|Signed GET + Claim| H
  W2 -->|SMTP| M
  W2 -->|Signed Status| H
  W1 -.->|on error| W3[n8n 03: Error Handler]
  W2 -.->|on error| W3
  W3 -->|Sanitized Log| H
  W3 -->|Ops Alert| M
```

### How it works

- Loan mutations insert an `automationEvents` row and schedule `internal.automation.dispatchEvent` with just `{ eventId }`. Recipient emails aren't stored in scheduled job arguments; they're looked up right before dispatch.
- Workflow 01 validates the HMAC signature, returns `202` right away, claims the event via `/api/n8n/notification-claim` before sending email, and posts `delivered` or `failed` back to `/api/n8n/notification-status`.
- Workflow 02 runs daily (or manually), loops one overdue loan at a time (`batchSize: 1`, reading `currentRunIndex`), claims `/api/n8n/reminder-claim` before sending, and writes `reminderDate` back so re-runs skip loans already reminded that day.
- Locally, `n8n` calls Convex HTTP Actions at `http://host.docker.internal:3211` (`extra_hosts: ["host.docker.internal:host-gateway"]` for Linux), while Convex calls `n8n` at `http://localhost:5678`. Moving to hosted Convex and n8n only requires changing env vars.
- `n8n-init` imports the Mailpit SMTP credential and all 3 workflows once (guarded by `/home/node/.n8n/.lendloop-init-v1`), activates workflows 01 and 02, and exits before `n8n` starts.

## Local setup

You'll need Node.js 20+, Docker, and a free [Clerk](https://clerk.com) account.

### 1. Install dependencies and configure Clerk

```bash
npm install
cp .env.example .env.local
cp .env.example .env
```

Generate three secrets:

```bash
openssl rand -hex 32   # LENDLOOP_OUTBOUND_HMAC_SECRET
openssl rand -hex 32   # LENDLOOP_INBOUND_HMAC_SECRET
openssl rand -hex 16   # N8N_ENCRYPTION_KEY
```

Put your Clerk keys and `NEXT_PUBLIC_CONVEX_URL` in `.env.local`, and the HMAC secrets plus `N8N_ENCRYPTION_KEY` in `.env`.

In **Clerk Dashboard → Configure → JWT Templates**, create a template named `convex` with these claims:

```json
{
  "email": "{{user.primary_email_address}}",
  "email_verified": "{{user.email_verified}}",
  "name": "{{user.full_name}}",
  "publicMetadata": "{{user.public_metadata}}"
}
```

Copy the template's Issuer URL for Step 2.

### 2. Start Convex and set backend env vars

```bash
npx convex dev
```

Pick local/anonymous dev if prompted (no Convex Cloud account needed). In a second terminal:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-instance.clerk.accounts.dev
npx convex env set ADMIN_EMAILS you@example.com
npx convex env set LENDLOOP_OUTBOUND_HMAC_SECRET <outbound-secret>
npx convex env set LENDLOOP_INBOUND_HMAC_SECRET <inbound-secret>
npx convex env set N8N_REQUEST_WEBHOOK_URL http://localhost:5678/webhook/lendloop-request-event
```

Admin access is checked on every request against the verified Clerk JWT (`publicMetadata.role === "admin"`, or `email_verified === true` matching `ADMIN_EMAILS`). The seed script doesn't grant admin access.

### 3. Start n8n and Mailpit

```bash
docker compose up -d
```

- **n8n:** http://localhost:5678 — Create a local owner account on first visit. Workflows 01 and 02 are already imported and active. (`03 - LendLoop Error Handler` intentionally shows as `Inactive` because n8n runs Error Trigger workflows automatically whenever another workflow references them.)
- **Mailpit:** http://localhost:8025 — View all sent notifications, overdue reminders, and error alerts.

On Linux, if you want to confirm Docker can reach Convex HTTP Actions:

```bash
docker compose exec n8n wget -qO- http://host.docker.internal:3211/api/health
```

### 4. Seed demo data and start the app

```bash
npx convex run seed:seedDemoData
npm run dev
```

Open http://localhost:3000:

1. While signed out, only tool names and categories load for available tools.
2. Sign in with Clerk, then attach sample listings and requests to your account:
   ```bash
   npx convex run seed:attachDemoDataToUser '{"email":"you@example.com"}'
   ```
3. **Request notifications (Workflow 01):** Borrow any available tool, then check **My requests** and Mailpit (`http://localhost:8025`). You should see the delivery status update and the email arrive.
4. **Overdue reminders (Workflow 02):** Open **02 - LendLoop Overdue Reminders** in n8n and click **Test workflow**. It picks up the seeded overdue `Electric Pressure Washer` loan, claims it, emails Mailpit, and increments the reminder count in **Admin**. Running it again skips the reminder since it already went out today.
5. **Error handler (Workflow 03):**
   - Temporarily break the `POST Notification Claim` URL in Workflow 01 and trigger an active webhook execution (n8n's Error Trigger only fires on active Webhook/Schedule runs, not manual test clicks). Confirm the scrubbed error shows up in **Admin → Recent workflow errors** and in Mailpit (`ops@lendloop.local`), then restore the URL.
   - Stopping Convex and triggering an active run should still deliver the ops alert to Mailpit.

### 5. Checks and tests

```bash
npm run typecheck
npm test
npm run build
npm run lint
```

## Environment variables

| Variable | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk publishable key |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk server secret |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | Convex API URL (`http://127.0.0.1:3210` locally) |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex env | Clerk JWT issuer checked by `convex/auth.config.ts` |
| `ADMIN_EMAILS` | Convex env | Comma-separated admin emails (requires verified email) |
| `LENDLOOP_OUTBOUND_HMAC_SECRET` | Convex + `.env` | Secret for signing Convex → n8n webhooks (min 32 chars) |
| `LENDLOOP_INBOUND_HMAC_SECRET` | Convex + `.env` | Secret for signing n8n → Convex requests (min 32 chars) |
| `N8N_REQUEST_WEBHOOK_URL` | Convex env | Workflow 01 webhook URL |
| `ALLOW_ASOF_OVERRIDE` | Convex env | Keep `false`/unset in prod; enables `?asOf=` date testing |
| `N8N_ENCRYPTION_KEY` | `.env` | Keeps n8n credentials readable across restarts |
| `CONVEX_SITE_URL` | `.env` | Convex HTTP Actions URL reachable from Docker |

## Security and privacy notes

- **Server-side RBAC:** `convex/lib/auth.ts` checks admin status directly from verified Clerk JWT claims (`publicMetadata.role === "admin"` or verified email in `ADMIN_EMAILS`). Revoking access takes effect right away.
- **Minimal data exposed:** `tools.listPublicAvailable` declares a Convex `returns` validator returning only `{ _id, name, category }`. Authenticated views strip user records through `toPublicNeighbor()` (`{ _id, displayName, isTrustedLender }`). Internal `lastError` strings are only returned to admins. Only verified emails are saved, and fallback aliases use `crypto.getRandomValues`.
- **Internal automation boundary:** Everything in `convex/automation.ts` is an `internal*` function, so browser clients can't call it directly.
- **Signed webhooks and replay protection:** Separate secrets sign outbound and inbound traffic using `v1.<direction>.<timestamp>.<METHOD>.<pathWithQuery>.<idempotencyKey>.<rawBody>`. Idempotency keys reject dots (`^[A-Za-z0-9:;_-]{1,200}$`), timestamps allow a `[-300s, +30s]` skew, GET overdue polls track used nonces in `httpNonces`, and both workflows claim before sending. Endpoints enforce JSON content types, a 32 KB body limit, `no-store` caching, and `400` responses for invalid IDs. `?asOf=` returns `403` unless `ALLOW_ASOF_OVERRIDE=true`.
- **Email and logs:** n8n drops successful execution payloads (`EXECUTIONS_DATA_SAVE_ON_SUCCESS=none`) and prunes older runs after 72 hours. Emails are plain text with CRLF-stripped subjects and no n8n footer. `convex/lib/sanitize.ts` and Workflow 03 scrub emails, `sha256=` digests, `Bearer`/`Basic` tokens, URL credentials, and query strings.
- **Limits and audit trail:** Requests are capped at a 180-day booking horizon, 3 pending requests per tool, and 15 total per borrower. Overdue unreturned loans block new requests, admin actions append to `auditLogs`, and Docker binds only to `127.0.0.1`.
- **Headers:** `next.config.ts` sets `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and production HSTS.

## What I'd change for production

- **n8n secret isolation:** Local Compose sets `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` and `N8N_RUNNERS_ENABLED=false` so the exported workflows work without extra setup. In production, turn env access off, run external task runners, and pull secrets from Secrets Manager/KMS via credentials (or sign requests in a small edge proxy).
- **Key rotation:** Add a `X-LendLoop-Key-Id` header so current and previous HMAC secrets can overlap during rotations.
- **Clerk lifecycle webhooks:** Add Svix-verified `user.updated` and `user.deleted` endpoints to keep emails in sync and erase deleted users' data.
- **Counters and pagination:** Track active/overdue counts on tools and paginate queries once the catalog grows past a few hundred items.
- **Hosting and email:** Run Next.js on Vercel with a tight CSP, Convex Cloud, self-hosted n8n behind TLS/WAF on Postgres (not SQLite), and SES or Postmark with SPF/DKIM/DMARC.
- **Monitoring and clinical parallels:** Ship scrubbed logs and alerts to Datadog and Sentry. For a healthcare platform like Fluence, the same basics (minimal DTOs, live JWT checks, append-only audit logs, PII-free job IDs, and scrubbed error alerts) sit right alongside HIPAA/SOC 2 requirements like KMS encryption, BAAs, session timeouts, and regular access reviews.

## Project structure

```text
lendloop/
├── convex/
│   ├── schema.ts
│   ├── auth.config.ts
│   ├── clock.ts
│   ├── users.ts
│   ├── tools.ts
│   ├── loans.ts
│   ├── automation.ts
│   ├── http.ts
│   ├── crons.ts
│   ├── seed.ts
│   └── lib/              # dates, hmac, sanitize, auth + tests
├── n8n/
│   ├── credentials/mailpit-smtp.json
│   └── workflows/        # 01, 02, 03 exported JSONs
├── src/
│   ├── app/              # layout, globals.css, icon.svg, page, error
│   ├── components/
│   ├── lib/constants.ts
│   └── middleware.ts
├── tests/                # constants.test.ts, n8n-workflows.test.ts
└── docker-compose.yml
```

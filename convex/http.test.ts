import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { signHmacPayload } from "./lib/hmac";
import schema from "./schema";
import { modules } from "./test.setup";

const INBOUND_SECRET = "in-secret-9876543210fedcba9876543210";
const NOW_MS = Date.UTC(2026, 5, 15, 12, 0, 0);
const NOW_SEC = String(Math.floor(NOW_MS / 1000));

async function signedFetch(
  t: ReturnType<typeof convexTest>,
  method: "GET" | "POST",
  pathWithQuery: string,
  idempotencyKey: string,
  bodyObj?: Record<string, unknown>,
  contentType = "application/json"
) {
  const rawBody = bodyObj ? JSON.stringify(bodyObj) : "";
  const sig = await signHmacPayload({
    secret: INBOUND_SECRET,
    direction: "inbound_from_n8n",
    timestamp: NOW_SEC,
    method,
    pathWithQuery,
    idempotencyKey,
    rawBody,
  });
  return await t.fetch(pathWithQuery, {
    method,
    headers: {
      "Content-Type": contentType,
      "X-LendLoop-Timestamp": NOW_SEC,
      "X-LendLoop-Signature": sig,
      "X-LendLoop-Idempotency-Key": idempotencyKey,
    },
    body: method === "POST" ? rawBody : undefined,
  });
}

describe("n8n signed HTTP endpoints", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW_MS);
    vi.stubEnv("LENDLOOP_INBOUND_HMAC_SECRET", INBOUND_SECRET);
    vi.stubEnv("ALLOW_ASOF_OVERRIDE", "false");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("ok", { status: 202 })));
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("enforces HMAC, GET nonce replay protection, ?asOf gate, 415/413/400 validation", async () => {
    const t = convexTest(schema, modules);

    expect((await t.fetch("/api/health", { method: "GET" })).status).toBe(200);
    expect((await t.fetch("/api/n8n/overdue-loans", { method: "GET" })).status).toBe(401);

    // First GET succeeds; replaying the same nonce within window returns 401
    const first = await signedFetch(t, "GET", "/api/n8n/overdue-loans", "nonce-get-1");
    expect(first.status).toBe(200);
    const replay = await signedFetch(t, "GET", "/api/n8n/overdue-loans", "nonce-get-1");
    expect(replay.status).toBe(401);

    // ?asOf blocked when ALLOW_ASOF_OVERRIDE is false
    const badAsOf = await signedFetch(
      t,
      "GET",
      "/api/n8n/overdue-loans?asOf=2099-12-31",
      "nonce-get-2"
    );
    expect(badAsOf.status).toBe(403);

    // 415 non-JSON
    const badCt = await signedFetch(
      t,
      "POST",
      "/api/n8n/notification-status",
      "ct-1",
      { idempotencyKey: "ct-1", status: "delivered" },
      "text/plain"
    );
    expect(badCt.status).toBe(415);

    // 413 >32KB payload
    const bigRes = await signedFetch(
      t,
      "POST",
      "/api/n8n/workflow-error",
      "big-1",
      { idempotencyKey: "big-1", workflowName: "x", message: "a".repeat(33_000) }
    );
    expect(bigRes.status).toBe(413);

    // 400 malformed loanId (not 500)
    const badId = await signedFetch(
      t,
      "POST",
      "/api/n8n/reminder-claim",
      "bad-loan-id",
      {
        idempotencyKey: "bad-loan-id",
        loanId: "not-a-valid-convex-id",
        reminderDate: "2026-06-15",
      }
    );
    expect(badId.status).toBe(400);
  });

  it("tests notification-claim + notification-status monotonicity & clearing lastError", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "o1",
      tokenIdentifier: "https://clerk.example|o1",
      email: "owner@example.com",
      emailVerified: true,
      name: "Owner",
    });
    const borrower = t.withIdentity({
      subject: "b1",
      tokenIdentifier: "https://clerk.example|b1",
      email: "borrower@example.com",
      emailVerified: true,
      name: "Borrower",
    });
    await owner.mutation(api.users.syncCurrentUser);
    await borrower.mutation(api.users.syncCurrentUser);
    const toolId = await owner.mutation(api.tools.create, {
      name: "Ladder",
      category: "hand_tools",
      condition: "good",
      description: "6-foot aluminum stepladder.",
    });
    const loanId = await borrower.mutation(api.loans.createRequest, {
      toolId,
      startDate: "2026-06-16",
      endDate: "2026-06-17",
      clientToday: "2026-06-15",
    });
    const key = `request_created:${loanId}`;

    // Claim outbound notification once
    const c1 = await signedFetch(t, "POST", "/api/n8n/notification-claim", key, {
      idempotencyKey: key,
    });
    expect(await c1.json()).toEqual({ claimed: true, alreadyClaimed: false });

    const c2 = await signedFetch(t, "POST", "/api/n8n/notification-claim", key, {
      idempotencyKey: key,
    });
    expect(await c2.json()).toEqual({ claimed: false, alreadyClaimed: true });

    // Record failed (sets lastError) -> delivered clears lastError -> cannot downgrade to failed
    await signedFetch(t, "POST", "/api/n8n/notification-status", key, {
      idempotencyKey: key,
      status: "failed",
      error: "transient smtp error",
    });
    const s1 = await signedFetch(t, "POST", "/api/n8n/notification-status", key, {
      idempotencyKey: key,
      status: "delivered",
      executionId: "ex_1",
    });
    expect(await s1.json()).toEqual({ ok: true, deduplicated: false });
    const afterDelivered = await t.run(async (ctx) =>
      ctx.db
        .query("automationEvents")
        .withIndex("by_direction_idempotency", (q) =>
          q.eq("direction", "outbound_to_n8n").eq("idempotencyKey", key)
        )
        .unique()
    );
    expect(afterDelivered?.status).toBe("delivered");
    expect(afterDelivered?.lastError).toBeUndefined();

    const s2 = await signedFetch(t, "POST", "/api/n8n/notification-status", key, {
      idempotencyKey: key,
      status: "failed",
      error: "late error",
    });
    expect(await s2.json()).toEqual({ ok: true, deduplicated: true });

    // Unknown key
    const missing = await signedFetch(
      t,
      "POST",
      "/api/n8n/notification-status",
      "missing-key",
      { idempotencyKey: "missing-key", status: "delivered" }
    );
    expect(await missing.json()).toEqual({ ok: false, reason: "event_not_found" });
  });

  it("handles reminderDate across ?asOf override, failed re-claim, cross-event mismatch, and workflow-error scrubbing", async () => {
    vi.stubEnv("ALLOW_ASOF_OVERRIDE", "true");
    const t = convexTest(schema, modules);
    await t.mutation(internal.seed.seedDemoData);

    // Fetch with ?asOf=2026-06-20 while system time is 2026-06-15
    const overdueRes = await signedFetch(
      t,
      "GET",
      "/api/n8n/overdue-loans?asOf=2026-06-20",
      "run-asof-1"
    );
    const { loans } = (await overdueRes.json()) as {
      loans: Array<{ loanId: string; idempotencyKey: string; reminderDate: string }>;
    };
    expect(loans.length).toBeGreaterThanOrEqual(1);
    const target = loans[0];

    // After failed delivery, the same day can be re-claimed.
    const claim1 = await signedFetch(
      t,
      "POST",
      "/api/n8n/reminder-claim",
      target.idempotencyKey,
      {
        idempotencyKey: target.idempotencyKey,
        loanId: target.loanId,
        reminderDate: target.reminderDate,
      }
    );
    expect(await claim1.json()).toMatchObject({ claimed: true });

    await signedFetch(t, "POST", "/api/n8n/reminder-status", target.idempotencyKey, {
      idempotencyKey: target.idempotencyKey,
      loanId: target.loanId,
      reminderDate: target.reminderDate,
      status: "failed",
      error: "temp smtp issue",
    });

    const reclaim = await signedFetch(
      t,
      "POST",
      "/api/n8n/reminder-claim",
      target.idempotencyKey,
      {
        idempotencyKey: target.idempotencyKey,
        loanId: target.loanId,
        reminderDate: target.reminderDate,
      }
    );
    expect(await reclaim.json()).toMatchObject({ claimed: true });

    // Mismatched reminderDate rejected with 400
    const badDateRes = await signedFetch(
      t,
      "POST",
      "/api/n8n/reminder-status",
      target.idempotencyKey,
      {
        idempotencyKey: target.idempotencyKey,
        loanId: target.loanId,
        reminderDate: "2026-06-25",
        status: "delivered",
      }
    );
    expect(badDateRes.status).toBe(400);

    await signedFetch(t, "POST", "/api/n8n/reminder-status", target.idempotencyKey, {
      idempotencyKey: target.idempotencyKey,
      loanId: target.loanId,
      reminderDate: target.reminderDate,
      status: "delivered",
    });

    const afterLoan = (await t.run(async (ctx) =>
      ctx.db.get(target.loanId as never)
    )) as { lastReminderDate: string; reminderCount: number };
    expect(afterLoan.lastReminderDate).toBe("2026-06-20");

    // Cross-event mismatch rejected with 400
    await signedFetch(t, "POST", "/api/n8n/workflow-error", "workflow-error:exec_99", {
      idempotencyKey: "workflow-error:exec_99",
      workflowName: "01 Request Notifications",
      lastNodeExecuted: "Send Email",
      executionId: "exec_99",
      message: "Failed secret@example.com Basic dXNlcjpwYXNz https://u:p@host/a?tok=1",
    });
    const mismatch = await signedFetch(
      t,
      "POST",
      "/api/n8n/reminder-status",
      "workflow-error:exec_99",
      {
        idempotencyKey: "workflow-error:exec_99",
        loanId: target.loanId,
        status: "delivered",
      }
    );
    expect(mismatch.status).toBe(400);

    const admin = t.withIdentity({
      subject: "adm",
      tokenIdentifier: "https://clerk.example|adm",
      email: "admin@lendloop.local",
      emailVerified: true,
      name: "Admin",
      publicMetadata: { role: "admin" },
    });
    await admin.mutation(api.users.syncCurrentUser);
    const all = await admin.query(api.loans.listAllLoans);
    const errMsg = all.workflowErrors[0].lastError ?? "";
    expect(errMsg).toContain("[redacted-email]");
    expect(errMsg).toContain("Basic [redacted]");
    expect(errMsg).toContain("://[redacted]@");
    expect(errMsg).toContain("?[redacted]");
  });
});

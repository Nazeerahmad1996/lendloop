import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

describe("loans state machine & transactional outbox", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T12:00:00Z"));
    vi.stubEnv("ADMIN_EMAILS", "admin@lendloop.local");
    vi.stubEnv(
      "LENDLOOP_OUTBOUND_HMAC_SECRET",
      "out-secret-0123456789abcdef0123456789"
    );
    vi.stubEnv(
      "N8N_REQUEST_WEBHOOK_URL",
      "http://localhost:5678/webhook/lendloop-request-event"
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 202 }))
    );
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function setup() {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "owner_1",
      tokenIdentifier: "https://clerk.example|owner_1",
      email: "owner@example.com",
      emailVerified: true,
      name: "Maya Patel",
    });
    const borrowerA = t.withIdentity({
      subject: "borrower_a",
      tokenIdentifier: "https://clerk.example|borrower_a",
      email: "alice@example.com",
      emailVerified: true,
      name: "Alice Chen",
    });
    const borrowerB = t.withIdentity({
      subject: "borrower_b",
      tokenIdentifier: "https://clerk.example|borrower_b",
      email: "bob@example.com",
      emailVerified: true,
      name: "Bob Ross",
    });
    const admin = t.withIdentity({
      subject: "admin_1",
      tokenIdentifier: "https://clerk.example|admin_1",
      email: "admin@lendloop.local",
      emailVerified: true,
      name: "Admin User",
    });

    await owner.mutation(api.users.syncCurrentUser);
    await borrowerA.mutation(api.users.syncCurrentUser);
    await borrowerB.mutation(api.users.syncCurrentUser);
    await admin.mutation(api.users.syncCurrentUser);

    const toolId = await owner.mutation(api.tools.create, {
      name: "Circular Saw",
      category: "power_tools",
      condition: "good",
      description: "7.25-inch corded circular saw with laser guide.",
    });

    return { t, owner, borrowerA, borrowerB, admin, toolId };
  }

  it("blocks self-borrow, past dates, >60d span, >180d horizon, duplicate pending, and per-tool pending cap", async () => {
    const { owner, borrowerA, toolId } = await setup();

    await expect(
      owner.mutation(api.loans.createRequest, {
        toolId,
        startDate: "2026-06-16",
        endDate: "2026-06-18",
        clientToday: "2026-06-15",
      })
    ).rejects.toMatchObject({ data: expect.stringContaining('"code":"FORBIDDEN"') });

    await expect(
      borrowerA.mutation(api.loans.createRequest, {
        toolId,
        startDate: "2026-06-14",
        endDate: "2026-06-16",
        clientToday: "2026-06-15",
      })
    ).rejects.toMatchObject({ data: expect.stringContaining('"code":"VALIDATION_ERROR"') });

    // >180 days advance horizon blocked
    await expect(
      borrowerA.mutation(api.loans.createRequest, {
        toolId,
        startDate: "2027-02-01",
        endDate: "2027-02-02",
        clientToday: "2026-06-15",
      })
    ).rejects.toMatchObject({ data: expect.stringContaining('"code":"VALIDATION_ERROR"') });

    // 61 days blocked
    await expect(
      borrowerA.mutation(api.loans.createRequest, {
        toolId,
        startDate: "2026-06-15",
        endDate: "2026-08-14",
        clientToday: "2026-06-15",
      })
    ).rejects.toMatchObject({ data: expect.stringContaining('"code":"VALIDATION_ERROR"') });

    // 3 non-overlapping requests allowed, 4th blocked
    await borrowerA.mutation(api.loans.createRequest, {
      toolId,
      startDate: "2026-06-16",
      endDate: "2026-06-17",
      clientToday: "2026-06-15",
    });
    await expect(
      borrowerA.mutation(api.loans.createRequest, {
        toolId,
        startDate: "2026-06-17",
        endDate: "2026-06-18",
        clientToday: "2026-06-15",
      })
    ).rejects.toMatchObject({ data: expect.stringContaining('"code":"CONFLICT"') });

    await borrowerA.mutation(api.loans.createRequest, {
      toolId,
      startDate: "2026-06-20",
      endDate: "2026-06-21",
      clientToday: "2026-06-15",
    });
    await borrowerA.mutation(api.loans.createRequest, {
      toolId,
      startDate: "2026-06-25",
      endDate: "2026-06-26",
      clientToday: "2026-06-15",
    });
    await expect(
      borrowerA.mutation(api.loans.createRequest, {
        toolId,
        startDate: "2026-07-01",
        endDate: "2026-07-02",
        clientToday: "2026-06-15",
      })
    ).rejects.toMatchObject({ data: expect.stringContaining('"code":"CONFLICT"') });
  });

  it("handles approve/auto-decline/decline/return, blocks expired approval, and hides lastError from neighbors", async () => {
    const { t, owner, borrowerA, borrowerB, admin, toolId } = await setup();

    const loanA = await borrowerA.mutation(api.loans.createRequest, {
      toolId,
      startDate: "2026-06-16",
      endDate: "2026-06-19",
      clientToday: "2026-06-15",
    });
    const loanB = await borrowerB.mutation(api.loans.createRequest, {
      toolId,
      startDate: "2026-06-18",
      endDate: "2026-06-21",
      clientToday: "2026-06-15",
    });
    const loanC = await borrowerB.mutation(api.loans.createRequest, {
      toolId,
      startDate: "2026-06-25",
      endDate: "2026-06-26",
      clientToday: "2026-06-15",
    });

    const res = await owner.mutation(api.loans.approveRequest, { loanId: loanA });
    expect(res).toEqual({ approved: true, autoDeclinedCount: 1 });

    // Non-overlapping pending C preserved; owner can explicitly decline it
    await owner.mutation(api.loans.declineRequest, { loanId: loanC });
    await expect(
      owner.mutation(api.loans.approveRequest, { loanId: loanC })
    ).rejects.toMatchObject({ data: expect.stringContaining('"code":"CONFLICT"') });

    const reqsB = await borrowerB.query(api.loans.listMyRequests);
    expect(reqsB.find((r) => r._id === loanB)?.status).toBe("declined");
    expect(reqsB.find((r) => r._id === loanC)?.status).toBe("declined");

    // Advance past endDate of loanA (now overdue) -> blocks new request & approving stale pending
    const staleReq = await borrowerB.mutation(api.loans.createRequest, {
      toolId,
      startDate: "2026-06-20",
      endDate: "2026-06-21",
      clientToday: "2026-06-15",
    });
    vi.setSystemTime(new Date("2026-06-22T12:00:00Z"));
    await expect(
      owner.mutation(api.loans.approveRequest, { loanId: staleReq })
    ).rejects.toMatchObject({ data: expect.stringContaining('"code":"CONFLICT"') });

    // Owner marks returned
    await owner.mutation(api.loans.markReturned, { loanId: loanA });
    await expect(
      owner.mutation(api.loans.markReturned, { loanId: loanA })
    ).rejects.toMatchObject({ data: expect.stringContaining('"code":"CONFLICT"') });

    // Force a failure on fetch so lastError is recorded; verify neighbor query hides lastError while admin sees it
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("nope", { status: 401 }))
    );
    await borrowerA.mutation(api.loans.createRequest, {
      toolId,
      startDate: "2026-06-23",
      endDate: "2026-06-24",
      clientToday: "2026-06-22",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const incoming = await owner.query(api.loans.listIncomingRequests);
    expect(incoming[0].recentActivity[0]).not.toHaveProperty("lastError");

    const all = await admin.query(api.loans.listAllLoans);
    expect(all.loans[0].recentActivity[0].lastError).toContain("HTTP 401");
  });

  it("retries outbound 500 up to exhaustion, clears lastError on accepted, skips empty emails, and reconciles stuck claimed", async () => {
    const { t, borrowerA, toolId } = await setup();

    // 4 consecutive 500s -> 1 initial + 3 retries = 4 total attempts
    const fetch500 = vi.fn(async () => new Response("err", { status: 500 }));
    vi.stubGlobal("fetch", fetch500);
    await borrowerA.mutation(api.loans.createRequest, {
      toolId,
      startDate: "2026-06-16",
      endDate: "2026-06-17",
      clientToday: "2026-06-15",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetch500).toHaveBeenCalledTimes(4);

    // 500 -> 202 clears lastError
    const fetchFlaky = vi
      .fn()
      .mockResolvedValueOnce(new Response("err", { status: 500 }))
      .mockResolvedValueOnce(new Response("ok", { status: 202 }));
    vi.stubGlobal("fetch", fetchFlaky);
    const loan2 = await borrowerA.mutation(api.loans.createRequest, {
      toolId,
      startDate: "2026-06-20",
      endDate: "2026-06-21",
      clientToday: "2026-06-15",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchFlaky).toHaveBeenCalledTimes(2);
    const ev2 = await t.run(async (ctx) =>
      ctx.db
        .query("automationEvents")
        .withIndex("by_loan_created", (q) => q.eq("loanId", loan2))
        .first()
    );
    expect(ev2?.status).toBe("accepted");
    expect(ev2?.lastError).toBeUndefined();

    // Stuck `claimed` event is reconciled after 15m
    await t.run(async (ctx) => {
      await ctx.db.insert("automationEvents", {
        loanId: loan2,
        idempotencyKey: "stuck_claim_test",
        eventType: "overdue_reminder",
        direction: "inbound_from_n8n",
        status: "claimed",
        summary: "claimed",
        attempts: 1,
        createdAt: Date.now() - 20 * 60_000,
        updatedAt: Date.now() - 20 * 60_000,
      });
    });
    const rec = await t.mutation(internal.automation.reconcileStuckEvents);
    expect(rec.reconciled).toBe(1);

    // Unverified empty email recipient skips dispatch cleanly as failed
    const unverifiedOwner = t.withIdentity({
      subject: "no_email_owner",
      tokenIdentifier: "https://clerk.example|no_email_owner",
      email: "hidden@example.com",
      emailVerified: false,
      name: "No Email",
    });
    await unverifiedOwner.mutation(api.users.syncCurrentUser);
    const noEmailTool = await unverifiedOwner.mutation(api.tools.create, {
      name: "Hand Plane",
      category: "hand_tools",
      condition: "good",
      description: "Smoothing plane for fine woodworking.",
    });
    const noEmailLoan = await borrowerA.mutation(api.loans.createRequest, {
      toolId: noEmailTool,
      startDate: "2026-06-22",
      endDate: "2026-06-23",
      clientToday: "2026-06-15",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const skippedEv = await t.run(async (ctx) =>
      ctx.db
        .query("automationEvents")
        .withIndex("by_loan_created", (q) => q.eq("loanId", noEmailLoan))
        .first()
    );
    expect(skippedEv?.status).toBe("failed");
    expect(skippedEv?.summary).toContain("email not verified");
  });
});

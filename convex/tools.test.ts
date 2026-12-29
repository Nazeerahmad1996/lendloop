import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

describe("tools catalog & RBAC", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T12:00:00Z"));
    vi.stubEnv("ADMIN_EMAILS", "admin@lendloop.local");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("ok", { status: 202 })));
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function seedActors(t: ReturnType<typeof convexTest>) {
    const owner = t.withIdentity({
      subject: "owner_1",
      tokenIdentifier: "https://clerk.example|owner_1",
      email: "owner@example.com",
      emailVerified: true,
      name: "Maya Patel",
    });
    const borrower = t.withIdentity({
      subject: "borrower_1",
      tokenIdentifier: "https://clerk.example|borrower_1",
      email: "borrower@example.com",
      emailVerified: true,
      name: "Sam Rivera",
    });
    const admin = t.withIdentity({
      subject: "admin_1",
      tokenIdentifier: "https://clerk.example|admin_1",
      email: "admin@lendloop.local",
      emailVerified: true,
      name: "Admin User",
    });

    await owner.mutation(api.users.syncCurrentUser);
    await borrower.mutation(api.users.syncCurrentUser);
    await admin.mutation(api.users.syncCurrentUser);
    return { owner, borrower, admin };
  }

  it("listPublicAvailable strictly projects { _id, name, category } across loan states", async () => {
    const t = convexTest(schema, modules);
    const { owner, borrower } = await seedActors(t);

    const activeLoanTool = await owner.mutation(api.tools.create, {
      name: "Cordless Drill",
      category: "power_tools",
      condition: "like_new",
      description: "18V brushless drill with two batteries.",
    });
    const futureLoanTool = await owner.mutation(api.tools.create, {
      name: "Pruning Shears",
      category: "garden",
      condition: "good",
      description: "Sharp bypass pruners for small branches.",
    });
    const removedTool = await owner.mutation(api.tools.create, {
      name: "Old Saw",
      category: "hand_tools",
      condition: "fair",
      description: "Basic hand saw ready for light cuts.",
    });

    // Active loan starting today -> excluded from public available
    const activeLoanId = await borrower.mutation(api.loans.createRequest, {
      toolId: activeLoanTool,
      startDate: "2026-06-15",
      endDate: "2026-06-17",
      clientToday: "2026-06-15",
    });
    await owner.mutation(api.loans.approveRequest, { loanId: activeLoanId });

    // Future approved loan -> still available today on public page
    const futureLoanId = await borrower.mutation(api.loans.createRequest, {
      toolId: futureLoanTool,
      startDate: "2026-06-22",
      endDate: "2026-06-24",
      clientToday: "2026-06-15",
    });
    await owner.mutation(api.loans.approveRequest, { loanId: futureLoanId });

    await owner.mutation(api.tools.remove, { toolId: removedTool });

    const publicTools = await t.query(api.tools.listPublicAvailable);
    expect(publicTools).toHaveLength(1);
    expect(publicTools[0]._id).toBe(futureLoanTool);
    expect(Object.keys(publicTools[0]).sort()).toEqual([
      "_id",
      "category",
      "name",
    ]);

    // Authenticated catalog filters + availability + zero owner emails
    const filtered = await borrower.query(api.tools.listCatalog, {
      category: "power_tools",
      search: "drill",
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].availability).toBe("on_loan");
    expect(filtered[0].owner).not.toHaveProperty("email");

    // Once returned, Cordless Drill reappears on public page
    await owner.mutation(api.loans.markReturned, { loanId: activeLoanId });
    const afterReturn = await t.query(api.tools.listPublicAvailable);
    expect(afterReturn.map((x) => x._id).sort()).toEqual(
      [activeLoanTool, futureLoanTool].sort()
    );
  });

  it("rejects oversized names (>80 chars) instead of silently truncating", async () => {
    const t = convexTest(schema, modules);
    const { owner } = await seedActors(t);

    await expect(
      owner.mutation(api.tools.create, {
        name: "A".repeat(81),
        category: "other",
        condition: "good",
        description: "Valid tool description here.",
      })
    ).rejects.toMatchObject({ data: expect.stringContaining('"code":"VALIDATION_ERROR"') });

    await expect(
      owner.mutation(api.tools.create, {
        name: "X",
        category: "other",
        condition: "good",
        description: "Valid tool description here.",
      })
    ).rejects.toMatchObject({ data: expect.stringContaining('"code":"VALIDATION_ERROR"') });
  });

  it("enforces owner CRUD, remove auto-decline, listMine, listAllForAdmin, and adminRemove", async () => {
    const t = convexTest(schema, modules);
    const { owner, borrower, admin } = await seedActors(t);

    const toolId = await owner.mutation(api.tools.create, {
      name: "Pressure Washer",
      category: "garden",
      condition: "good",
      description: "Electric 1800 PSI driveway washer.",
    });

    // Owner can edit before a loan is approved.
    await owner.mutation(api.tools.update, {
      toolId,
      name: "Electric Pressure Washer",
      category: "garden",
      condition: "like_new",
      description: "Updated description with foam cannon included.",
    });

    await expect(
      borrower.mutation(api.tools.update, {
        toolId,
        name: "Hijacked",
        category: "other",
        condition: "fair",
        description: "Unauthorized edit attempt.",
      })
    ).rejects.toMatchObject({ data: expect.stringContaining('"code":"FORBIDDEN"') });
    await expect(
      borrower.mutation(api.tools.remove, { toolId })
    ).rejects.toMatchObject({ data: expect.stringContaining('"code":"FORBIDDEN"') });

    // Owner remove auto-declines pending requests
    const pendingId = await borrower.mutation(api.loans.createRequest, {
      toolId,
      startDate: "2026-06-20",
      endDate: "2026-06-21",
      clientToday: "2026-06-15",
    });
    const mine = await owner.query(api.tools.listMine);
    expect(mine[0].pendingRequestCount).toBe(1);

    const ownerRm = await owner.mutation(api.tools.remove, { toolId });
    expect(ownerRm).toEqual({ removed: true, autoDeclinedCount: 1 });
    expect(
      (await borrower.query(api.loans.listMyRequests)).find((r) => r._id === pendingId)?.status
    ).toBe("declined");

    // Admin remove preserves approved loans + logs audit
    const stoveId = await owner.mutation(api.tools.create, {
      name: "Camp Stove",
      category: "camping",
      condition: "good",
      description: "Two-burner propane camp stove.",
    });
    const approvedLoanId = await borrower.mutation(api.loans.createRequest, {
      toolId: stoveId,
      startDate: "2026-06-16",
      endDate: "2026-06-18",
      clientToday: "2026-06-15",
    });
    await owner.mutation(api.loans.approveRequest, { loanId: approvedLoanId });

    expect(await admin.query(api.tools.listAllForAdmin)).toHaveLength(1);
    await expect(
      borrower.mutation(api.tools.adminRemove, { toolId: stoveId })
    ).rejects.toMatchObject({ data: expect.stringContaining('"code":"FORBIDDEN"') });

    const admRes = await admin.mutation(api.tools.adminRemove, {
      toolId: stoveId,
      reason: "Safety recall reported",
    });
    expect(admRes).toEqual({
      removed: true,
      autoDeclinedCount: 0,
      preservedApprovedCount: 1,
    });
    const logs = await admin.query(api.users.listAuditLogs);
    expect(logs[0]).toMatchObject({
      action: "admin_remove_tool",
      targetId: stoveId,
      reason: "Safety recall reported",
    });
  });
});

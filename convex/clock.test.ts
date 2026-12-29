import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

describe("clock & seed", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T12:00:00Z"));
    vi.stubEnv("ADMIN_EMAILS", "eval@example.com");
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("refreshes systemClock idempotently as UTC date advances", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(internal.clock.refreshSystemClock);

    const row1 = await t.run(async (ctx) =>
      ctx.db
        .query("systemClock")
        .withIndex("by_key", (q) => q.eq("key", "utc_date"))
        .unique()
    );
    expect(row1?.currentDate).toBe("2026-06-15");

    vi.setSystemTime(new Date("2026-06-16T00:01:00Z"));
    await t.mutation(internal.clock.refreshSystemClock);
    const allRows = await t.run(async (ctx) =>
      ctx.db.query("systemClock").collect()
    );
    expect(allRows).toHaveLength(1);
    expect(allRows[0].currentDate).toBe("2026-06-16");
  });

  it("seedDemoData and attachDemoDataToUser are idempotent and do not spoof DB admin role", async () => {
    const t = convexTest(schema, modules);
    const first = await t.mutation(internal.seed.seedDemoData);
    expect(first.seeded).toBe(true);
    const second = await t.mutation(internal.seed.seedDemoData);
    expect(second.seeded).toBe(false);

    const evalUser = t.withIdentity({
      subject: "eval_1",
      tokenIdentifier: "https://clerk.example|eval_1",
      email: "eval@example.com",
      emailVerified: true,
      name: "Evaluator",
    });
    await evalUser.mutation(api.users.syncCurrentUser);

    const att1 = await t.mutation(internal.seed.attachDemoDataToUser, {
      email: "eval@example.com",
    });
    expect(att1).toMatchObject({
      attached: true,
      alreadyAttached: false,
      isAllowlistedAdmin: true,
    });

    const att2 = await t.mutation(internal.seed.attachDemoDataToUser, {
      email: "eval@example.com",
    });
    expect(att2).toMatchObject({
      attached: false,
      alreadyAttached: true,
      isAllowlistedAdmin: true,
    });

    const myTools = await evalUser.query(api.tools.listMine);
    expect(myTools).toHaveLength(1);
    expect(myTools[0].name).toBe("Random Orbital Sander");

    const dbUser = await t.run(async (ctx) =>
      ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", "eval@example.com"))
        .unique()
    );
    expect(dbUser?.role).toBe("admin");
    const dbLoans = await t.run(async (ctx) =>
      ctx.db
        .query("loans")
        .withIndex("by_owner_status", (q) => q.eq("ownerId", dbUser!._id))
        .collect()
    );
    expect(dbLoans).toHaveLength(1);
  });
});

import { internalMutation, type QueryCtx } from "./_generated/server";
import { getUtcTodayString } from "./lib/dates";

// Reads the UTC date row so queries re-run after midnight.
export async function getEffectiveToday(ctx: QueryCtx): Promise<string> {
  const row = await ctx.db
    .query("systemClock")
    .withIndex("by_key", (q) => q.eq("key", "utc_date"))
    .unique();
  return row ? row.currentDate : getUtcTodayString();
}

export const refreshSystemClock = internalMutation({
  args: {},
  handler: async (ctx) => {
    const currentDate = getUtcTodayString();
    const now = Date.now();
    const existing = await ctx.db
      .query("systemClock")
      .withIndex("by_key", (q) => q.eq("key", "utc_date"))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, { currentDate, updatedAt: now });
      return existing._id;
    }

    return await ctx.db.insert("systemClock", {
      key: "utc_date",
      currentDate,
      updatedAt: now,
    });
  },
});

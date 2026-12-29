import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { enqueueLoanOutboxEvent } from "./automation";
import { toolCategoryValidator, toolConditionValidator } from "./schema";
import { getEffectiveToday } from "./clock";
import { requireAdmin, requireUser, writeAuditLog } from "./lib/auth";
import {
  stripControlChars,
  stripControlCharsKeepNewlines,
  stripControlCharsNoTruncate,
  toPublicNeighbor,
} from "./lib/sanitize";

export const TOOL_CATEGORIES = [
  "power_tools",
  "garden",
  "kitchen",
  "camping",
  "hand_tools",
  "automotive",
  "other",
] as const;

export const TOOL_CONDITIONS = ["like_new", "good", "fair"] as const;

function validateToolFields(input: { name: string; description: string }): {
  name: string;
  description: string;
} {
  const name = stripControlCharsNoTruncate(input.name);
  const description = stripControlCharsKeepNewlines(input.description);
  if (name.length < 2 || name.length > 80) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: "Tool name must be between 2 and 80 characters.",
    });
  }
  if (description.length < 5 || description.length > 500) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: "Description must be between 5 and 500 characters.",
    });
  }
  return { name, description };
}

// Public query: returns only id, name, and category.
export const listPublicAvailable = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("tools"),
      name: v.string(),
      category: v.string(),
    })
  ),
  handler: async (ctx) => {
    const today = await getEffectiveToday(ctx);
    const activeTools = await ctx.db
      .query("tools")
      .withIndex("by_is_removed", (q) => q.eq("isRemoved", false))
      .order("desc")
      .take(100);

    const blockingLoans = await ctx.db
      .query("loans")
      .withIndex("by_status_start_date", (q) =>
        q.eq("status", "approved").lte("startDate", today)
      )
      .collect();

    const unavailableToolIds = new Set(blockingLoans.map((loan) => loan.toolId));

    return activeTools
      .filter((tool) => !unavailableToolIds.has(tool._id))
      .map((tool) => ({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
      }));
  },
});

export const listCatalog = query({
  args: {
    category: v.optional(toolCategoryValidator),
    search: v.optional(v.string()),
  },
  returns: v.array(
    v.object({
      _id: v.id("tools"),
      name: v.string(),
      category: toolCategoryValidator,
      condition: toolConditionValidator,
      description: v.string(),
      availability: v.union(
        v.literal("available"),
        v.literal("on_loan"),
        v.literal("overdue")
      ),
      bookedRanges: v.array(
        v.object({
          startDate: v.string(),
          endDate: v.string(),
        })
      ),
      owner: v.object({
        _id: v.id("users"),
        displayName: v.string(),
        isTrustedLender: v.boolean(),
      }),
      isOwnTool: v.boolean(),
      createdAt: v.number(),
    })
  ),
  handler: async (ctx, args) => {
    const auth = await requireUser(ctx);
    const today = await getEffectiveToday(ctx);

    const tools = args.category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category_removed", (q) =>
            q.eq("category", args.category!).eq("isRemoved", false)
          )
          .order("desc")
          .take(200)
      : await ctx.db
          .query("tools")
          .withIndex("by_is_removed", (q) => q.eq("isRemoved", false))
          .order("desc")
          .take(200);

    const approvedLoans = await ctx.db
      .query("loans")
      .withIndex("by_status_start_date", (q) => q.eq("status", "approved"))
      .collect();

    const loansByTool = new Map<
      string,
      Array<{ startDate: string; endDate: string }>
    >();
    for (const loan of approvedLoans) {
      const list = loansByTool.get(loan.toolId) ?? [];
      list.push({ startDate: loan.startDate, endDate: loan.endDate });
      loansByTool.set(loan.toolId, list);
    }

    const searchLower = args.search?.trim().toLowerCase() ?? "";
    const ownerCache = new Map<
      string,
      { _id: typeof auth.user._id; displayName: string; isTrustedLender: boolean }
    >();

    const results = [];
    for (const tool of tools) {
      if (
        searchLower &&
        !tool.name.toLowerCase().includes(searchLower) &&
        !tool.description.toLowerCase().includes(searchLower)
      ) {
        continue;
      }

      let owner = ownerCache.get(tool.ownerId);
      if (!owner) {
        const ownerDoc = await ctx.db.get(tool.ownerId);
        owner = ownerDoc
          ? toPublicNeighbor(ownerDoc)
          : {
              _id: tool.ownerId,
              displayName: "Neighbor",
              isTrustedLender: false,
            };
        ownerCache.set(tool.ownerId, owner);
      }

      const toolLoans = (loansByTool.get(tool._id) ?? []).sort((a, b) =>
        a.startDate.localeCompare(b.startDate)
      );
      let availability: "available" | "on_loan" | "overdue" = "available";
      for (const l of toolLoans) {
        if (l.endDate < today) {
          availability = "overdue";
          break;
        }
        if (l.startDate <= today && today <= l.endDate) {
          availability = "on_loan";
        }
      }

      results.push({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        availability,
        bookedRanges: toolLoans,
        owner,
        isOwnTool: tool.ownerId === auth.user._id,
        createdAt: tool.createdAt,
      });
    }

    return results.sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const listMine = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("tools"),
      name: v.string(),
      category: toolCategoryValidator,
      condition: toolConditionValidator,
      description: v.string(),
      hasApprovedLoan: v.boolean(),
      pendingRequestCount: v.number(),
      createdAt: v.number(),
    })
  ),
  handler: async (ctx) => {
    const auth = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner_removed", (q) =>
        q.eq("ownerId", auth.user._id).eq("isRemoved", false)
      )
      .order("desc")
      .take(100);

    const results = [];
    for (const tool of tools) {
      const approved = await ctx.db
        .query("loans")
        .withIndex("by_tool_status", (q) =>
          q.eq("toolId", tool._id).eq("status", "approved")
        )
        .first();
      const pending = await ctx.db
        .query("loans")
        .withIndex("by_tool_status", (q) =>
          q.eq("toolId", tool._id).eq("status", "pending")
        )
        .take(50);

      results.push({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        hasApprovedLoan: Boolean(approved),
        pendingRequestCount: pending.length,
        createdAt: tool.createdAt,
      });
    }

    return results.sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const listAllForAdmin = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("tools"),
      name: v.string(),
      category: toolCategoryValidator,
      condition: toolConditionValidator,
      ownerDisplayName: v.string(),
      ownerIsTrusted: v.boolean(),
      hasApprovedLoan: v.boolean(),
      createdAt: v.number(),
    })
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_is_removed", (q) => q.eq("isRemoved", false))
      .order("desc")
      .take(200);

    const ownerCache = new Map<string, { name: string; trusted: boolean }>();
    const results = [];
    for (const tool of tools) {
      let ownerInfo = ownerCache.get(tool.ownerId);
      if (!ownerInfo) {
        const owner = await ctx.db.get(tool.ownerId);
        ownerInfo = {
          name: owner?.displayName ?? "Neighbor",
          trusted: owner?.isTrustedLender ?? false,
        };
        ownerCache.set(tool.ownerId, ownerInfo);
      }
      const approved = await ctx.db
        .query("loans")
        .withIndex("by_tool_status", (q) =>
          q.eq("toolId", tool._id).eq("status", "approved")
        )
        .first();

      results.push({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        ownerDisplayName: ownerInfo.name,
        ownerIsTrusted: ownerInfo.trusted,
        hasApprovedLoan: Boolean(approved),
        createdAt: tool.createdAt,
      });
    }

    return results.sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: toolCategoryValidator,
    condition: toolConditionValidator,
    description: v.string(),
  },
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const auth = await requireUser(ctx);
    const cleaned = validateToolFields(args);
    const now = Date.now();
    return await ctx.db.insert("tools", {
      ownerId: auth.user._id,
      name: cleaned.name,
      category: args.category,
      condition: args.condition,
      description: cleaned.description,
      isRemoved: false,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: toolCategoryValidator,
    condition: toolConditionValidator,
    description: v.string(),
  },
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const auth = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.isRemoved) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Tool listing not found.",
      });
    }
    if (tool.ownerId !== auth.user._id) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "You can only edit your own listings.",
      });
    }

    const activeLoan = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", args.toolId).eq("status", "approved")
      )
      .first();
    if (activeLoan) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Cannot edit a listing while it has an approved or active loan.",
      });
    }

    const cleaned = validateToolFields(args);
    await ctx.db.patch(args.toolId, {
      name: cleaned.name,
      category: args.category,
      condition: args.condition,
      description: cleaned.description,
      updatedAt: Date.now(),
    });
    return args.toolId;
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  returns: v.object({
    removed: v.boolean(),
    autoDeclinedCount: v.number(),
  }),
  handler: async (ctx, args) => {
    const auth = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.isRemoved) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Tool listing not found.",
      });
    }
    if (tool.ownerId !== auth.user._id) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "You can only remove your own listings.",
      });
    }

    // Prevent deleting a tool with an approved loan.
    const approved = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", args.toolId).eq("status", "approved")
      )
      .first();
    if (approved) {
      throw new ConvexError({
        code: "CONFLICT",
        message:
          "This tool has an approved or active loan. Mark it returned before removing.",
      });
    }

    const now = Date.now();
    await ctx.db.patch(args.toolId, {
      isRemoved: true,
      removedAt: now,
      removedBy: auth.user._id,
      removedByRole: "user",
      updatedAt: now,
    });

    const pendingLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", args.toolId).eq("status", "pending")
      )
      .collect();

    for (const loan of pendingLoans) {
      await ctx.db.patch(loan._id, {
        status: "declined",
        decidedAt: now,
        updatedAt: now,
      });
      await enqueueLoanOutboxEvent(ctx, {
        loanId: loan._id,
        eventType: "request_declined",
        idempotencyKey: `request_declined:${loan._id}`,
        summary: "Declined automatically (listing removed by owner)",
      });
    }

    return { removed: true, autoDeclinedCount: pendingLoans.length };
  },
});

export const adminRemove = mutation({
  args: {
    toolId: v.id("tools"),
    reason: v.optional(v.string()),
  },
  returns: v.object({
    removed: v.boolean(),
    autoDeclinedCount: v.number(),
    preservedApprovedCount: v.number(),
  }),
  handler: async (ctx, args) => {
    const auth = await requireAdmin(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.isRemoved) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Tool listing not found.",
      });
    }

    const now = Date.now();
    const cleanedReason = args.reason
      ? stripControlChars(args.reason, 240) || undefined
      : undefined;

    await ctx.db.patch(args.toolId, {
      isRemoved: true,
      removedAt: now,
      removedBy: auth.user._id,
      removedByRole: "admin",
      removalReason: cleanedReason,
      updatedAt: now,
    });

    const pendingLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", args.toolId).eq("status", "pending")
      )
      .collect();

    const approvedLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", args.toolId).eq("status", "approved")
      )
      .collect();

    for (const loan of pendingLoans) {
      await ctx.db.patch(loan._id, {
        status: "declined",
        decidedAt: now,
        updatedAt: now,
      });
      await enqueueLoanOutboxEvent(ctx, {
        loanId: loan._id,
        eventType: "request_declined",
        idempotencyKey: `request_declined:${loan._id}`,
        summary: "Declined automatically (listing removed by admin)",
      });
    }

    await writeAuditLog(ctx, {
      actorId: auth.user._id,
      action: "admin_remove_tool",
      targetType: "tool",
      targetId: args.toolId,
      reason: cleanedReason,
      metadata: `${tool.name} (declined ${pendingLoans.length}, preserved ${approvedLoans.length})`,
    });

    return {
      removed: true,
      autoDeclinedCount: pendingLoans.length,
      preservedApprovedCount: approvedLoans.length,
    };
  },
});

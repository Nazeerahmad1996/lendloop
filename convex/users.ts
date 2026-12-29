import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import {
  getOptionalUser,
  isLiveAdminIdentity,
  requireAdmin,
  writeAuditLog,
} from "./lib/auth";
import {
  generateRandomNeighborAlias,
  stripControlChars,
} from "./lib/sanitize";

// Returns null before sign-in and before the first user sync completes.
export const getMe = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      _id: v.id("users"),
      displayName: v.string(),
      role: v.union(v.literal("user"), v.literal("admin")),
      isTrustedLender: v.boolean(),
      hasEmail: v.boolean(),
    })
  ),
  handler: async (ctx) => {
    const auth = await getOptionalUser(ctx);
    if (!auth) return null;
    return {
      _id: auth.user._id,
      displayName: auth.user.displayName,
      role: auth.effectiveRole,
      isTrustedLender: auth.user.isTrustedLender,
      hasEmail: auth.user.email.length > 0,
    };
  },
});

// Syncs the signed-in Clerk identity into Convex using verified JWT claims only.
export const syncCurrentUser = mutation({
  args: {},
  returns: v.object({
    _id: v.id("users"),
    displayName: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
    isTrustedLender: v.boolean(),
    hasEmail: v.boolean(),
  }),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError({
        code: "UNAUTHENTICATED",
        message: "Please sign in to sync your account.",
      });
    }

    const clerkId = identity.subject;
    const tokenIdentifier = identity.tokenIdentifier;
    // Store only verified emails for outbound notifications.
    const email =
      identity.emailVerified === true && typeof identity.email === "string"
        ? identity.email.trim().toLowerCase()
        : "";
    const rawName =
      typeof identity.name === "string" && identity.name.trim()
        ? identity.name
        : [identity.givenName, identity.familyName]
            .filter(
              (part): part is string =>
                typeof part === "string" && part.trim().length > 0
            )
            .join(" ");
    const cleanedName = rawName ? stripControlChars(rawName, 60) : "";
    const resolvedRole: "admin" | "user" = isLiveAdminIdentity(identity)
      ? "admin"
      : "user";
    const now = Date.now();

    let existing = await ctx.db
      .query("users")
      .withIndex("by_token_identifier", (q) =>
        q.eq("tokenIdentifier", tokenIdentifier)
      )
      .unique();

    if (!existing) {
      existing = await ctx.db
        .query("users")
        .withIndex("by_clerk_id", (q) => q.eq("clerkId", clerkId))
        .unique();
    }

    if (existing) {
      const nextDisplayName = cleanedName || existing.displayName;
      await ctx.db.patch(existing._id, {
        tokenIdentifier,
        displayName: nextDisplayName,
        email,
        role: resolvedRole,
        updatedAt: now,
      });
      return {
        _id: existing._id,
        displayName: nextDisplayName,
        role: resolvedRole,
        isTrustedLender: existing.isTrustedLender,
        hasEmail: email.length > 0,
      };
    }

    const displayName = cleanedName || generateRandomNeighborAlias();
    const userId = await ctx.db.insert("users", {
      clerkId,
      tokenIdentifier,
      displayName,
      email,
      role: resolvedRole,
      isTrustedLender: false,
      createdAt: now,
      updatedAt: now,
    });

    return {
      _id: userId,
      displayName,
      role: resolvedRole,
      isTrustedLender: false,
      hasEmail: email.length > 0,
    };
  },
});

export const listLenders = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("users"),
      displayName: v.string(),
      role: v.union(v.literal("user"), v.literal("admin")),
      isTrustedLender: v.boolean(),
      toolCount: v.number(),
    })
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").order("desc").take(200);
    const activeTools = await ctx.db
      .query("tools")
      .withIndex("by_is_removed", (q) => q.eq("isRemoved", false))
      .order("desc")
      .take(500);

    const toolCounts = new Map<string, number>();
    for (const tool of activeTools) {
      toolCounts.set(tool.ownerId, (toolCounts.get(tool.ownerId) ?? 0) + 1);
    }

    return users.map((u) => ({
      _id: u._id,
      displayName: u.displayName,
      role: u.role,
      isTrustedLender: u.isTrustedLender,
      toolCount: toolCounts.get(u._id) ?? 0,
    }));
  },
});

export const setTrustedLender = mutation({
  args: {
    userId: v.id("users"),
    isTrustedLender: v.boolean(),
    reason: v.optional(v.string()),
  },
  returns: v.object({
    _id: v.id("users"),
    isTrustedLender: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const auth = await requireAdmin(ctx);
    const target = await ctx.db.get(args.userId);
    if (!target) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Neighbor account not found.",
      });
    }

    await ctx.db.patch(args.userId, {
      isTrustedLender: args.isTrustedLender,
      updatedAt: Date.now(),
    });

    await writeAuditLog(ctx, {
      actorId: auth.user._id,
      action: "set_trusted_lender",
      targetType: "user",
      targetId: args.userId,
      reason: args.reason,
      metadata: `${target.displayName} -> ${args.isTrustedLender ? "trusted" : "standard"}`,
    });

    return {
      _id: args.userId,
      isTrustedLender: args.isTrustedLender,
    };
  },
});

export const listAuditLogs = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("auditLogs"),
      actorDisplayName: v.string(),
      action: v.union(
        v.literal("admin_remove_tool"),
        v.literal("set_trusted_lender")
      ),
      targetType: v.union(v.literal("tool"), v.literal("user")),
      targetId: v.string(),
      reason: v.optional(v.string()),
      metadata: v.optional(v.string()),
      createdAt: v.number(),
    })
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const logs = await ctx.db
      .query("auditLogs")
      .withIndex("by_created_at")
      .order("desc")
      .take(100);

    const actorCache = new Map<string, string>();
    const results = [];
    for (const log of logs) {
      let actorName = actorCache.get(log.actorId);
      if (!actorName) {
        const actor = await ctx.db.get(log.actorId);
        actorName = actor?.displayName ?? "Former Admin";
        actorCache.set(log.actorId, actorName);
      }
      results.push({
        _id: log._id,
        actorDisplayName: actorName,
        action: log.action,
        targetType: log.targetType,
        targetId: log.targetId,
        reason: log.reason,
        metadata: log.metadata,
        createdAt: log.createdAt,
      });
    }
    return results;
  },
});

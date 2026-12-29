import type { UserIdentity } from "convex/server";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { stripControlChars } from "./sanitize";

export type EffectiveRole = "user" | "admin";

export interface AuthenticatedContext {
  user: Doc<"users">;
  identity: UserIdentity;
  effectiveRole: EffectiveRole;
}

export function parseAdminEmails(envValue: string | undefined): Set<string> {
  if (!envValue) return new Set();
  return new Set(
    envValue
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean)
  );
}

// Checks admin access directly from verified Clerk JWT claims.
export function isLiveAdminIdentity(identity: UserIdentity): boolean {
  const claims = identity as Record<string, unknown>;
  const publicMetadata = claims.publicMetadata;
  if (
    publicMetadata &&
    typeof publicMetadata === "object" &&
    (publicMetadata as Record<string, unknown>).role === "admin"
  ) {
    return true;
  }
  const emailVerified = identity.emailVerified === true;
  const email =
    typeof identity.email === "string"
      ? identity.email.trim().toLowerCase()
      : "";
  if (emailVerified && email) {
    const allowlist = parseAdminEmails(process.env.ADMIN_EMAILS);
    if (allowlist.has(email)) {
      return true;
    }
  }
  return false;
}

export async function getOptionalUser(
  ctx: QueryCtx | MutationCtx
): Promise<AuthenticatedContext | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;

  let user = await ctx.db
    .query("users")
    .withIndex("by_token_identifier", (q) =>
      q.eq("tokenIdentifier", identity.tokenIdentifier)
    )
    .unique();

  if (!user) {
    user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
  }

  if (!user) return null;

  return {
    user,
    identity,
    effectiveRole: isLiveAdminIdentity(identity) ? "admin" : "user",
  };
}

export async function requireUser(
  ctx: QueryCtx | MutationCtx
): Promise<AuthenticatedContext> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new ConvexError({
      code: "UNAUTHENTICATED",
      message: "Please sign in to continue.",
    });
  }

  let user = await ctx.db
    .query("users")
    .withIndex("by_token_identifier", (q) =>
      q.eq("tokenIdentifier", identity.tokenIdentifier)
    )
    .unique();

  if (!user) {
    user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
  }

  if (!user) {
    throw new ConvexError({
      code: "USER_NOT_SYNCED",
      message: "Account profile is still syncing. Please try again.",
    });
  }

  return {
    user,
    identity,
    effectiveRole: isLiveAdminIdentity(identity) ? "admin" : "user",
  };
}

export async function requireAdmin(
  ctx: QueryCtx | MutationCtx
): Promise<AuthenticatedContext> {
  const auth = await requireUser(ctx);
  if (auth.effectiveRole !== "admin") {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Administrator access required.",
    });
  }
  return auth;
}

export async function writeAuditLog(
  ctx: MutationCtx,
  entry: {
    actorId: Id<"users">;
    action: "admin_remove_tool" | "set_trusted_lender";
    targetType: "tool" | "user";
    targetId: string;
    reason?: string;
    metadata?: string;
  }
): Promise<void> {
  const reason = entry.reason
    ? stripControlChars(entry.reason, 240) || undefined
    : undefined;
  const metadata = entry.metadata
    ? stripControlChars(entry.metadata, 240) || undefined
    : undefined;
  await ctx.db.insert("auditLogs", {
    actorId: entry.actorId,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    reason,
    metadata,
    createdAt: Date.now(),
  });
}

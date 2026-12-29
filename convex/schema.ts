import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const toolCategoryValidator = v.union(
  v.literal("power_tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("hand_tools"),
  v.literal("automotive"),
  v.literal("other")
);

export const toolConditionValidator = v.union(
  v.literal("like_new"),
  v.literal("good"),
  v.literal("fair")
);

export const loanStatusValidator = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("returned")
);

export const automationEventTypeValidator = v.union(
  v.literal("request_created"),
  v.literal("request_approved"),
  v.literal("request_declined"),
  v.literal("loan_returned"),
  v.literal("overdue_reminder"),
  v.literal("workflow_error")
);

export const automationDirectionValidator = v.union(
  v.literal("outbound_to_n8n"),
  v.literal("inbound_from_n8n")
);

export const automationStatusValidator = v.union(
  v.literal("queued"),
  v.literal("accepted"),
  v.literal("claimed"),
  v.literal("delivered"),
  v.literal("failed")
);

export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    tokenIdentifier: v.string(),
    displayName: v.string(),
    // Server-side only; never returned to public or neighbor queries.
    email: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
    isTrustedLender: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_token_identifier", ["tokenIdentifier"])
    .index("by_clerk_id", ["clerkId"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: toolCategoryValidator,
    condition: toolConditionValidator,
    description: v.string(),
    isRemoved: v.boolean(),
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
    removedByRole: v.optional(v.union(v.literal("user"), v.literal("admin"))),
    removalReason: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_is_removed", ["isRemoved"])
    .index("by_owner_removed", ["ownerId", "isRemoved"])
    .index("by_category_removed", ["category", "isRemoved"]),

  loans: defineTable({
    toolId: v.id("tools"),
    toolNameSnapshot: v.string(),
    toolCategorySnapshot: v.string(),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(), // YYYY-MM-DD
    endDate: v.string(), // YYYY-MM-DD
    note: v.optional(v.string()),
    status: loanStatusValidator,
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
    lastReminderSentAt: v.optional(v.number()),
    lastReminderDate: v.optional(v.string()), // YYYY-MM-DD UTC
    reminderCount: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status_start_date", ["status", "startDate"])
    .index("by_status_end_date", ["status", "endDate"])
    .index("by_tool_status", ["toolId", "status"])
    .index("by_borrower_status", ["borrowerId", "status"])
    .index("by_borrower_created", ["borrowerId", "createdAt"])
    .index("by_owner_status", ["ownerId", "status"])
    .index("by_owner_created", ["ownerId", "createdAt"]),

  automationEvents: defineTable({
    loanId: v.optional(v.id("loans")),
    idempotencyKey: v.string(),
    eventType: automationEventTypeValidator,
    direction: automationDirectionValidator,
    status: automationStatusValidator,
    channel: v.optional(v.string()),
    reminderDate: v.optional(v.string()), // YYYY-MM-DD for overdue reminders
    summary: v.string(),
    attempts: v.number(),
    lastError: v.optional(v.string()), // admin-only
    externalExecutionId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    deliveredAt: v.optional(v.number()),
  })
    .index("by_direction_idempotency", ["direction", "idempotencyKey"])
    .index("by_loan_created", ["loanId", "createdAt"])
    .index("by_status_updated", ["status", "updatedAt"])
    .index("by_event_type_created", ["eventType", "createdAt"]),

  httpNonces: defineTable({
    key: v.string(),
    createdAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_created_at", ["createdAt"]),

  auditLogs: defineTable({
    actorId: v.id("users"),
    action: v.union(
      v.literal("admin_remove_tool"),
      v.literal("set_trusted_lender")
    ),
    targetType: v.union(v.literal("tool"), v.literal("user")),
    targetId: v.string(),
    reason: v.optional(v.string()),
    metadata: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_created_at", ["createdAt"]),

  systemClock: defineTable({
    key: v.literal("utc_date"),
    currentDate: v.string(), // YYYY-MM-DD
    updatedAt: v.number(),
  }).index("by_key", ["key"]),
});

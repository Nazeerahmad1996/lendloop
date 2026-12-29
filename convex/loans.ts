import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import {
  automationEventTypeValidator,
  automationStatusValidator,
  loanStatusValidator,
} from "./schema";
import { enqueueLoanOutboxEvent } from "./automation";
import { getEffectiveToday } from "./clock";
import { requireAdmin, requireUser } from "./lib/auth";
import {
  approvedLoanBlocksRange,
  datesOverlap,
  daysBetween,
  daySpanInclusive,
  getUtcTodayString,
  isValidIsoDate,
  isWithinOneDayOfUtc,
} from "./lib/dates";
import { stripControlChars, toPublicNeighbor } from "./lib/sanitize";

const MAX_LOAN_DAYS = 60;
const MAX_ADVANCE_DAYS = 180;
const MAX_PENDING_PER_TOOL = 3;
const MAX_PENDING_TOTAL_PER_USER = 15;

// Omits internal lastError from neighbor-facing activity lists.
const neighborActivityEventValidator = v.object({
  _id: v.id("automationEvents"),
  eventType: automationEventTypeValidator,
  status: automationStatusValidator,
  summary: v.string(),
  createdAt: v.number(),
  deliveredAt: v.optional(v.number()),
});

const adminActivityEventValidator = v.object({
  _id: v.id("automationEvents"),
  eventType: automationEventTypeValidator,
  status: automationStatusValidator,
  summary: v.string(),
  lastError: v.optional(v.string()),
  createdAt: v.number(),
  deliveredAt: v.optional(v.number()),
});

async function getNeighborActivity(ctx: QueryCtx, loanId: Id<"loans">) {
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan_created", (q) => q.eq("loanId", loanId))
    .order("desc")
    .take(5);
  return events.map((e) => ({
    _id: e._id,
    eventType: e.eventType,
    status: e.status,
    summary: e.summary,
    createdAt: e.createdAt,
    deliveredAt: e.deliveredAt,
  }));
}

async function getAdminActivity(ctx: QueryCtx, loanId: Id<"loans">) {
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan_created", (q) => q.eq("loanId", loanId))
    .order("desc")
    .take(5);
  return events.map((e) => ({
    _id: e._id,
    eventType: e.eventType,
    status: e.status,
    summary: e.summary,
    lastError: e.lastError,
    createdAt: e.createdAt,
    deliveredAt: e.deliveredAt,
  }));
}

export const createRequest = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    clientToday: v.string(),
    note: v.optional(v.string()),
  },
  returns: v.id("loans"),
  handler: async (ctx, args) => {
    const auth = await requireUser(ctx);
    const utcToday = getUtcTodayString();

    if (
      !isValidIsoDate(args.startDate) ||
      !isValidIsoDate(args.endDate) ||
      !isValidIsoDate(args.clientToday)
    ) {
      throw new ConvexError({
        code: "VALIDATION_ERROR",
        message: "Please provide valid calendar dates (YYYY-MM-DD).",
      });
    }
    if (!isWithinOneDayOfUtc(args.clientToday, utcToday)) {
      throw new ConvexError({
        code: "VALIDATION_ERROR",
        message: "Device date is out of sync. Please refresh and try again.",
      });
    }
    if (args.startDate < args.clientToday) {
      throw new ConvexError({
        code: "VALIDATION_ERROR",
        message: "Start date cannot be in the past.",
      });
    }
    if (args.endDate < args.startDate) {
      throw new ConvexError({
        code: "VALIDATION_ERROR",
        message: "End date must be on or after the start date.",
      });
    }
    if (daysBetween(utcToday, args.startDate) > MAX_ADVANCE_DAYS) {
      throw new ConvexError({
        code: "VALIDATION_ERROR",
        message: `Borrow requests cannot be made more than ${MAX_ADVANCE_DAYS} days in advance.`,
      });
    }
    if (daySpanInclusive(args.startDate, args.endDate) > MAX_LOAN_DAYS) {
      throw new ConvexError({
        code: "VALIDATION_ERROR",
        message: `Borrow requests cannot exceed ${MAX_LOAN_DAYS} days.`,
      });
    }

    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.isRemoved) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "This tool is no longer available.",
      });
    }
    if (tool.ownerId === auth.user._id) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "You cannot request to borrow your own tool.",
      });
    }

    // Cap total open pending requests per borrower.
    const userPending = await ctx.db
      .query("loans")
      .withIndex("by_borrower_status", (q) =>
        q.eq("borrowerId", auth.user._id).eq("status", "pending")
      )
      .collect();
    if (userPending.length >= MAX_PENDING_TOTAL_PER_USER) {
      throw new ConvexError({
        code: "CONFLICT",
        message: `You already have ${MAX_PENDING_TOTAL_PER_USER} pending requests. Wait for a response before creating more.`,
      });
    }

    const approvedLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", args.toolId).eq("status", "approved")
      )
      .collect();

    for (const loan of approvedLoans) {
      if (
        approvedLoanBlocksRange(loan, args.startDate, args.endDate, utcToday)
      ) {
        if (loan.endDate < utcToday) {
          throw new ConvexError({
            code: "CONFLICT",
            message:
              "This tool has an overdue unreturned loan and cannot be requested yet.",
          });
        }
        throw new ConvexError({
          code: "CONFLICT",
          message: `These dates overlap an approved loan (${loan.startDate} to ${loan.endDate}).`,
        });
      }
    }

    // Reject duplicate overlapping pending requests and cap open requests per tool.
    const pendingLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", args.toolId).eq("status", "pending")
      )
      .collect();

    let ownPendingForTool = 0;
    for (const pending of pendingLoans) {
      if (pending.borrowerId !== auth.user._id) continue;
      ownPendingForTool++;
      if (
        datesOverlap(
          pending.startDate,
          pending.endDate,
          args.startDate,
          args.endDate
        )
      ) {
        throw new ConvexError({
          code: "CONFLICT",
          message:
            "You already have a pending request overlapping those dates.",
        });
      }
    }
    if (ownPendingForTool >= MAX_PENDING_PER_TOOL) {
      throw new ConvexError({
        code: "CONFLICT",
        message: `You can have at most ${MAX_PENDING_PER_TOOL} pending requests for the same tool.`,
      });
    }

    const note = args.note ? stripControlChars(args.note, 300) : undefined;
    const now = Date.now();
    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      toolNameSnapshot: tool.name,
      toolCategorySnapshot: tool.category,
      ownerId: tool.ownerId,
      borrowerId: auth.user._id,
      startDate: args.startDate,
      endDate: args.endDate,
      note: note || undefined,
      status: "pending",
      reminderCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    await enqueueLoanOutboxEvent(ctx, {
      loanId,
      eventType: "request_created",
      idempotencyKey: `request_created:${loanId}`,
      summary: "Sending request notification to lender",
    });

    return loanId;
  },
});

export const approveRequest = mutation({
  args: { loanId: v.id("loans") },
  returns: v.object({
    approved: v.boolean(),
    autoDeclinedCount: v.number(),
  }),
  handler: async (ctx, args) => {
    const auth = await requireUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Request not found." });
    }
    if (loan.ownerId !== auth.user._id) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Only the tool owner can approve requests.",
      });
    }
    if (loan.status !== "pending") {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Only pending requests can be approved.",
      });
    }

    const tool = await ctx.db.get(loan.toolId);
    if (!tool || tool.isRemoved) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "This listing has been removed.",
      });
    }

    const utcToday = getUtcTodayString();
    if (loan.endDate < utcToday) {
      throw new ConvexError({
        code: "CONFLICT",
        message:
          "This request's dates have already passed and can no longer be approved.",
      });
    }

    const approvedLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", loan.toolId).eq("status", "approved")
      )
      .collect();

    for (const existing of approvedLoans) {
      if (
        approvedLoanBlocksRange(
          existing,
          loan.startDate,
          loan.endDate,
          utcToday
        )
      ) {
        if (existing.endDate < utcToday) {
          throw new ConvexError({
            code: "CONFLICT",
            message:
              "Mark the overdue loan returned before approving a new request.",
          });
        }
        throw new ConvexError({
          code: "CONFLICT",
          message: `Overlaps an already-approved loan (${existing.startDate} to ${existing.endDate}).`,
        });
      }
    }

    const now = Date.now();
    await ctx.db.patch(loan._id, {
      status: "approved",
      decidedAt: now,
      updatedAt: now,
    });

    await enqueueLoanOutboxEvent(ctx, {
      loanId: loan._id,
      eventType: "request_approved",
      idempotencyKey: `request_approved:${loan._id}`,
      summary: "Sending approval email to borrower",
    });

    // Auto-decline overlapping pending requests for the same tool.
    const pendingOthers = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", loan.toolId).eq("status", "pending")
      )
      .collect();

    let autoDeclinedCount = 0;
    for (const other of pendingOthers) {
      if (other._id === loan._id) continue;
      if (
        datesOverlap(
          other.startDate,
          other.endDate,
          loan.startDate,
          loan.endDate
        )
      ) {
        await ctx.db.patch(other._id, {
          status: "declined",
          decidedAt: now,
          updatedAt: now,
        });
        await enqueueLoanOutboxEvent(ctx, {
          loanId: other._id,
          eventType: "request_declined",
          idempotencyKey: `request_declined:${other._id}`,
          summary: "Auto-declined (dates booked by another neighbor)",
        });
        autoDeclinedCount++;
      }
    }

    return { approved: true, autoDeclinedCount };
  },
});

export const declineRequest = mutation({
  args: { loanId: v.id("loans") },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const auth = await requireUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Request not found." });
    }
    if (loan.ownerId !== auth.user._id) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Only the tool owner can decline requests.",
      });
    }
    if (loan.status !== "pending") {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Only pending requests can be declined.",
      });
    }

    const now = Date.now();
    await ctx.db.patch(loan._id, {
      status: "declined",
      decidedAt: now,
      updatedAt: now,
    });

    await enqueueLoanOutboxEvent(ctx, {
      loanId: loan._id,
      eventType: "request_declined",
      idempotencyKey: `request_declined:${loan._id}`,
      summary: "Sending decline email to borrower",
    });

    return true;
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const auth = await requireUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Loan not found." });
    }
    if (loan.ownerId !== auth.user._id) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Only the tool owner can mark a loan returned.",
      });
    }
    if (loan.status !== "approved") {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Only approved loans can be marked returned.",
      });
    }

    const now = Date.now();
    await ctx.db.patch(loan._id, {
      status: "returned",
      returnedAt: now,
      updatedAt: now,
    });

    await enqueueLoanOutboxEvent(ctx, {
      loanId: loan._id,
      eventType: "loan_returned",
      idempotencyKey: `loan_returned:${loan._id}`,
      summary: "Sending return confirmation to borrower",
    });

    return true;
  },
});

const neighborLoanItemValidator = v.object({
  _id: v.id("loans"),
  toolId: v.id("tools"),
  toolName: v.string(),
  toolCategory: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  note: v.optional(v.string()),
  status: loanStatusValidator,
  isOverdue: v.boolean(),
  reminderCount: v.number(),
  lastReminderSentAt: v.optional(v.number()),
  returnedAt: v.optional(v.number()),
  createdAt: v.number(),
  counterparty: v.object({
    _id: v.id("users"),
    displayName: v.string(),
    isTrustedLender: v.boolean(),
  }),
  recentActivity: v.array(neighborActivityEventValidator),
});

export const listMyRequests = query({
  args: {},
  returns: v.array(neighborLoanItemValidator),
  handler: async (ctx) => {
    const auth = await requireUser(ctx);
    const today = await getEffectiveToday(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower_created", (q) => q.eq("borrowerId", auth.user._id))
      .order("desc")
      .take(100);

    const results = [];
    for (const loan of loans) {
      const owner = await ctx.db.get(loan.ownerId);
      const recentActivity = await getNeighborActivity(ctx, loan._id);
      results.push({
        _id: loan._id,
        toolId: loan.toolId,
        toolName: loan.toolNameSnapshot,
        toolCategory: loan.toolCategorySnapshot,
        startDate: loan.startDate,
        endDate: loan.endDate,
        note: loan.note,
        status: loan.status,
        isOverdue: loan.status === "approved" && loan.endDate < today,
        reminderCount: loan.reminderCount,
        lastReminderSentAt: loan.lastReminderSentAt,
        returnedAt: loan.returnedAt,
        createdAt: loan.createdAt,
        counterparty: owner
          ? toPublicNeighbor(owner)
          : {
              _id: loan.ownerId,
              displayName: "Neighbor",
              isTrustedLender: false,
            },
        recentActivity,
      });
    }

    return results;
  },
});

export const listIncomingRequests = query({
  args: {},
  returns: v.array(neighborLoanItemValidator),
  handler: async (ctx) => {
    const auth = await requireUser(ctx);
    const today = await getEffectiveToday(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner_created", (q) => q.eq("ownerId", auth.user._id))
      .order("desc")
      .take(100);

    const results = [];
    for (const loan of loans) {
      const borrower = await ctx.db.get(loan.borrowerId);
      const recentActivity = await getNeighborActivity(ctx, loan._id);
      results.push({
        _id: loan._id,
        toolId: loan.toolId,
        toolName: loan.toolNameSnapshot,
        toolCategory: loan.toolCategorySnapshot,
        startDate: loan.startDate,
        endDate: loan.endDate,
        note: loan.note,
        status: loan.status,
        isOverdue: loan.status === "approved" && loan.endDate < today,
        reminderCount: loan.reminderCount,
        lastReminderSentAt: loan.lastReminderSentAt,
        returnedAt: loan.returnedAt,
        createdAt: loan.createdAt,
        counterparty: borrower
          ? toPublicNeighbor(borrower)
          : {
              _id: loan.borrowerId,
              displayName: "Neighbor",
              isTrustedLender: false,
            },
        recentActivity,
      });
    }

    return results;
  },
});

export const listAllLoans = query({
  args: {},
  returns: v.object({
    loans: v.array(
      v.object({
        _id: v.id("loans"),
        toolId: v.id("tools"),
        toolName: v.string(),
        toolCategory: v.string(),
        startDate: v.string(),
        endDate: v.string(),
        status: loanStatusValidator,
        isOverdue: v.boolean(),
        reminderCount: v.number(),
        lastReminderSentAt: v.optional(v.number()),
        createdAt: v.number(),
        owner: v.object({
          _id: v.id("users"),
          displayName: v.string(),
          isTrustedLender: v.boolean(),
        }),
        borrower: v.object({
          _id: v.id("users"),
          displayName: v.string(),
          isTrustedLender: v.boolean(),
        }),
        recentActivity: v.array(adminActivityEventValidator),
      })
    ),
    workflowErrors: v.array(adminActivityEventValidator),
  }),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const today = await getEffectiveToday(ctx);
    const allLoans = await ctx.db.query("loans").order("desc").take(100);

    const userCache = new Map<
      string,
      { _id: Id<"users">; displayName: string; isTrustedLender: boolean }
    >();
    const loadNeighbor = async (id: Id<"users">) => {
      const cached = userCache.get(id);
      if (cached) return cached;
      const doc = await ctx.db.get(id);
      const projected = doc
        ? toPublicNeighbor(doc)
        : { _id: id, displayName: "Neighbor", isTrustedLender: false };
      userCache.set(id, projected);
      return projected;
    };

    const loans = [];
    for (const loan of allLoans) {
      loans.push({
        _id: loan._id,
        toolId: loan.toolId,
        toolName: loan.toolNameSnapshot,
        toolCategory: loan.toolCategorySnapshot,
        startDate: loan.startDate,
        endDate: loan.endDate,
        status: loan.status,
        isOverdue: loan.status === "approved" && loan.endDate < today,
        reminderCount: loan.reminderCount,
        lastReminderSentAt: loan.lastReminderSentAt,
        createdAt: loan.createdAt,
        owner: await loadNeighbor(loan.ownerId),
        borrower: await loadNeighbor(loan.borrowerId),
        recentActivity: await getAdminActivity(ctx, loan._id),
      });
    }

    const wfErrors = await ctx.db
      .query("automationEvents")
      .withIndex("by_event_type_created", (q) =>
        q.eq("eventType", "workflow_error")
      )
      .order("desc")
      .take(10);

    const workflowErrors = wfErrors.map((e) => ({
      _id: e._id,
      eventType: e.eventType,
      status: e.status,
      summary: e.summary,
      lastError: e.lastError,
      createdAt: e.createdAt,
      deliveredAt: e.deliveredAt,
    }));

    return { loans, workflowErrors };
  },
});

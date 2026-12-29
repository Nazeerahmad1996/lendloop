import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
} from "./_generated/server";
import { daysBetween, getUtcTodayString } from "./lib/dates";
import { signHmacPayload } from "./lib/hmac";
import { firstNameOf, sanitizeErrorMessage } from "./lib/sanitize";

export type OutboundLoanEventType =
  | "request_created"
  | "request_approved"
  | "request_declined"
  | "loan_returned";

const RETRY_DELAYS_MS = [5_000, 15_000, 45_000];
const STUCK_TIMEOUT_MS = 15 * 60_000;
const NONCE_WINDOW_MS = 6 * 60_000;
const NONCE_PRUNE_MS = 10 * 60_000;

function isAllowedWebhookUrl(parsedUrl: URL): boolean {
  if (parsedUrl.protocol === "https:") return true;
  if (parsedUrl.protocol === "http:") {
    return (
      parsedUrl.hostname === "localhost" ||
      parsedUrl.hostname === "127.0.0.1"
    );
  }
  return false;
}

// Schedules dispatch with only the event ID so no email is stored in scheduled job args.
export async function enqueueLoanOutboxEvent(
  ctx: MutationCtx,
  params: {
    loanId: Id<"loans">;
    eventType: OutboundLoanEventType;
    idempotencyKey: string;
    summary: string;
  }
): Promise<Id<"automationEvents">> {
  const existing = await ctx.db
    .query("automationEvents")
    .withIndex("by_direction_idempotency", (q) =>
      q
        .eq("direction", "outbound_to_n8n")
        .eq("idempotencyKey", params.idempotencyKey)
    )
    .unique();

  if (existing) {
    return existing._id;
  }

  const now = Date.now();
  const eventId = await ctx.db.insert("automationEvents", {
    loanId: params.loanId,
    idempotencyKey: params.idempotencyKey,
    eventType: params.eventType,
    direction: "outbound_to_n8n",
    status: "queued",
    channel: "email",
    summary: params.summary,
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  });

  await ctx.scheduler.runAfter(0, internal.automation.dispatchEvent, {
    eventId,
    attempt: 0,
  });

  return eventId;
}

export const getDispatchPayload = internalQuery({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (!event || event.direction !== "outbound_to_n8n" || !event.loanId) {
      return null;
    }
    if (
      event.status === "accepted" ||
      event.status === "claimed" ||
      event.status === "delivered"
    ) {
      return { skip: true as const, status: event.status };
    }
    const loan = await ctx.db.get(event.loanId);
    if (!loan) {
      return { skip: true as const, status: "missing_loan" as const };
    }
    const owner = await ctx.db.get(loan.ownerId);
    const borrower = await ctx.db.get(loan.borrowerId);
    if (!owner || !borrower) {
      return { skip: true as const, status: "missing_user" as const };
    }

    const notifyOwner = event.eventType === "request_created";
    const recipient = notifyOwner ? owner : borrower;
    const counterparty = notifyOwner ? borrower : owner;

    if (!recipient.email) {
      return { skip: true as const, status: "missing_email" as const };
    }

    return {
      skip: false as const,
      payload: {
        eventId: event._id,
        idempotencyKey: event.idempotencyKey,
        eventType: event.eventType,
        loanId: loan._id,
        toolName: loan.toolNameSnapshot,
        startDate: loan.startDate,
        endDate: loan.endDate,
        recipientEmail: recipient.email,
        recipientFirstName: firstNameOf(recipient.displayName),
        counterpartyFirstName: firstNameOf(counterparty.displayName),
        status: loan.status,
      },
    };
  },
});

export const markDispatchAttempt = internalMutation({
  args: {
    eventId: v.id("automationEvents"),
    nextStatus: v.union(
      v.literal("accepted"),
      v.literal("failed"),
      v.literal("queued")
    ),
    attempts: v.number(),
    lastError: v.optional(v.string()),
    summary: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (!event) return;
    // Never downgrade delivered or claimed events.
    if (event.status === "delivered" || event.status === "claimed") return;
    if (event.status === "accepted" && args.nextStatus !== "accepted") return;

    await ctx.db.patch(args.eventId, {
      status: args.nextStatus,
      attempts: Math.max(event.attempts, args.attempts),
      lastError:
        args.nextStatus === "accepted"
          ? undefined
          : args.lastError
            ? sanitizeErrorMessage(args.lastError)
            : event.lastError,
      summary: args.summary ?? event.summary,
      updatedAt: Date.now(),
    });
  },
});

export const dispatchEvent = internalAction({
  args: {
    eventId: v.id("automationEvents"),
    attempt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const attempt = args.attempt ?? 0;
    const result = await ctx.runQuery(internal.automation.getDispatchPayload, {
      eventId: args.eventId,
    });
    if (!result) return;
    if (result.skip) {
      if (
        result.status === "missing_email" ||
        result.status === "missing_loan" ||
        result.status === "missing_user"
      ) {
        await ctx.runMutation(internal.automation.markDispatchAttempt, {
          eventId: args.eventId,
          nextStatus: "failed",
          attempts: attempt + 1,
          lastError: `Skipped dispatch: ${result.status}`,
          summary:
            result.status === "missing_email"
              ? "Notification skipped (recipient email not verified)"
              : "Notification skipped (loan or neighbor record unavailable)",
        });
      }
      return;
    }

    const webhookUrl = process.env.N8N_REQUEST_WEBHOOK_URL;
    const secret = process.env.LENDLOOP_OUTBOUND_HMAC_SECRET;
    if (!webhookUrl || !secret || secret.length < 32) {
      await ctx.runMutation(internal.automation.markDispatchAttempt, {
        eventId: args.eventId,
        nextStatus: "failed",
        attempts: attempt + 1,
        lastError: "n8n outbound webhook URL or HMAC secret not configured",
        summary: "Notification paused (automation not configured)",
      });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(webhookUrl);
    } catch {
      await ctx.runMutation(internal.automation.markDispatchAttempt, {
        eventId: args.eventId,
        nextStatus: "failed",
        attempts: attempt + 1,
        lastError: "Invalid N8N_REQUEST_WEBHOOK_URL",
      });
      return;
    }

    if (!isAllowedWebhookUrl(parsedUrl)) {
      await ctx.runMutation(internal.automation.markDispatchAttempt, {
        eventId: args.eventId,
        nextStatus: "failed",
        attempts: attempt + 1,
        lastError: "Webhook URL must use https:// (or localhost http:// in dev)",
        summary: "Notification blocked (insecure webhook URL)",
      });
      return;
    }

    const rawBody = JSON.stringify(result.payload);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const pathWithQuery = `${parsedUrl.pathname}${parsedUrl.search}`;
    const signature = await signHmacPayload({
      secret,
      direction: "outbound_to_n8n",
      timestamp,
      method: "POST",
      pathWithQuery,
      idempotencyKey: result.payload.idempotencyKey,
      rawBody,
    });

    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-LendLoop-Timestamp": timestamp,
          "X-LendLoop-Signature": signature,
          "X-LendLoop-Idempotency-Key": result.payload.idempotencyKey,
        },
        body: rawBody,
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });

      // Drain response body before returning.
      await response.text().catch(() => "");

      if (response.ok) {
        await ctx.runMutation(internal.automation.markDispatchAttempt, {
          eventId: args.eventId,
          nextStatus: "accepted",
          attempts: attempt + 1,
          summary: "Email update queued",
        });
        return;
      }

      const retryable =
        response.status === 408 ||
        response.status === 429 ||
        response.status >= 500;
      const errMsg = `n8n webhook returned HTTP ${response.status}`;

      if (retryable && attempt < RETRY_DELAYS_MS.length) {
        await ctx.runMutation(internal.automation.markDispatchAttempt, {
          eventId: args.eventId,
          nextStatus: "queued",
          attempts: attempt + 1,
          lastError: errMsg,
          summary: `Retrying notification (${attempt + 1}/${RETRY_DELAYS_MS.length})`,
        });
        await ctx.scheduler.runAfter(
          RETRY_DELAYS_MS[attempt],
          internal.automation.dispatchEvent,
          { eventId: args.eventId, attempt: attempt + 1 }
        );
        return;
      }

      await ctx.runMutation(internal.automation.markDispatchAttempt, {
        eventId: args.eventId,
        nextStatus: "failed",
        attempts: attempt + 1,
        lastError: errMsg,
        summary: "Notification delivery failed",
      });
    } catch {
      const safeErr = "Network error contacting n8n webhook";
      if (attempt < RETRY_DELAYS_MS.length) {
        await ctx.runMutation(internal.automation.markDispatchAttempt, {
          eventId: args.eventId,
          nextStatus: "queued",
          attempts: attempt + 1,
          lastError: safeErr,
          summary: `Retrying notification (${attempt + 1}/${RETRY_DELAYS_MS.length})`,
        });
        await ctx.scheduler.runAfter(
          RETRY_DELAYS_MS[attempt],
          internal.automation.dispatchEvent,
          { eventId: args.eventId, attempt: attempt + 1 }
        );
        return;
      }
      await ctx.runMutation(internal.automation.markDispatchAttempt, {
        eventId: args.eventId,
        nextStatus: "failed",
        attempts: attempt + 1,
        lastError: safeErr,
        summary: "Notification delivery failed after retries",
      });
    }
  },
});

export const claimOutboundNotification = internalMutation({
  args: { idempotencyKey: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_direction_idempotency", (q) =>
        q
          .eq("direction", "outbound_to_n8n")
          .eq("idempotencyKey", args.idempotencyKey)
      )
      .unique();

    if (!existing) {
      return { claimed: false, alreadyClaimed: false, reason: "event_not_found" };
    }
    if (existing.status === "delivered" || existing.status === "claimed") {
      return { claimed: false, alreadyClaimed: true };
    }

    await ctx.db.patch(existing._id, {
      status: "claimed",
      lastError: undefined,
      summary: "Sending notification email",
      updatedAt: Date.now(),
    });
    return { claimed: true, alreadyClaimed: false };
  },
});

export const recordHttpNonce = internalMutation({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const now = Date.now();
    const existing = await ctx.db
      .query("httpNonces")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();

    if (existing && now - existing.createdAt < NONCE_WINDOW_MS) {
      return { fresh: false };
    }

    if (existing) {
      await ctx.db.patch(existing._id, { createdAt: now });
    } else {
      await ctx.db.insert("httpNonces", { key: args.key, createdAt: now });
    }
    return { fresh: true };
  },
});

export const reconcileStuckEvents = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const cutoff = now - STUCK_TIMEOUT_MS;
    let updated = 0;

    for (const status of ["queued", "accepted", "claimed"] as const) {
      const stuck = await ctx.db
        .query("automationEvents")
        .withIndex("by_status_updated", (q) =>
          q.eq("status", status).lt("updatedAt", cutoff)
        )
        .take(100);
      for (const event of stuck) {
        await ctx.db.patch(event._id, {
          status: "failed",
          lastError: "Delivery timed out awaiting n8n confirmation",
          summary:
            event.eventType === "overdue_reminder"
              ? "Overdue reminder confirmation timed out"
              : "Notification confirmation timed out",
          updatedAt: now,
        });
        updated++;
      }
    }

    const nonceCutoff = now - NONCE_PRUNE_MS;
    const oldNonces = await ctx.db
      .query("httpNonces")
      .withIndex("by_created_at", (q) => q.lt("createdAt", nonceCutoff))
      .take(200);
    for (const nonce of oldNonces) {
      await ctx.db.delete(nonce._id);
    }

    return { reconciled: updated, prunedNonces: oldNonces.length };
  },
});

export const getOverdueLoansForN8n = internalQuery({
  args: { asOfDate: v.string() },
  handler: async (ctx, args) => {
    const overdue = await ctx.db
      .query("loans")
      .withIndex("by_status_end_date", (q) =>
        q.eq("status", "approved").lt("endDate", args.asOfDate)
      )
      .collect();

    const results = [];
    for (const loan of overdue) {
      if (results.length >= 100) break;
      if (loan.lastReminderDate === args.asOfDate) {
        continue;
      }
      const borrower = await ctx.db.get(loan.borrowerId);
      const owner = await ctx.db.get(loan.ownerId);
      if (!borrower || !owner || !borrower.email) {
        continue;
      }

      results.push({
        loanId: loan._id,
        idempotencyKey: `overdue:${loan._id}:${args.asOfDate}`,
        reminderDate: args.asOfDate,
        toolName: loan.toolNameSnapshot,
        endDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, args.asOfDate),
        borrowerEmail: borrower.email,
        borrowerFirstName: firstNameOf(borrower.displayName),
        ownerFirstName: firstNameOf(owner.displayName),
      });
    }
    return results;
  },
});

export const claimOverdueReminder = internalMutation({
  args: {
    idempotencyKey: v.string(),
    loanId: v.string(),
    reminderDate: v.string(),
  },
  handler: async (ctx, args) => {
    const normalizedId = ctx.db.normalizeId("loans", args.loanId);
    if (!normalizedId) {
      return {
        claimed: false,
        alreadyClaimed: false,
        invalidLoanId: true,
        reason: "invalid_loan_id",
      };
    }

    const expectedKey = `overdue:${normalizedId}:${args.reminderDate}`;
    if (args.idempotencyKey !== expectedKey) {
      return {
        claimed: false,
        alreadyClaimed: false,
        invalidLoanId: true,
        reason: "idempotency_key_mismatch",
      };
    }

    const loan = await ctx.db.get(normalizedId);
    if (!loan || loan.status !== "approved") {
      return {
        claimed: false,
        alreadyClaimed: false,
        invalidLoanId: false,
        reason: "loan_not_approved",
      };
    }

    if (loan.endDate >= args.reminderDate) {
      return {
        claimed: false,
        alreadyClaimed: false,
        invalidLoanId: false,
        reason: "loan_not_overdue",
      };
    }

    if (loan.lastReminderDate === args.reminderDate) {
      return {
        claimed: false,
        alreadyClaimed: true,
        invalidLoanId: false,
      };
    }

    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_direction_idempotency", (q) =>
        q
          .eq("direction", "inbound_from_n8n")
          .eq("idempotencyKey", args.idempotencyKey)
      )
      .unique();

    const now = Date.now();
    if (existing) {
      const isStaleClaim =
        existing.status === "claimed" && now - existing.updatedAt > STUCK_TIMEOUT_MS;
      if (existing.status === "failed" || isStaleClaim) {
        await ctx.db.patch(existing._id, {
          status: "claimed",
          attempts: existing.attempts + 1,
          reminderDate: args.reminderDate,
          lastError: undefined,
          summary: "Overdue reminder re-claimed for delivery",
          updatedAt: now,
        });
        return { claimed: true, alreadyClaimed: false, invalidLoanId: false };
      }
      return { claimed: false, alreadyClaimed: true, invalidLoanId: false };
    }

    await ctx.db.insert("automationEvents", {
      loanId: normalizedId,
      idempotencyKey: args.idempotencyKey,
      eventType: "overdue_reminder",
      direction: "inbound_from_n8n",
      status: "claimed",
      channel: "email",
      reminderDate: args.reminderDate,
      summary: "Overdue reminder claimed for delivery",
      attempts: 1,
      createdAt: now,
      updatedAt: now,
    });

    return { claimed: true, alreadyClaimed: false, invalidLoanId: false };
  },
});

export const recordReminderStatus = internalMutation({
  args: {
    idempotencyKey: v.string(),
    loanId: v.string(),
    reminderDate: v.optional(v.string()),
    status: v.union(v.literal("delivered"), v.literal("failed")),
    executionId: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const normalizedId = ctx.db.normalizeId("loans", args.loanId);
    if (!normalizedId) {
      return { ok: false, invalidInput: true, reason: "invalid_loan_id" };
    }

    const loan = await ctx.db.get(normalizedId);
    if (!loan) {
      return { ok: false, invalidInput: false, reason: "loan_not_found" };
    }

    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_direction_idempotency", (q) =>
        q
          .eq("direction", "inbound_from_n8n")
          .eq("idempotencyKey", args.idempotencyKey)
      )
      .unique();

    // Prevent cross-event or cross-loan updates.
    if (
      !existing ||
      existing.eventType !== "overdue_reminder" ||
      existing.loanId !== normalizedId
    ) {
      return { ok: false, invalidInput: true, reason: "event_mismatch" };
    }

    // Reject callbacks whose reminderDate doesn't match the claim.
    if (
      args.reminderDate &&
      existing.reminderDate &&
      args.reminderDate !== existing.reminderDate
    ) {
      return {
        ok: false,
        invalidInput: true,
        reason: "reminder_date_mismatch",
      };
    }

    // Skip if already delivered.
    if (existing.status === "delivered") {
      return { ok: true, invalidInput: false, deduplicated: true };
    }

    const now = Date.now();
    const effectiveReminderDate =
      existing.reminderDate ?? args.reminderDate ?? getUtcTodayString(now);

    if (args.status === "delivered") {
      await ctx.db.patch(existing._id, {
        status: "delivered",
        summary: "Overdue reminder sent",
        lastError: undefined,
        externalExecutionId: args.executionId,
        deliveredAt: now,
        updatedAt: now,
      });

      if (loan.status === "approved") {
        const isNewerReminderDate =
          !loan.lastReminderDate ||
          effectiveReminderDate > loan.lastReminderDate;
        await ctx.db.patch(loan._id, {
          lastReminderSentAt: isNewerReminderDate
            ? now
            : (loan.lastReminderSentAt ?? now),
          lastReminderDate: isNewerReminderDate
            ? effectiveReminderDate
            : loan.lastReminderDate,
          reminderCount: loan.reminderCount + 1,
          updatedAt: now,
        });
      }
      return { ok: true, invalidInput: false, deduplicated: false };
    }

    const safeError = args.error
      ? sanitizeErrorMessage(args.error)
      : "Reminder delivery failed";
    await ctx.db.patch(existing._id, {
      status: "failed",
      summary: "Overdue reminder failed",
      lastError: safeError,
      externalExecutionId: args.executionId,
      updatedAt: now,
    });

    return { ok: true, invalidInput: false, deduplicated: false };
  },
});

export const recordNotificationStatus = internalMutation({
  args: {
    idempotencyKey: v.string(),
    status: v.union(v.literal("delivered"), v.literal("failed")),
    executionId: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_direction_idempotency", (q) =>
        q
          .eq("direction", "outbound_to_n8n")
          .eq("idempotencyKey", args.idempotencyKey)
      )
      .unique();

    if (!existing) {
      return { ok: false, reason: "event_not_found" };
    }

    if (existing.status === "delivered") {
      return { ok: true, deduplicated: true };
    }

    const now = Date.now();
    if (args.status === "delivered") {
      await ctx.db.patch(existing._id, {
        status: "delivered",
        summary: notificationDeliveredSummary(existing.eventType),
        lastError: undefined,
        externalExecutionId: args.executionId,
        deliveredAt: now,
        updatedAt: now,
      });
    } else {
      await ctx.db.patch(existing._id, {
        status: "failed",
        summary: "Notification email failed",
        lastError: args.error
          ? sanitizeErrorMessage(args.error)
          : "n8n notification failed",
        externalExecutionId: args.executionId,
        updatedAt: now,
      });
    }

    return { ok: true, deduplicated: false };
  },
});

function notificationDeliveredSummary(eventType: string): string {
  switch (eventType) {
    case "request_created":
      return "Request notification sent to lender";
    case "request_approved":
      return "Approval email sent to borrower";
    case "request_declined":
      return "Decline email sent to borrower";
    case "loan_returned":
      return "Return confirmation sent to borrower";
    default:
      return "Notification sent";
  }
}

export const recordWorkflowError = internalMutation({
  args: {
    idempotencyKey: v.string(),
    workflowName: v.string(),
    lastNodeExecuted: v.optional(v.string()),
    executionId: v.optional(v.string()),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_direction_idempotency", (q) =>
        q
          .eq("direction", "inbound_from_n8n")
          .eq("idempotencyKey", args.idempotencyKey)
      )
      .unique();

    if (existing) {
      return { ok: true, deduplicated: true };
    }

    const safeWorkflow = sanitizeErrorMessage(args.workflowName, 80);
    const safeNode = args.lastNodeExecuted
      ? sanitizeErrorMessage(args.lastNodeExecuted, 80)
      : "unknown node";
    const safeMessage = sanitizeErrorMessage(args.message, 300);
    const now = Date.now();

    await ctx.db.insert("automationEvents", {
      idempotencyKey: args.idempotencyKey,
      eventType: "workflow_error",
      direction: "inbound_from_n8n",
      status: "failed",
      channel: "n8n",
      summary: `Workflow "${safeWorkflow}" failed at ${safeNode}`,
      attempts: 1,
      lastError: safeMessage,
      externalExecutionId: args.executionId,
      createdAt: now,
      updatedAt: now,
    });

    return { ok: true, deduplicated: false };
  },
});

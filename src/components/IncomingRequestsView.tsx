"use client";

import { useMutation, useQuery } from "convex/react";
import { Check, Loader2, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  CATEGORY_LABELS,
  extractErrorMessage,
  formatDateRangeWithDuration,
  type ToolCategory,
} from "@/lib/constants";
import { AutomationActivityStrip } from "./AutomationActivityStrip";
import { StatusBadge } from "./StatusBadge";

type PendingAction = "approve" | "decline" | "return";

export function IncomingRequestsView({
  onToast,
}: {
  onToast: (message: string, tone?: "success" | "error") => void;
}) {
  const requests = useQuery(api.loans.listIncomingRequests);
  const approveRequest = useMutation(api.loans.approveRequest);
  const declineRequest = useMutation(api.loans.declineRequest);
  const markReturned = useMutation(api.loans.markReturned);
  const [busyAction, setBusyAction] = useState<
    Record<string, PendingAction | undefined>
  >({});

  async function runAction(
    id: Id<"loans">,
    action: PendingAction,
    fn: () => Promise<string>
  ) {
    setBusyAction((prev) => ({ ...prev, [id]: action }));
    try {
      const msg = await fn();
      onToast(msg);
    } catch (err) {
      onToast(extractErrorMessage(err), "error");
    } finally {
      setBusyAction((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  }

  const actionNeeded = (requests ?? []).filter(
    (r) => r.status === "pending" || r.isOverdue
  );
  const others = (requests ?? []).filter(
    (r) => !(r.status === "pending" || r.isOverdue)
  );

  const renderRow = (loan: NonNullable<typeof requests>[number]) => {
    const active = busyAction[loan._id];
    const isBusy = active !== undefined;

    return (
      <article key={loan._id} className="py-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-[15px] font-semibold text-ink tracking-[-0.01em] text-balance">
                {loan.toolName}
              </h3>
              <StatusBadge
                variant={loan.isOverdue ? "overdue" : loan.status}
              />
            </div>
            <p className="text-xs text-ink-3 mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                {CATEGORY_LABELS[loan.toolCategory as ToolCategory] ??
                  loan.toolCategory}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-ink-2">
                Requested by{" "}
                <span className="font-medium text-ink">
                  {loan.counterparty.displayName}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums text-ink-2">
                {formatDateRangeWithDuration(loan.startDate, loan.endDate)}
              </span>
            </p>
            {loan.note && (
              <p className="mt-2 text-xs text-ink-2 italic text-pretty">
                “{loan.note}”
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {loan.status === "pending" && (
              <>
                <button
                  type="button"
                  disabled={isBusy}
                  aria-busy={active === "approve" || undefined}
                  onClick={() =>
                    runAction(loan._id, "approve", async () => {
                      const res = await approveRequest({ loanId: loan._id });
                      return res.autoDeclinedCount > 0
                        ? `Request approved. ${res.autoDeclinedCount} overlapping ${
                            res.autoDeclinedCount === 1
                              ? "request was"
                              : "requests were"
                          } declined.`
                        : "Request approved. We’ll email the borrower.";
                    })
                  }
                  className="min-h-11 sm:min-h-9 inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-full bg-ink text-white text-xs font-medium hover:bg-ink-hover transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.97] disabled:opacity-55 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed"
                >
                  {active === "approve" ? (
                    <Loader2
                      aria-hidden="true"
                      strokeWidth={2}
                      className="size-3.5 ll-spinner"
                    />
                  ) : (
                    <Check
                      aria-hidden="true"
                      strokeWidth={2}
                      className="size-3.5"
                    />
                  )}
                  {active === "approve" ? "Approving…" : "Approve"}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  aria-busy={active === "decline" || undefined}
                  onClick={() =>
                    runAction(loan._id, "decline", async () => {
                      await declineRequest({ loanId: loan._id });
                      return "Request declined.";
                    })
                  }
                  className="min-h-11 sm:min-h-9 inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-full bg-surface text-ink text-xs font-medium hover:bg-surface-hover transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.97] disabled:opacity-55 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed"
                >
                  {active === "decline" ? (
                    <Loader2
                      aria-hidden="true"
                      strokeWidth={2}
                      className="size-3.5 ll-spinner"
                    />
                  ) : (
                    <X
                      aria-hidden="true"
                      strokeWidth={2}
                      className="size-3.5"
                    />
                  )}
                  {active === "decline" ? "Declining…" : "Decline"}
                </button>
              </>
            )}
            {loan.status === "approved" && (
              <button
                type="button"
                disabled={isBusy}
                aria-busy={active === "return" || undefined}
                onClick={() =>
                  runAction(loan._id, "return", async () => {
                    await markReturned({ loanId: loan._id });
                    return "Loan marked returned.";
                  })
                }
                className="min-h-11 sm:min-h-9 inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-full bg-ink text-white text-xs font-medium hover:bg-ink-hover transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.97] disabled:opacity-55 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed"
              >
                {active === "return" ? (
                  <Loader2
                    aria-hidden="true"
                    strokeWidth={2}
                    className="size-3.5 ll-spinner"
                  />
                ) : (
                  <RotateCcw
                    aria-hidden="true"
                    strokeWidth={1.75}
                    className="size-3.5"
                  />
                )}
                {active === "return" ? "Saving…" : "Mark returned"}
              </button>
            )}
          </div>
        </div>

        <AutomationActivityStrip events={loan.recentActivity} />
      </article>
    );
  };

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4 mb-6">
        <h1 className="text-2xl font-semibold tracking-[-0.025em] text-ink text-balance">
          Incoming
        </h1>
        <p className="text-sm text-ink-3 tabular-nums">
          {requests === undefined
            ? "Loading…"
            : `${actionNeeded.length} ${
                actionNeeded.length === 1 ? "needs" : "need"
              } action`}
        </p>
      </div>

      {requests === undefined ? (
        <div
          role="status"
          aria-busy="true"
          className="divide-y divide-line border-t border-line"
        >
          <span className="sr-only">Loading incoming requests…</span>
          {[1, 2].map((n) => (
            <div key={n} className="py-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-44 rounded-full bg-surface animate-pulse" />
                  <div className="h-3.5 w-64 max-w-full rounded-full bg-surface animate-pulse" />
                </div>
                <div className="flex gap-2">
                  <div className="h-9 w-20 rounded-full bg-surface animate-pulse" />
                  <div className="h-9 w-20 rounded-full bg-surface animate-pulse" />
                </div>
              </div>
              <div className="h-8 w-full rounded-xl bg-surface animate-pulse" />
            </div>
          ))}
        </div>
      ) : requests.length === 0 ? (
        <div className="border-t border-line py-16 text-center">
          <p className="text-[15px] font-medium text-ink text-balance mb-1">
            No incoming requests right now
          </p>
          <p className="text-sm text-ink-2 text-pretty">
            When a neighbor asks to borrow a tool, it will show up here and
            we’ll email you.
          </p>
        </div>
      ) : (
        <div className="space-y-10">
          {actionNeeded.length > 0 && (
            <section>
              <div className="flex items-center gap-2 mb-2">
                <h2 className="text-sm font-semibold text-ink">
                  Needs your action
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-ink text-white text-[11px] font-semibold tabular-nums">
                  {actionNeeded.length}
                </span>
              </div>
              <div className="divide-y divide-line border-t border-line">
                {actionNeeded.map(renderRow)}
              </div>
            </section>
          )}

          {others.length > 0 && (
            <section>
              <div className="flex items-center gap-2 mb-2">
                <h2 className="text-sm font-semibold text-ink-2">
                  Active &amp; past
                </h2>
                <span className="text-xs text-ink-3 tabular-nums">
                  {others.length}
                </span>
              </div>
              <div className="divide-y divide-line border-t border-line">
                {others.map(renderRow)}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

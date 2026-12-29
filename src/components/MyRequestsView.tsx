"use client";

import { useQuery } from "convex/react";
import { ShieldCheck } from "lucide-react";
import { api } from "@convex/_generated/api";
import {
  CATEGORY_LABELS,
  formatDateRangeWithDuration,
  type ToolCategory,
} from "@/lib/constants";
import { AutomationActivityStrip } from "./AutomationActivityStrip";
import { StatusBadge } from "./StatusBadge";

export function MyRequestsView({ onBrowse }: { onBrowse: () => void }) {
  const requests = useQuery(api.loans.listMyRequests);

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4 mb-6">
        <h1 className="text-2xl font-semibold tracking-[-0.025em] text-ink text-balance">
          My requests
        </h1>
        <p className="text-sm text-ink-3 tabular-nums">
          {requests === undefined
            ? "Loading…"
            : `${requests.length} ${requests.length === 1 ? "loan" : "loans"}`}
        </p>
      </div>

      {requests === undefined ? (
        <div
          role="status"
          aria-busy="true"
          className="divide-y divide-line border-t border-line"
        >
          <span className="sr-only">Loading your requests…</span>
          {[1, 2].map((n) => (
            <div key={n} className="py-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-44 rounded-full bg-surface animate-pulse" />
                  <div className="h-3.5 w-64 max-w-full rounded-full bg-surface animate-pulse" />
                </div>
                <div className="h-5 w-20 rounded-full bg-surface animate-pulse" />
              </div>
              <div className="h-8 w-full rounded-xl bg-surface animate-pulse" />
            </div>
          ))}
        </div>
      ) : requests.length === 0 ? (
        <div className="border-t border-line py-16 text-center">
          <p className="text-[15px] font-medium text-ink text-balance mb-1">
            No borrow requests yet
          </p>
          <p className="text-sm text-ink-2 text-pretty mb-5">
            Browse available tools and pick dates to send a request.
          </p>
          <button
            type="button"
            onClick={onBrowse}
            className="min-h-11 px-5 py-2 rounded-full bg-ink text-white text-sm font-medium hover:bg-ink-hover transition-[background-color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-ring-focus cursor-pointer"
          >
            Browse tools
          </button>
        </div>
      ) : (
        <div className="divide-y divide-line border-t border-line">
          {requests.map((loan) => (
            <article key={loan._id} className="py-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-[15px] font-semibold text-ink tracking-[-0.01em] text-balance">
                    {loan.toolName}
                  </h2>
                  <p className="text-xs text-ink-3 mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>
                      {CATEGORY_LABELS[loan.toolCategory as ToolCategory] ??
                        loan.toolCategory}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums text-ink-2">
                      {formatDateRangeWithDuration(
                        loan.startDate,
                        loan.endDate
                      )}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex flex-wrap items-center gap-1.5 text-ink-2">
                      <span>{loan.counterparty.displayName}</span>
                      {loan.counterparty.isTrustedLender && (
                        <span className="inline-flex items-center gap-0.5 text-ok font-medium">
                          <ShieldCheck
                            aria-hidden="true"
                            strokeWidth={1.75}
                            className="size-3.5 shrink-0"
                          />
                          Trusted
                        </span>
                      )}
                    </span>
                  </p>
                  {loan.note && (
                    <p className="mt-2 text-xs text-ink-2 italic text-pretty">
                      “{loan.note}”
                    </p>
                  )}
                </div>
                <StatusBadge
                  variant={loan.isOverdue ? "overdue" : loan.status}
                />
              </div>

              <AutomationActivityStrip events={loan.recentActivity} />
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

"use client";

import { useMutation, useQuery } from "convex/react";
import { AlertTriangle, Loader2, ShieldCheck, Trash2 } from "lucide-react";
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
import { ConfirmDialog } from "./ConfirmDialog";
import { RelativeTime } from "./RelativeTime";
import { StatusBadge } from "./StatusBadge";

export function AdminView({
  onToast,
}: {
  onToast: (message: string, tone?: "success" | "error") => void;
}) {
  const allLoansData = useQuery(api.loans.listAllLoans);
  const allTools = useQuery(api.tools.listAllForAdmin);
  const lenders = useQuery(api.users.listLenders);
  const auditLogs = useQuery(api.users.listAuditLogs);

  const adminRemove = useMutation(api.tools.adminRemove);
  const setTrustedLender = useMutation(api.users.setTrustedLender);
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [removeTarget, setRemoveTarget] = useState<{
    _id: Id<"tools">;
    name: string;
    hasApprovedLoan: boolean;
  } | null>(null);

  async function executeAdminRemove(reason: string) {
    if (!removeTarget) return;
    const { _id: toolId, name } = removeTarget;
    setBusyIds((prev) => new Set(prev).add(toolId));
    try {
      const res = await adminRemove({
        toolId,
        reason: reason || undefined,
      });
      onToast(
        `Removed “${name}”. Declined ${res.autoDeclinedCount} pending, kept ${res.preservedApprovedCount} active.`
      );
      setRemoveTarget(null);
    } catch (err) {
      onToast(extractErrorMessage(err), "error");
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(toolId);
        return next;
      });
    }
  }

  async function handleToggleTrusted(
    userId: Id<"users">,
    displayName: string,
    nextValue: boolean
  ) {
    setBusyIds((prev) => new Set(prev).add(userId));
    try {
      await setTrustedLender({
        userId,
        isTrustedLender: nextValue,
        reason: nextValue
          ? "Granted Trusted Lender badge"
          : "Revoked Trusted Lender badge",
      });
      onToast(
        `${displayName} is ${
          nextValue ? "now a Trusted Lender" : "no longer a Trusted Lender"
        }.`
      );
    } catch (err) {
      onToast(extractErrorMessage(err), "error");
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(userId);
        return next;
      });
    }
  }

  const totalLoans = allLoansData ? allLoansData.loans.length : null;
  const overdueLoans = allLoansData
    ? allLoansData.loans.filter((l) => l.isOverdue).length
    : null;
  const activeListings = allTools ? allTools.length : null;
  const workflowErrorCount = allLoansData
    ? allLoansData.workflowErrors.length
    : null;

  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.025em] text-ink text-balance mb-6">
          Admin
        </h1>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 py-5 border-y border-line">
          {[
            { label: "Total loans", value: totalLoans, tone: "text-ink" },
            {
              label: "Overdue",
              value: overdueLoans,
              tone:
                overdueLoans && overdueLoans > 0 ? "text-danger" : "text-ink",
            },
            { label: "Active listings", value: activeListings, tone: "text-ink" },
            {
              label: "Workflow errors",
              value: workflowErrorCount,
              tone:
                workflowErrorCount && workflowErrorCount > 0
                  ? "text-warn"
                  : "text-ink",
            },
          ].map((metric) => (
            <div key={metric.label}>
              {metric.value === null ? (
                <div className="h-8 w-12 rounded-full bg-surface animate-pulse mb-1" />
              ) : (
                <p
                  className={`text-3xl font-semibold tracking-[-0.03em] tabular-nums leading-none mb-1.5 ${metric.tone}`}
                >
                  {metric.value}
                </p>
              )}
              <p className="text-xs text-ink-3">{metric.label}</p>
            </div>
          ))}
        </div>
      </div>

      {allLoansData && allLoansData.workflowErrors.length > 0 && (
        <section
          role="alert"
          className="rounded-2xl bg-warn-soft p-4"
        >
          <h2 className="flex items-center gap-2 text-warn text-sm font-semibold mb-2 tabular-nums">
            <AlertTriangle
              aria-hidden="true"
              strokeWidth={1.75}
              className="size-4 shrink-0"
            />
            Recent workflow errors ({allLoansData.workflowErrors.length})
          </h2>
          <ul className="space-y-1.5 text-xs text-ink">
            {allLoansData.workflowErrors.map((err) => (
              <li
                key={err._id}
                className="flex flex-wrap justify-between gap-2"
              >
                <span className="text-pretty">
                  <span className="font-medium">{err.summary}</span>
                  {err.lastError ? (
                    <span className="text-ink-2"> — {err.lastError}</span>
                  ) : null}
                </span>
                <RelativeTime
                  timestamp={err.createdAt}
                  className="shrink-0 text-ink-3 tabular-nums"
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className="flex items-baseline justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-ink">
            All neighborhood loans
          </h2>
          {allLoansData && (
            <span className="text-xs text-ink-3 tabular-nums">
              {allLoansData.loans.length}
            </span>
          )}
        </div>
        {allLoansData === undefined ? (
          <div
            role="status"
            aria-busy="true"
            className="divide-y divide-line border-t border-line"
          >
            <span className="sr-only">Loading loans…</span>
            {[1, 2].map((n) => (
              <div key={n} className="py-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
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
        ) : allLoansData.loans.length === 0 ? (
          <p className="text-sm text-ink-3 border-t border-line py-6">
            No loans recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-line border-t border-line">
            {allLoansData.loans.map((loan) => (
              <article key={loan._id} className="py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-ink">
                      {loan.toolName}
                    </p>
                    <p className="text-xs text-ink-2 mt-1">
                      <span className="font-medium text-ink">
                        {loan.borrower.displayName}
                      </span>{" "}
                      borrowing from{" "}
                      <span className="font-medium text-ink">
                        {loan.owner.displayName}
                      </span>
                    </p>
                    <p className="text-xs text-ink-3 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                      <span>
                        {formatDateRangeWithDuration(
                          loan.startDate,
                          loan.endDate
                        )}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Reminders sent: {loan.reminderCount}</span>
                    </p>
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
      </section>

      <section>
        <div className="flex items-baseline justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-ink">All listings</h2>
          {allTools && (
            <span className="text-xs text-ink-3 tabular-nums">
              {allTools.length}
            </span>
          )}
        </div>
        {allTools === undefined ? (
          <div
            role="status"
            aria-busy="true"
            className="divide-y divide-line border-t border-line"
          >
            <span className="sr-only">Loading listings…</span>
            {[1, 2].map((n) => (
              <div
                key={n}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1.5 flex-1">
                  <div className="h-4 w-44 rounded-full bg-surface animate-pulse" />
                  <div className="h-3 w-52 max-w-full rounded-full bg-surface animate-pulse" />
                </div>
                <div className="h-9 w-24 rounded-full bg-surface animate-pulse" />
              </div>
            ))}
          </div>
        ) : allTools.length === 0 ? (
          <p className="text-sm text-ink-3 border-t border-line py-6">
            No active listings.
          </p>
        ) : (
          <div className="divide-y divide-line border-t border-line">
            {allTools.map((tool) => (
              <div
                key={tool._id}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[15px] font-medium text-ink">
                      {tool.name}
                    </p>
                    {tool.hasApprovedLoan && (
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-warn-soft text-warn text-xs font-medium">
                        <span
                          aria-hidden="true"
                          className="size-1.5 rounded-full bg-warn"
                        />
                        Active loan
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-ink-3 mt-0.5">
                    {CATEGORY_LABELS[tool.category as ToolCategory] ??
                      tool.category}{" "}
                    · {tool.ownerDisplayName}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyIds.has(tool._id)}
                  onClick={() =>
                    setRemoveTarget({
                      _id: tool._id,
                      name: tool.name,
                      hasApprovedLoan: tool.hasApprovedLoan,
                    })
                  }
                  className="self-start sm:self-auto min-h-11 sm:min-h-9 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-surface text-xs font-medium text-danger hover:bg-danger-soft transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger cursor-pointer disabled:cursor-not-allowed shrink-0"
                >
                  <Trash2
                    aria-hidden="true"
                    strokeWidth={1.75}
                    className="size-3.5"
                  />
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="flex items-baseline justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-ink">Lenders</h2>
          {lenders && (
            <span className="text-xs text-ink-3 tabular-nums">
              {lenders.length}
            </span>
          )}
        </div>
        {lenders === undefined ? (
          <div
            role="status"
            aria-busy="true"
            className="divide-y divide-line border-t border-line"
          >
            <span className="sr-only">Loading lenders…</span>
            {[1, 2].map((n) => (
              <div
                key={n}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1.5 flex-1">
                  <div className="h-4 w-36 rounded-full bg-surface animate-pulse" />
                  <div className="h-3 w-28 rounded-full bg-surface animate-pulse" />
                </div>
                <div className="h-9 w-28 rounded-full bg-surface animate-pulse" />
              </div>
            ))}
          </div>
        ) : lenders.length === 0 ? (
          <p className="text-sm text-ink-3 border-t border-line py-6">
            No neighbor accounts yet.
          </p>
        ) : (
          <div className="divide-y divide-line border-t border-line">
            {lenders.map((lender) => {
              const isBusy = busyIds.has(lender._id);
              return (
                <div
                  key={lender._id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-ink flex flex-wrap items-center gap-2">
                      {lender.displayName}
                      {lender.role === "admin" && (
                        <span className="px-2 py-0.5 rounded-full bg-surface text-ink-2 text-[11px] font-medium">
                          Admin
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-ink-3 tabular-nums mt-0.5">
                      {lender.toolCount} active{" "}
                      {lender.toolCount === 1 ? "listing" : "listings"}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-pressed={lender.isTrustedLender}
                    aria-busy={isBusy || undefined}
                    disabled={isBusy}
                    onClick={() =>
                      handleToggleTrusted(
                        lender._id,
                        lender.displayName,
                        !lender.isTrustedLender
                      )
                    }
                    className={`self-start sm:self-auto min-h-11 sm:min-h-9 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-[background-color,color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed shrink-0 ${
                      lender.isTrustedLender
                        ? "bg-ok-soft text-ok hover:bg-[#D1FAE5]"
                        : "bg-surface text-ink-2 hover:bg-surface-hover hover:text-ink"
                    }`}
                  >
                    {isBusy ? (
                      <Loader2
                        aria-hidden="true"
                        strokeWidth={2}
                        className="size-3.5 ll-spinner"
                      />
                    ) : (
                      <ShieldCheck
                        aria-hidden="true"
                        strokeWidth={1.75}
                        className="size-3.5"
                      />
                    )}
                    {lender.isTrustedLender ? "Trusted Lender" : "Mark trusted"}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
          <div>
            <h2 className="text-sm font-semibold text-ink">Audit log</h2>
            <p className="text-xs text-ink-3 mt-0.5">
              Append-only record of admin actions.
            </p>
          </div>
          {auditLogs && (
            <span className="text-xs text-ink-3 tabular-nums">
              {auditLogs.length}
            </span>
          )}
        </div>
        {auditLogs === undefined ? (
          <div
            role="status"
            aria-busy="true"
            className="divide-y divide-line border-t border-line"
          >
            <span className="sr-only">Loading audit log…</span>
            {[1, 2].map((n) => (
              <div
                key={n}
                className="py-4 flex items-center justify-between gap-4"
              >
                <div className="h-3.5 w-2/3 rounded-full bg-surface animate-pulse" />
                <div className="h-3 w-16 rounded-full bg-surface animate-pulse" />
              </div>
            ))}
          </div>
        ) : auditLogs.length === 0 ? (
          <p className="text-sm text-ink-3 border-t border-line py-6">
            No admin actions recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-line border-t border-line">
            {auditLogs.map((log) => (
              <div
                key={log._id}
                className="py-4 flex flex-wrap items-start justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-medium text-ink">
                    {log.actorDisplayName}
                  </span>{" "}
                  <span className="text-ink-2">
                    {log.action === "admin_remove_tool"
                      ? "removed listing"
                      : "updated trust status"}
                  </span>
                  {log.metadata && (
                    <span className="text-ink-3"> · {log.metadata}</span>
                  )}
                  {log.reason && (
                    <span className="block text-ink-2 italic mt-0.5 text-pretty">
                      Reason: {log.reason}
                    </span>
                  )}
                </div>
                <RelativeTime
                  timestamp={log.createdAt}
                  className="text-ink-3 shrink-0 tabular-nums"
                />
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={removeTarget !== null}
        title="Remove this listing?"
        description={`Remove “${removeTarget?.name ?? ""}” from the catalog? Pending requests will be declined and borrowers notified.${
          removeTarget?.hasApprovedLoan
            ? " Existing active loans are kept so return tracking stays intact."
            : ""
        }`}
        confirmLabel="Remove listing"
        busyLabel="Removing…"
        destructive
        showReasonInput
        busy={removeTarget ? busyIds.has(removeTarget._id) : false}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={(reason) => void executeAdminRemove(reason)}
      />
    </div>
  );
}

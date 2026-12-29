"use client";

import { useMutation, useQuery } from "convex/react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  CATEGORY_LABELS,
  CONDITION_LABELS,
  extractErrorMessage,
  type ToolCategory,
  type ToolCondition,
} from "@/lib/constants";
import { ConfirmDialog } from "./ConfirmDialog";
import { ToolFormModal } from "./ToolFormModal";

export function MyListingsView({
  onToast,
  onOpenCreate,
}: {
  onToast: (message: string, tone?: "success" | "error") => void;
  onOpenCreate: () => void;
}) {
  const tools = useQuery(api.tools.listMine);
  const removeTool = useMutation(api.tools.remove);
  const [editing, setEditing] = useState<{
    _id: Id<"tools">;
    name: string;
    category: ToolCategory;
    condition: ToolCondition;
    description: string;
  } | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<{
    _id: Id<"tools">;
    name: string;
  } | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());

  async function executeRemove() {
    if (!confirmTarget) return;
    const { _id: toolId, name } = confirmTarget;
    setBusyIds((prev) => new Set(prev).add(toolId));
    try {
      const res = await removeTool({ toolId });
      onToast(
        res.autoDeclinedCount > 0
          ? `Removed “${name}” and declined ${res.autoDeclinedCount} pending ${
              res.autoDeclinedCount === 1 ? "request" : "requests"
            }.`
          : `Removed “${name}”.`
      );
      setConfirmTarget(null);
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

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4 mb-6">
        <h1 className="text-2xl font-semibold tracking-[-0.025em] text-ink text-balance">
          My listings
        </h1>
        <p className="text-sm text-ink-3 tabular-nums">
          {tools === undefined
            ? "Loading…"
            : `${tools.length} ${tools.length === 1 ? "tool" : "tools"}`}
        </p>
      </div>

      {tools === undefined ? (
        <div
          role="status"
          aria-busy="true"
          className="divide-y divide-line border-t border-line"
        >
          <span className="sr-only">Loading your listings…</span>
          {[1, 2].map((n) => (
            <div
              key={n}
              className="py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-2 flex-1">
                <div className="h-4 w-48 rounded-full bg-surface animate-pulse" />
                <div className="h-3.5 w-72 max-w-full rounded-full bg-surface animate-pulse" />
                <div className="h-3 w-36 rounded-full bg-surface animate-pulse" />
              </div>
              <div className="flex gap-2">
                <div className="h-9 w-16 rounded-full bg-surface animate-pulse" />
                <div className="h-9 w-20 rounded-full bg-surface animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      ) : tools.length === 0 ? (
        <div className="border-t border-line py-16 text-center">
          <p className="text-[15px] font-medium text-ink text-balance mb-1">
            You haven’t listed any tools yet
          </p>
          <p className="text-sm text-ink-2 text-pretty mb-5">
            Share something gathering dust in your garage or kitchen.
          </p>
          <button
            type="button"
            onClick={onOpenCreate}
            className="min-h-11 inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-ink text-white text-sm font-medium hover:bg-ink-hover transition-[background-color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-ring-focus cursor-pointer"
          >
            <Plus aria-hidden="true" strokeWidth={2} className="size-4" />
            List your first tool
          </button>
        </div>
      ) : (
        <div className="divide-y divide-line border-t border-line">
          {tools.map((tool) => {
            const isBusy = busyIds.has(tool._id);
            return (
              <article
                key={tool._id}
                className="py-5 sm:px-3 sm:-mx-3 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-surface/70 transition-[background-color] duration-150 ease-[var(--ease-out-quart)]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[15px] font-semibold text-ink tracking-[-0.01em] text-balance">
                      {tool.name}
                    </h2>
                    {tool.hasApprovedLoan && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-warn-soft text-warn text-xs font-medium">
                        <span
                          aria-hidden="true"
                          className="size-1.5 rounded-full bg-warn"
                        />
                        Active loan
                      </span>
                    )}
                    {tool.pendingRequestCount > 0 && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-pending-soft text-pending text-xs font-medium tabular-nums">
                        <span
                          aria-hidden="true"
                          className="size-1.5 rounded-full bg-pending"
                        />
                        {tool.pendingRequestCount} pending
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-ink-2 text-pretty mt-1 max-w-2xl">
                    {tool.description}
                  </p>
                  <p className="text-xs text-ink-3 mt-2">
                    {CATEGORY_LABELS[tool.category]} ·{" "}
                    {CONDITION_LABELS[tool.condition]}
                  </p>
                  {tool.hasApprovedLoan && (
                    <p className="text-xs text-warn mt-1.5 text-pretty">
                      Mark the active loan as returned before editing or
                      removing this tool.
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEditing(tool)}
                    disabled={tool.hasApprovedLoan || isBusy}
                    className="min-h-11 sm:min-h-9 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-surface text-xs font-medium text-ink hover:bg-surface-hover transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Pencil
                      aria-hidden="true"
                      strokeWidth={1.75}
                      className="size-3.5"
                    />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmTarget({ _id: tool._id, name: tool.name })
                    }
                    disabled={tool.hasApprovedLoan || isBusy}
                    className="min-h-11 sm:min-h-9 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-surface text-xs font-medium text-danger hover:bg-danger-soft transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Trash2
                      aria-hidden="true"
                      strokeWidth={1.75}
                      className="size-3.5"
                    />
                    Remove
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ToolFormModal
        open={editing !== null}
        editingTool={editing}
        onClose={() => setEditing(null)}
        onSaved={onToast}
      />

      <ConfirmDialog
        open={confirmTarget !== null}
        title="Remove listing?"
        description={`Remove “${confirmTarget?.name ?? ""}” from your listings? Pending borrow requests will be declined and borrowers will be emailed.`}
        confirmLabel="Remove listing"
        busyLabel="Removing…"
        destructive
        busy={confirmTarget ? busyIds.has(confirmTarget._id) : false}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={() => void executeRemove()}
      />
    </div>
  );
}

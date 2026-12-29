"use client";

import { useQuery } from "convex/react";
import { Search, ShieldCheck, X } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  CATEGORY_LABELS,
  CONDITION_LABELS,
  formatDateRange,
  TOOL_CATEGORY_OPTIONS,
  type ToolCategory,
} from "@/lib/constants";
import { BorrowModal, type BorrowableTool } from "./BorrowModal";
import { StatusBadge } from "./StatusBadge";

export function BrowseToolsView({
  onToast,
}: {
  onToast: (message: string, tone?: "success" | "error") => void;
}) {
  const [category, setCategory] = useState<ToolCategory | undefined>(undefined);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [borrowTargetId, setBorrowTargetId] = useState<Id<"tools"> | null>(
    null
  );

  // Filter search client-side to keep typing responsive.
  const tools = useQuery(api.tools.listCatalog, { category });

  const filteredTools = useMemo(() => {
    if (!tools) return undefined;
    const q = deferredSearch.trim().toLowerCase();
    if (!q) return tools;
    return tools.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
    );
  }, [tools, deferredSearch]);

  const liveBorrowTarget: BorrowableTool | null = useMemo(() => {
    if (!borrowTargetId || !tools) return null;
    const found = tools.find((t) => t._id === borrowTargetId);
    if (!found) return null;
    return {
      _id: found._id,
      name: found.name,
      ownerDisplayName: found.owner.displayName,
      bookedRanges: found.bookedRanges,
      availability: found.availability,
    };
  }, [borrowTargetId, tools]);

  const hasActiveFilters = category !== undefined || search.trim() !== "";

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4 mb-6">
        <h1 className="text-2xl font-semibold tracking-[-0.025em] text-ink text-balance">
          Browse
        </h1>
        <p
          aria-live="polite"
          className="text-sm text-ink-3 tabular-nums"
        >
          {filteredTools === undefined
            ? "Loading…"
            : `${filteredTools.length} ${filteredTools.length === 1 ? "tool" : "tools"}`}
        </p>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
        <div
          className="flex flex-wrap gap-1"
          role="group"
          aria-label="Filter tools by category"
        >
          <button
            type="button"
            aria-pressed={category === undefined}
            onClick={() => setCategory(undefined)}
            className={`min-h-11 sm:min-h-8 px-3 py-1 rounded-full text-xs font-medium transition-[background-color,color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer ${
              category === undefined
                ? "bg-ink text-white"
                : "text-ink-2 hover:text-ink hover:bg-surface"
            }`}
          >
            All
          </button>
          {TOOL_CATEGORY_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={category === opt.value}
              onClick={() => setCategory(opt.value)}
              className={`min-h-11 sm:min-h-8 px-3 py-1 rounded-full text-xs font-medium transition-[background-color,color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer ${
                category === opt.value
                  ? "bg-ink text-white"
                  : "text-ink-2 hover:text-ink hover:bg-surface"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-60 shrink-0">
          <Search
            aria-hidden="true"
            strokeWidth={1.75}
            className="size-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            type="search"
            name="q"
            autoComplete="off"
            aria-label="Search tools"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tools…"
            className="w-full min-h-11 sm:min-h-9 pl-9 pr-9 py-1.5 rounded-full bg-surface border border-transparent text-sm text-ink placeholder:text-ink-3 transition-[background-color,border-color,box-shadow] duration-150 ease-[var(--ease-out-quart)] focus:outline-none focus:bg-canvas focus:border-line-strong focus:ring-2 focus:ring-ring-focus/15"
          />
          {search.length > 0 && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Clear search"
              className="absolute right-0.5 top-1/2 -translate-y-1/2 min-h-9 min-w-9 flex items-center justify-center rounded-full text-ink-3 hover:text-ink hover:bg-surface-hover transition-[background-color,color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer"
            >
              <X aria-hidden="true" strokeWidth={1.75} className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      {filteredTools === undefined ? (
        <div
          role="status"
          aria-busy="true"
          className="divide-y divide-line border-t border-line"
        >
          <span className="sr-only">Loading tools…</span>
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-2.5 flex-1">
                <div className="flex items-center gap-2.5">
                  <div className="h-4 w-44 rounded-full bg-surface animate-pulse" />
                  <div className="h-5 w-20 rounded-full bg-surface animate-pulse" />
                </div>
                <div className="h-3.5 w-80 max-w-full rounded-full bg-surface animate-pulse" />
                <div className="h-3 w-48 rounded-full bg-surface animate-pulse" />
              </div>
              <div className="h-9 w-24 rounded-full bg-surface animate-pulse shrink-0" />
            </div>
          ))}
        </div>
      ) : filteredTools.length === 0 ? (
        <div className="border-t border-line py-16 text-center">
          <p className="text-[15px] font-medium text-ink text-balance mb-1">
            {hasActiveFilters
              ? "No tools match your filters"
              : "No tools listed yet"}
          </p>
          <p className="text-sm text-ink-2 text-pretty mb-5">
            {hasActiveFilters
              ? "Clear your search or category filter to see everything available."
              : "Be the first on your block to share a tool."}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setCategory(undefined);
                setSearch("");
              }}
              className="min-h-11 sm:min-h-9 px-4 py-2 rounded-full bg-surface text-xs font-medium text-ink hover:bg-surface-hover transition-[background-color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-line border-t border-line">
          {filteredTools.map((tool) => (
            <article
              key={tool._id}
              className="py-5 sm:px-3 sm:-mx-3 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-surface/70 transition-[background-color] duration-150 ease-[var(--ease-out-quart)]"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-[15px] font-semibold text-ink tracking-[-0.01em] leading-snug">
                    {tool.name}
                  </h2>
                  <StatusBadge variant={tool.availability} />
                </div>

                <p className="text-sm text-ink-2 leading-relaxed text-pretty line-clamp-2 mt-1 max-w-2xl">
                  {tool.description}
                </p>

                <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-ink-3">
                  <span>{CATEGORY_LABELS[tool.category]}</span>
                  <span aria-hidden="true">·</span>
                  <span>{CONDITION_LABELS[tool.condition]}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-ink-2">
                    {tool.owner.displayName}
                    {tool.owner.isTrustedLender && (
                      <span
                        title="Verified Trusted Lender"
                        className="inline-flex items-center gap-0.5 text-ok font-medium ml-0.5"
                      >
                        <ShieldCheck
                          aria-hidden="true"
                          strokeWidth={1.75}
                          className="size-3.5 shrink-0"
                        />
                        Trusted
                      </span>
                    )}
                  </span>
                  {tool.bookedRanges.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-surface text-ink-2 tabular-nums">
                      {tool.availability === "available"
                        ? "Upcoming "
                        : "Booked "}
                      {formatDateRange(
                        tool.bookedRanges[0].startDate,
                        tool.bookedRanges[0].endDate
                      )}
                      {tool.bookedRanges.length > 1
                        ? ` (+${tool.bookedRanges.length - 1})`
                        : ""}
                    </span>
                  )}
                </div>
              </div>

              <div className="shrink-0">
                {tool.isOwnTool ? (
                  <span className="text-xs font-medium text-ink-3 whitespace-nowrap">
                    Your listing
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setBorrowTargetId(tool._id)}
                    disabled={tool.availability === "overdue"}
                    className="min-h-11 sm:min-h-9 px-4 py-1.5 rounded-full bg-surface text-ink text-xs font-medium hover:bg-ink hover:text-white transition-[background-color,color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100 disabled:hover:bg-surface disabled:hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    {tool.availability === "overdue"
                      ? "Unavailable"
                      : tool.availability === "on_loan"
                        ? "Book dates"
                        : "Borrow"}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <BorrowModal
        tool={liveBorrowTarget}
        onClose={() => setBorrowTargetId(null)}
        onRequested={onToast}
      />
    </div>
  );
}

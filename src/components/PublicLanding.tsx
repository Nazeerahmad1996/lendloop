"use client";

import { SignInButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { Lock, Wrench } from "lucide-react";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import {
  CATEGORY_LABELS,
  TOOL_CATEGORY_OPTIONS,
  type ToolCategory,
} from "@/lib/constants";

export function PublicLanding({ authLoading }: { authLoading: boolean }) {
  const tools = useQuery(api.tools.listPublicAvailable);
  const [selectedCategory, setSelectedCategory] = useState<
    ToolCategory | "all"
  >("all");

  const filtered = (tools ?? []).filter(
    (t) => selectedCategory === "all" || t.category === selectedCategory
  );

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-toast)] focus:px-4 focus:py-2 focus:rounded-full focus:bg-ink focus:text-white focus:text-sm focus:font-medium focus:outline-none focus:ring-2 focus:ring-ring-focus"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-[var(--z-sticky)] bg-canvas/90 backdrop-blur-md border-b border-line">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="size-7 rounded-lg bg-ink text-white flex items-center justify-center shrink-0">
              <Wrench
                aria-hidden="true"
                strokeWidth={1.75}
                className="size-3.5"
              />
            </div>
            <span
              translate="no"
              className="text-[15px] font-semibold tracking-[-0.02em] text-ink"
            >
              LendLoop
            </span>
          </div>

          <SignInButton mode="modal">
            <button
              type="button"
              disabled={authLoading}
              className="min-h-11 sm:min-h-9 px-4 py-2 rounded-full bg-ink text-white text-sm font-medium hover:bg-ink-hover transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.98] disabled:opacity-60 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              Sign in
            </button>
          </SignInButton>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="max-w-4xl mx-auto px-4 sm:px-6 pb-20 focus:outline-none"
      >
        <section className="pt-16 pb-14 sm:pt-24 sm:pb-16 max-w-2xl">
          <h1 className="text-4xl sm:text-[54px] font-semibold tracking-[-0.035em] leading-[1.06] text-ink text-balance mb-5">
            Borrow what you need.
            <br />
            Lend what you don’t.
          </h1>
          <p className="text-base sm:text-lg text-ink-2 leading-relaxed text-pretty max-w-lg mb-8">
            Share tools on your block. Email updates handle requests, approvals,
            and return reminders.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <SignInButton mode="modal">
              <button
                type="button"
                disabled={authLoading}
                className="min-h-11 px-6 py-2.5 rounded-full bg-ink text-white text-sm font-medium hover:bg-ink-hover transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.98] disabled:opacity-60 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed"
              >
                Sign in to lend or borrow
              </button>
            </SignInButton>
            {tools !== undefined && (
              <span className="inline-flex items-center gap-2 text-sm text-ink-2 tabular-nums">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full bg-ok"
                />
                {tools.length} {tools.length === 1 ? "tool" : "tools"} available
                now
              </span>
            )}
          </div>
        </section>

        <section>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
            <h2 className="text-sm font-medium text-ink-2">Available nearby</h2>
            <div
              className="flex flex-wrap gap-1"
              role="group"
              aria-label="Filter by category"
            >
              <button
                type="button"
                aria-pressed={selectedCategory === "all"}
                onClick={() => setSelectedCategory("all")}
                className={`min-h-11 sm:min-h-8 px-3 py-1 rounded-full text-xs font-medium transition-[background-color,color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer ${
                  selectedCategory === "all"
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
                  aria-pressed={selectedCategory === opt.value}
                  onClick={() => setSelectedCategory(opt.value)}
                  className={`min-h-11 sm:min-h-8 px-3 py-1 rounded-full text-xs font-medium transition-[background-color,color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer ${
                    selectedCategory === opt.value
                      ? "bg-ink text-white"
                      : "text-ink-2 hover:text-ink hover:bg-surface"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {tools === undefined ? (
            <div
              role="status"
              aria-busy="true"
              className="divide-y divide-line border-t border-b border-line"
            >
              <span className="sr-only">Checking available tools…</span>
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="py-4 flex items-center justify-between gap-4"
                >
                  <div className="h-4 w-48 rounded-full bg-surface animate-pulse" />
                  <div className="h-6 w-24 rounded-full bg-surface animate-pulse" />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="border-t border-b border-line py-14 text-center">
              <p className="text-[15px] font-medium text-ink text-balance mb-1">
                No available tools in this category right now
              </p>
              <p className="text-sm text-ink-2 text-pretty mb-5">
                Sign in to see all listings or share one of your own.
              </p>
              {selectedCategory !== "all" && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory("all")}
                  className="min-h-11 sm:min-h-9 px-4 py-2 rounded-full bg-surface text-xs font-medium text-ink hover:bg-surface-hover transition-[background-color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer"
                >
                  Show all categories
                </button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-line border-t border-b border-line">
              {filtered.map((tool) => (
                <li
                  key={tool._id}
                  className="py-4 flex items-center justify-between gap-4"
                >
                  <span className="text-[15px] font-medium text-ink leading-snug truncate">
                    {tool.name}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-surface text-xs font-medium text-ink-2 whitespace-nowrap shrink-0">
                    {CATEGORY_LABELS[tool.category as ToolCategory] ??
                      tool.category}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <p className="mt-6 flex items-center gap-2 text-xs text-ink-3 text-pretty">
            <Lock
              aria-hidden="true"
              strokeWidth={1.75}
              className="size-3.5 shrink-0"
            />
            Only tool names and categories are public. Sign in to see condition,
            open dates, and borrow from neighbors.
          </p>
        </section>
      </main>
    </div>
  );
}

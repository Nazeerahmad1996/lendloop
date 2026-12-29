"use client";

import { UserButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { AlertCircle, CheckCircle2, Plus, Wrench, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@convex/_generated/api";
import { AdminView } from "./AdminView";
import { BrowseToolsView } from "./BrowseToolsView";
import { IncomingRequestsView } from "./IncomingRequestsView";
import { MyListingsView } from "./MyListingsView";
import { MyRequestsView } from "./MyRequestsView";
import { ToolFormModal } from "./ToolFormModal";
import type { SyncedUser } from "./UserSyncGate";

type Tab = "browse" | "my_listings" | "my_requests" | "incoming" | "admin";

const VALID_TABS = new Set<Tab>([
  "browse",
  "my_listings",
  "my_requests",
  "incoming",
  "admin",
]);

interface ToastState {
  id: number;
  message: string;
  tone: "success" | "error";
}

const TOAST_EXIT_MS = 150;

export function Dashboard({ me }: { me: SyncedUser }) {
  const [tab, setTab] = useState<Tab>("browse");
  const [createOpen, setCreateOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [toastClosing, setToastClosing] = useState(false);

  const toastIdRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const remainingMsRef = useRef(4500);
  const startedAtRef = useRef<number | null>(null);
  const pausedRef = useRef(false);

  // Sync initial tab from ?tab= after mount.
  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get(
      "tab"
    ) as Tab | null;
    if (param && VALID_TABS.has(param)) {
      if (param === "admin" && me.role !== "admin") return;
      setTab(param);
    }
  }, [me.role]);

  const selectTab = useCallback((next: Tab) => {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "browse") {
      url.searchParams.delete("tab");
    } else {
      url.searchParams.set("tab", next);
    }
    window.history.replaceState(null, "", url.toString());
  }, []);

  // Leave Admin tab if the role is revoked mid-session.
  const activeTab: Tab = tab === "admin" && me.role !== "admin" ? "browse" : tab;

  const incoming = useQuery(api.loans.listIncomingRequests);
  const pendingCount = (incoming ?? []).filter(
    (r) => r.status === "pending" || r.isOverdue
  ).length;

  const clearTimers = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    startedAtRef.current = null;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      setToast(null);
      setToastClosing(false);
      return;
    }
    setToastClosing(true);
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
    }
    exitTimerRef.current = window.setTimeout(() => {
      setToast(null);
      setToastClosing(false);
      exitTimerRef.current = null;
    }, TOAST_EXIT_MS);
  }, []);

  const startToastTimer = useCallback(
    (ms: number) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      remainingMsRef.current = ms;
      startedAtRef.current = Date.now();
      toastTimerRef.current = window.setTimeout(() => {
        toastTimerRef.current = null;
        dismissToast();
      }, ms);
    },
    [dismissToast]
  );

  const pauseToastTimer = useCallback(() => {
    if (pausedRef.current || startedAtRef.current === null) return;
    pausedRef.current = true;
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    const elapsed = Date.now() - startedAtRef.current;
    remainingMsRef.current = Math.max(1200, remainingMsRef.current - elapsed);
    startedAtRef.current = null;
  }, []);

  const resumeToastTimer = useCallback(() => {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    if (!toast || toastClosing) return;
    startToastTimer(Math.max(1200, remainingMsRef.current));
  }, [startToastTimer, toast, toastClosing]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        pauseToastTimer();
      } else {
        resumeToastTimer();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      clearTimers();
    };
  }, [clearTimers, pauseToastTimer, resumeToastTimer]);

  const showToast = useCallback(
    (message: string, tone: "success" | "error" = "success") => {
      clearTimers();
      pausedRef.current = false;
      setToastClosing(false);
      toastIdRef.current += 1;
      setToast({ id: toastIdRef.current, message, tone });
      startToastTimer(tone === "error" ? 8000 : 4500);
    },
    [clearTimers, startToastTimer]
  );

  const tabs: Array<{ id: Tab; label: string; badge?: number }> = [
    { id: "browse", label: "Browse" },
    { id: "my_listings", label: "My listings" },
    { id: "my_requests", label: "My requests" },
    {
      id: "incoming",
      label: "Incoming",
      badge: pendingCount > 0 ? pendingCount : undefined,
    },
    ...(me.role === "admin" ? [{ id: "admin" as const, label: "Admin" }] : []),
  ];

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-toast)] focus:px-4 focus:py-2 focus:rounded-full focus:bg-ink focus:text-white focus:text-sm focus:font-medium focus:outline-none focus:ring-2 focus:ring-ring-focus"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-[var(--z-sticky)] bg-canvas/90 backdrop-blur-md border-b border-line">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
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
            {me.role === "admin" && (
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full bg-surface text-ink-2 text-[11px] font-medium">
                Admin
              </span>
            )}
            {me.isTrustedLender && (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-ok-soft text-ok text-[11px] font-medium">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-ok" />
                Trusted
              </span>
            )}
          </div>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-0.5 bg-surface p-1 rounded-full"
          >
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-current={activeTab === t.id ? "page" : undefined}
                onClick={() => selectTab(t.id)}
                className={`px-3.5 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 ease-[var(--ease-out-quart)] cursor-pointer flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus ${
                  activeTab === t.id
                    ? "bg-canvas text-ink shadow-[0_1px_2px_rgba(17,17,19,0.08)]"
                    : "text-ink-2 hover:text-ink"
                }`}
              >
                {t.label}
                {t.badge !== undefined && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-ink text-white leading-none tabular-nums">
                    {t.badge}
                    <span className="sr-only"> items need action</span>
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                dismissToast();
                setCreateOpen(true);
              }}
              className="min-h-11 sm:min-h-9 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-ink text-white text-sm font-medium hover:bg-ink-hover transition-[background-color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-ring-focus cursor-pointer whitespace-nowrap"
            >
              <Plus aria-hidden="true" strokeWidth={2} className="size-4" />
              <span className="sm:hidden">List</span>
              <span className="hidden sm:inline">List tool</span>
            </button>
            <UserButton />
          </div>
        </div>

        <div className="relative md:hidden border-t border-line">
          <nav
            aria-label="Mobile navigation"
            className="pl-4 pr-12 py-2 flex gap-1 overflow-x-auto"
          >
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-current={activeTab === t.id ? "page" : undefined}
                onClick={() => selectTab(t.id)}
                className={`min-h-11 px-3 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-[background-color,color] duration-150 ease-[var(--ease-out-quart)] cursor-pointer flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus ${
                  activeTab === t.id
                    ? "bg-ink text-white"
                    : "text-ink-2 hover:bg-surface hover:text-ink"
                }`}
              >
                {t.label}
                {t.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold leading-none tabular-nums ${
                      activeTab === t.id
                        ? "bg-white text-ink"
                        : "bg-ink text-white"
                    }`}
                  >
                    {t.badge}
                    <span className="sr-only"> items need action</span>
                  </span>
                )}
              </button>
            ))}
          </nav>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-canvas via-canvas/85 to-transparent"
          />
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="max-w-4xl mx-auto px-4 sm:px-6 py-10 focus:outline-none"
      >
        {activeTab === "browse" && <BrowseToolsView onToast={showToast} />}
        {activeTab === "my_listings" && (
          <MyListingsView
            onToast={showToast}
            onOpenCreate={() => setCreateOpen(true)}
          />
        )}
        {activeTab === "my_requests" && (
          <MyRequestsView onBrowse={() => selectTab("browse")} />
        )}
        {activeTab === "incoming" && (
          <IncomingRequestsView onToast={showToast} />
        )}
        {activeTab === "admin" && me.role === "admin" && (
          <AdminView onToast={showToast} />
        )}
      </main>

      <ToolFormModal
        open={createOpen}
        editingTool={null}
        onClose={() => setCreateOpen(false)}
        onSaved={showToast}
      />

      <div
        aria-live="polite"
        aria-atomic="true"
        className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 right-4 sm:left-auto sm:right-6 sm:max-w-sm z-[var(--z-toast)] pointer-events-none"
      >
        {toast && (
          <div
            key={toast.id}
            data-state={toastClosing ? "closing" : "open"}
            role={toast.tone === "error" ? "alert" : "status"}
            onPointerEnter={pauseToastTimer}
            onPointerLeave={resumeToastTimer}
            onFocus={pauseToastTimer}
            onBlur={resumeToastTimer}
            className={`ll-toast pointer-events-auto flex items-center gap-2.5 pl-4 pr-2 py-2.5 rounded-2xl text-sm shadow-[0_16px_36px_-10px_rgba(17,17,19,0.28)] ${
              toast.tone === "error"
                ? "bg-danger-soft text-danger shadow-[0_16px_36px_-10px_rgba(190,18,60,0.22),0_0_0_1px_rgba(190,18,60,0.2)]"
                : "bg-ink text-white"
            }`}
          >
            {toast.tone === "error" ? (
              <AlertCircle
                aria-hidden="true"
                strokeWidth={1.75}
                className="size-4 text-danger shrink-0"
              />
            ) : (
              <CheckCircle2
                aria-hidden="true"
                strokeWidth={1.75}
                className="size-4 text-[#6EE7B7] shrink-0"
              />
            )}
            <span className="flex-1 text-pretty">{toast.message}</span>
            <button
              type="button"
              onClick={dismissToast}
              aria-label="Dismiss notification"
              className={`min-h-11 min-w-11 -my-1.5 flex items-center justify-center rounded-full transition-[background-color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 cursor-pointer shrink-0 ${
                toast.tone === "error"
                  ? "hover:bg-danger/10 focus-visible:ring-danger/50"
                  : "hover:bg-white/10 focus-visible:ring-white/60"
              }`}
            >
              <X aria-hidden="true" strokeWidth={1.75} className="size-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

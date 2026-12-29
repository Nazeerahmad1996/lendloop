"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const FIELD_SELECTOR =
  "[data-autofocus], input:not([disabled]), select:not([disabled]), textarea:not([disabled])";

const EXIT_DURATION_MS = 140;

export function Modal({
  open,
  busy = false,
  labelledBy,
  describedBy,
  onClose,
  children,
}: {
  open: boolean;
  busy?: boolean;
  labelledBy: string;
  describedBy?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const exitTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);
  onCloseRef.current = onClose;
  busyRef.current = busy;

  useEffect(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }

    if (open) {
      setRendered(true);
      setClosing(false);
      return;
    }

    if (!rendered) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced) {
      setRendered(false);
      setClosing(false);
      return;
    }

    setClosing(true);
    exitTimerRef.current = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
      exitTimerRef.current = null;
    }, EXIT_DURATION_MS);

    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, [open, rendered]);

  useEffect(() => {
    if (!open) return;
    const prevActive = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const panel = panelRef.current;
    if (panel) {
      const preferred = panel.querySelector<HTMLElement>(FIELD_SELECTOR);
      (preferred ?? panel).focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (!busyRef.current) onCloseRef.current();
        return;
      }
      if (e.key === "Tab" && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        );
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      if (prevActive && prevActive.isConnected) {
        prevActive.focus();
      } else {
        document.getElementById("main-content")?.focus();
      }
    };
  }, [open]);

  if (!rendered) return null;

  return (
    <div
      data-state={closing ? "closing" : "open"}
      className="ll-modal-backdrop fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-ink/30 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        data-state={closing ? "closing" : "open"}
        className="ll-modal-panel w-full max-w-[440px] max-h-[90dvh] overflow-y-auto overscroll-contain bg-canvas rounded-2xl p-6 shadow-[0_24px_48px_-12px_rgba(17,17,19,0.16),0_0_0_1px_rgba(17,17,19,0.06)] focus:outline-none"
      >
        {children}
      </div>
    </div>
  );
}

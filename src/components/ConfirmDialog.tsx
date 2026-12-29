"use client";

import { Loader2, X } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { Modal } from "./Modal";

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  busyLabel = "Working…",
  destructive = false,
  showReasonInput = false,
  reasonLabel = "Reason (optional — saved to audit log)",
  busy = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  busyLabel?: string;
  destructive?: boolean;
  showReasonInput?: boolean;
  reasonLabel?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const titleId = useId();
  const descId = useId();
  const reasonId = useId();
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    onConfirm(reason.trim());
  }

  return (
    <Modal
      open={open}
      busy={busy}
      labelledBy={titleId}
      describedBy={descId}
      onClose={onCancel}
    >
      <div className="flex items-start justify-between gap-4 mb-2">
        <h2
          id={titleId}
          className="text-[17px] font-semibold tracking-[-0.02em] text-ink text-balance"
        >
          {title}
        </h2>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          aria-label="Close dialog"
          className="min-h-11 min-w-11 -mr-2.5 -mt-2.5 flex items-center justify-center rounded-full text-ink-3 hover:bg-surface hover:text-ink transition-[background-color,color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.94] disabled:opacity-55 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed"
        >
          <X aria-hidden="true" strokeWidth={1.75} className="size-4" />
        </button>
      </div>
      <p
        id={descId}
        className="text-sm text-ink-2 leading-relaxed text-pretty mb-5"
      >
        {description}
      </p>

      <form onSubmit={handleSubmit} className="space-y-5">
        {showReasonInput && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor={reasonId}
                className="text-xs font-medium text-ink"
              >
                {reasonLabel}
              </label>
              <span className="text-[11px] text-ink-3 tabular-nums">
                {reason.length}/240
              </span>
            </div>
            <textarea
              id={reasonId}
              name="reason"
              maxLength={240}
              rows={2}
              disabled={busy}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Duplicate listing or safety recall…"
              className="w-full px-3.5 py-2.5 rounded-xl bg-surface border border-transparent text-sm text-ink placeholder:text-ink-3 transition-[background-color,border-color,box-shadow] duration-150 ease-[var(--ease-out-quart)] focus:outline-none focus:bg-canvas focus:border-line-strong focus:ring-2 focus:ring-ring-focus/15 disabled:opacity-60 disabled:cursor-not-allowed"
            />
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-h-11 sm:min-h-9 px-4 py-2 rounded-full bg-surface text-sm font-medium text-ink hover:bg-surface-hover transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.98] disabled:opacity-55 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            aria-busy={busy || undefined}
            className={`min-h-11 sm:min-h-9 inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-full text-white text-sm font-medium transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.98] disabled:opacity-55 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 cursor-pointer disabled:cursor-not-allowed ${
              destructive
                ? "bg-danger hover:bg-[#9F1239] focus-visible:ring-danger"
                : "bg-ink hover:bg-ink-hover focus-visible:ring-ring-focus"
            }`}
          >
            {busy && (
              <Loader2
                aria-hidden="true"
                strokeWidth={2}
                className="size-3.5 ll-spinner"
              />
            )}
            {busy ? busyLabel : confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}

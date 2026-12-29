"use client";

import { useMutation } from "convex/react";
import { Calendar, Loader2, X } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  computeDurationDays,
  extractErrorMessage,
  findEarliestAvailableDate,
  formatDateRange,
  formatDateRangeWithDuration,
  getLocalTodayString,
  rangesOverlap,
} from "@/lib/constants";
import { Modal } from "./Modal";

export interface BorrowableTool {
  _id: Id<"tools">;
  name: string;
  ownerDisplayName: string;
  bookedRanges: Array<{ startDate: string; endDate: string }>;
  availability: "available" | "on_loan" | "overdue";
}

export function BorrowModal({
  tool,
  onClose,
  onRequested,
}: {
  tool: BorrowableTool | null;
  onClose: () => void;
  onRequested: (message: string, tone?: "success" | "error") => void;
}) {
  const createRequest = useMutation(api.loans.createRequest);
  const localToday = getLocalTodayString();

  // Keep tool details rendered during close transition.
  const [lastTool, setLastTool] = useState<BorrowableTool | null>(tool);
  const activeTool = tool ?? lastTool;

  const titleId = useId();
  const startId = useId();
  const endId = useId();
  const noteId = useId();

  const [startDate, setStartDate] = useState(localToday);
  const [endDate, setEndDate] = useState(localToday);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bookedRangesRef = useRef(tool?.bookedRanges ?? []);
  bookedRangesRef.current = tool?.bookedRanges ?? [];

  const toolId = tool?._id ?? null;
  useEffect(() => {
    if (tool) setLastTool(tool);
  }, [tool]);

  useEffect(() => {
    if (!toolId) return;
    const today = getLocalTodayString();
    const openStart = findEarliestAvailableDate(today, bookedRangesRef.current);
    setStartDate(openStart);
    setEndDate(openStart);
    setNote("");
    setError(null);
  }, [toolId]);

  const duration = computeDurationDays(startDate, endDate);
  const overlappingRange =
    activeTool?.bookedRanges.find((r) =>
      rangesOverlap(startDate, endDate, r.startDate, r.endDate)
    ) ?? null;

  let inlineValidation: string | null = null;
  if (activeTool?.availability === "overdue") {
    inlineValidation =
      "This tool is overdue from a previous loan and isn’t available to borrow yet.";
  } else if (startDate < localToday) {
    inlineValidation = "Start date cannot be in the past.";
  } else if (duration <= 0) {
    inlineValidation = "End date must be on or after the start date.";
  } else if (duration > 60) {
    inlineValidation = "Borrow requests cannot exceed 60 days.";
  } else if (overlappingRange) {
    inlineValidation = `These dates overlap an approved loan (${formatDateRange(
      overlappingRange.startDate,
      overlappingRange.endDate
    )}).`;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!tool || inlineValidation) return;
    setSubmitting(true);
    setError(null);
    try {
      await createRequest({
        toolId: tool._id,
        startDate,
        endDate,
        clientToday: getLocalTodayString(),
        note: note.trim() || undefined,
      });
      onRequested(`Request sent for “${tool.name}”.`);
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={tool !== null}
      busy={submitting}
      labelledBy={titleId}
      onClose={onClose}
    >
      {activeTool && (
        <>
          <div className="flex items-start justify-between gap-4 mb-5">
            <div>
              <h2
                id={titleId}
                className="text-[17px] font-semibold tracking-[-0.02em] text-ink text-balance"
              >
                Request to borrow
              </h2>
              <p className="text-xs text-ink-2 mt-0.5 text-pretty">
                {activeTool.name} · listed by {activeTool.ownerDisplayName}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label="Close modal"
              className="min-h-11 min-w-11 -mr-2.5 -mt-2.5 flex items-center justify-center rounded-full text-ink-3 hover:bg-surface hover:text-ink transition-[background-color,color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.94] disabled:opacity-55 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed"
            >
              <X aria-hidden="true" strokeWidth={1.75} className="size-4" />
            </button>
          </div>

          {activeTool.bookedRanges.length > 0 && (
            <div className="mb-4 rounded-xl bg-surface p-3.5">
              <p className="text-xs font-medium text-ink flex items-center gap-1.5 mb-1.5">
                <Calendar
                  aria-hidden="true"
                  strokeWidth={1.75}
                  className="size-3.5 text-ink-3 shrink-0"
                />
                Already booked
              </p>
              <ul className="space-y-1 text-xs text-ink-2 tabular-nums">
                {activeTool.bookedRanges.map((r) => (
                  <li key={`${r.startDate}-${r.endDate}`}>
                    {formatDateRangeWithDuration(r.startDate, r.endDate)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor={startId}
                  className="block text-xs font-medium text-ink mb-1.5"
                >
                  Start date
                </label>
                <input
                  id={startId}
                  name="startDate"
                  type="date"
                  required
                  disabled={submitting}
                  min={localToday}
                  value={startDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    setStartDate(val);
                    if (endDate < val) setEndDate(val);
                  }}
                  className="w-full min-h-11 sm:min-h-10 px-3 py-2 rounded-xl bg-surface border border-transparent text-xs sm:text-sm text-ink tabular-nums transition-[background-color,border-color,box-shadow] duration-150 ease-[var(--ease-out-quart)] focus:outline-none focus:bg-canvas focus:border-line-strong focus:ring-2 focus:ring-ring-focus/15 disabled:opacity-60 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <label
                  htmlFor={endId}
                  className="block text-xs font-medium text-ink mb-1.5"
                >
                  End date
                </label>
                <input
                  id={endId}
                  name="endDate"
                  type="date"
                  required
                  disabled={submitting}
                  min={startDate || localToday}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full min-h-11 sm:min-h-10 px-3 py-2 rounded-xl bg-surface border border-transparent text-xs sm:text-sm text-ink tabular-nums transition-[background-color,border-color,box-shadow] duration-150 ease-[var(--ease-out-quart)] focus:outline-none focus:bg-canvas focus:border-line-strong focus:ring-2 focus:ring-ring-focus/15 disabled:opacity-60 disabled:cursor-not-allowed"
                />
              </div>
            </div>

            {duration > 0 && (
              <p className="text-xs text-ink-3 tabular-nums">
                Duration:{" "}
                <span className="font-medium text-ink">
                  {duration} {duration === 1 ? "day" : "days"}
                </span>{" "}
                (max 60 days)
              </p>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor={noteId}
                  className="text-xs font-medium text-ink"
                >
                  Note for lender (optional)
                </label>
                <span className="text-[11px] text-ink-3 tabular-nums">
                  {note.length}/300
                </span>
              </div>
              <textarea
                id={noteId}
                name="note"
                maxLength={300}
                rows={2}
                disabled={submitting}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g., Hanging shelves this weekend; can pick up Friday evening…"
                className="w-full px-3.5 py-2.5 rounded-xl bg-surface border border-transparent text-sm text-ink placeholder:text-ink-3 transition-[background-color,border-color,box-shadow] duration-150 ease-[var(--ease-out-quart)] focus:outline-none focus:bg-canvas focus:border-line-strong focus:ring-2 focus:ring-ring-focus/15 disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>

            {(inlineValidation || error) && (
              <p
                role="alert"
                className="ll-inline-alert text-xs text-danger bg-danger-soft rounded-xl px-3.5 py-2.5 text-pretty"
              >
                {error ?? inlineValidation}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="min-h-11 sm:min-h-9 px-4 py-2 rounded-full bg-surface text-sm font-medium text-ink hover:bg-surface-hover transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.98] disabled:opacity-55 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || Boolean(inlineValidation)}
                aria-busy={submitting || undefined}
                className="min-h-11 sm:min-h-9 inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-full bg-ink text-white text-sm font-medium hover:bg-ink-hover transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.98] disabled:opacity-55 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed"
              >
                {submitting && (
                  <Loader2
                    aria-hidden="true"
                    strokeWidth={2}
                    className="size-3.5 ll-spinner"
                  />
                )}
                {submitting ? "Sending…" : "Send request"}
              </button>
            </div>
          </form>
        </>
      )}
    </Modal>
  );
}

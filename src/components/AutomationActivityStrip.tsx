"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Mail,
} from "lucide-react";
import { useId, useState } from "react";
import { RelativeTime } from "./RelativeTime";

export interface ActivityEventItem {
  _id: string;
  eventType: string;
  status: "queued" | "accepted" | "claimed" | "delivered" | "failed";
  summary: string;
  lastError?: string;
  createdAt: number;
  deliveredAt?: number;
}

function EventIcon({ status }: { status: ActivityEventItem["status"] }) {
  switch (status) {
    case "delivered":
      return (
        <CheckCircle2
          aria-hidden="true"
          strokeWidth={1.75}
          className="size-3.5 text-ok shrink-0"
        />
      );
    case "failed":
      return (
        <AlertTriangle
          aria-hidden="true"
          strokeWidth={1.75}
          className="size-3.5 text-warn shrink-0"
        />
      );
    case "queued":
    case "accepted":
    case "claimed":
    default:
      return (
        <Clock
          aria-hidden="true"
          strokeWidth={1.75}
          className="size-3.5 text-pending shrink-0"
        />
      );
  }
}

export function AutomationActivityStrip({
  events,
}: {
  events: ActivityEventItem[];
}) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();

  if (!events || events.length === 0) {
    return (
      <div className="mt-3 flex items-center gap-1.5 text-xs text-ink-3">
        <Mail aria-hidden="true" strokeWidth={1.75} className="size-3.5 shrink-0" />
        No email updates yet
      </div>
    );
  }

  const latest = events[0];
  const latestTime = latest.deliveredAt ?? latest.createdAt;
  const isFailed = latest.status === "failed";
  const hasMultiple = events.length > 1;
  const toneClass = isFailed
    ? "bg-warn-soft text-warn"
    : "bg-surface text-ink-2";

  return (
    <div className="mt-3">
      {hasMultiple ? (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={() => setExpanded((v) => !v)}
          className={`w-full min-h-11 sm:min-h-8 flex items-center justify-between gap-3 text-left text-xs rounded-xl px-3 py-2 transition-[background-color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer ${toneClass} ${
            isFailed ? "hover:bg-[#FEF3C7]" : "hover:bg-surface-hover"
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <EventIcon status={latest.status} />
            <span className="font-medium text-ink truncate">{latest.summary}</span>
            <span className="shrink-0 text-ink-3 tabular-nums">
              <RelativeTime timestamp={latestTime} />
            </span>
          </span>
          <span className="shrink-0 flex items-center gap-1 text-xs text-ink-3 tabular-nums">
            {events.length} updates
            <ChevronDown
              aria-hidden="true"
              strokeWidth={1.75}
              className={`size-3.5 transition-transform duration-200 ease-[var(--ease-out-quart)] ${
                expanded ? "rotate-180" : ""
              }`}
            />
          </span>
        </button>
      ) : (
        <div
          className={`w-full flex items-center gap-2 text-xs rounded-xl px-3 py-2 ${toneClass}`}
        >
          <EventIcon status={latest.status} />
          <span className="font-medium text-ink truncate">{latest.summary}</span>
          <span className="shrink-0 text-ink-3 tabular-nums">
            <RelativeTime timestamp={latestTime} />
          </span>
        </div>
      )}

      {isFailed && latest.lastError && (!hasMultiple || !expanded) && (
        <p className="mt-1.5 px-3 text-xs text-warn text-pretty">
          {latest.lastError}
        </p>
      )}

      {hasMultiple && (
        <div
          id={panelId}
          data-open={expanded}
          aria-hidden={!expanded}
          inert={!expanded || undefined}
          className="ll-disclosure"
        >
          <div className="ll-disclosure-inner">
            <ul className="mt-2.5 space-y-2 pl-3 border-l border-line ml-3 text-xs text-ink-2">
              {events.map((ev) => (
                <li
                  key={ev._id}
                  className="flex items-start justify-between gap-3"
                >
                  <span className="flex items-start gap-2 min-w-0">
                    <EventIcon status={ev.status} />
                    <span className="min-w-0">
                      <span className="text-ink">{ev.summary}</span>
                      {ev.status === "failed" && ev.lastError && (
                        <span className="block text-xs text-warn mt-0.5 text-pretty">
                          {ev.lastError}
                        </span>
                      )}
                    </span>
                  </span>
                  <RelativeTime
                    timestamp={ev.deliveredAt ?? ev.createdAt}
                    className="shrink-0 text-ink-3 tabular-nums"
                  />
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

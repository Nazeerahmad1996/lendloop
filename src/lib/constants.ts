export const CATEGORY_LABELS = {
  power_tools: "Power Tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  hand_tools: "Hand Tools",
  automotive: "Automotive",
  other: "Other",
} as const;

export type ToolCategory = keyof typeof CATEGORY_LABELS;

export const TOOL_CATEGORY_OPTIONS = (
  Object.entries(CATEGORY_LABELS) as Array<[ToolCategory, string]>
).map(([value, label]) => ({ value, label }));

export const CONDITION_LABELS = {
  like_new: "Like New",
  good: "Good",
  fair: "Fair",
} as const;

export type ToolCondition = keyof typeof CONDITION_LABELS;

export const TOOL_CONDITION_OPTIONS = (
  Object.entries(CONDITION_LABELS) as Array<[ToolCondition, string]>
).map(([value, label]) => ({ value, label }));

export function getLocalTodayString(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function computeDurationDays(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 0;
  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return 0;
  const diff =
    (Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86_400_000;
  return Math.round(diff) + 1;
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const next = new Date(Date.UTC(y, m - 1, d + days));
  const ny = next.getUTCFullYear();
  const nm = String(next.getUTCMonth() + 1).padStart(2, "0");
  const nd = String(next.getUTCDate()).padStart(2, "0");
  return `${ny}-${nm}-${nd}`;
}

export function formatShortDate(
  dateStr: string,
  referenceYear = new Date().getFullYear()
): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
    ...(y !== referenceYear ? { year: "numeric" } : {}),
  }).format(dt);
}

export function formatDateRange(
  startDate: string,
  endDate: string,
  referenceYear = new Date().getFullYear()
): string {
  if (!startDate) return endDate ? formatShortDate(endDate, referenceYear) : "";
  if (!endDate || startDate === endDate) {
    return formatShortDate(startDate, referenceYear);
  }
  return `${formatShortDate(startDate, referenceYear)} – ${formatShortDate(
    endDate,
    referenceYear
  )}`;
}

export function formatDateRangeWithDuration(
  startDate: string,
  endDate: string,
  referenceYear = new Date().getFullYear()
): string {
  const range = formatDateRange(startDate, endDate, referenceYear);
  const days = computeDurationDays(startDate, endDate);
  if (days <= 0) return range;
  return `${range} · ${days} ${days === 1 ? "day" : "days"}`;
}

export function findEarliestAvailableDate(
  today: string,
  bookedRanges: Array<{ startDate: string; endDate: string }>
): string {
  let candidate = today;
  for (let i = 0; i < 366; i++) {
    const overlapping = bookedRanges.find((r) =>
      rangesOverlap(candidate, candidate, r.startDate, r.endDate)
    );
    if (!overlapping) return candidate;
    candidate = addDaysToDateString(overlapping.endDate, 1);
  }
  return today;
}

export function rangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

export function formatRelativeTime(timestampMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 45) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

export function extractErrorMessage(
  err: unknown,
  fallback = "Something went wrong. Please try again."
): string {
  if (err && typeof err === "object" && "data" in err) {
    const data = (err as { data?: unknown }).data;
    if (data && typeof data === "object" && "message" in data) {
      const msg = (data as { message?: unknown }).message;
      if (typeof msg === "string" && msg.trim()) return msg;
    }
    if (typeof data === "string" && data.trim()) return data;
  }
  if (err instanceof Error && err.message) {
    // Avoid showing raw Convex stack traces in UI errors.
    if (
      err.message.startsWith("[CONVEX") ||
      err.message.includes("Server Error")
    ) {
      return fallback;
    }
    return err.message;
  }
  return fallback;
}

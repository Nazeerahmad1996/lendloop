const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

function parseIsoDateUtcMs(value: string): number | null {
  const match = ISO_DATE_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

export function isValidIsoDate(value: string): boolean {
  return parseIsoDateUtcMs(value) !== null;
}

export function getUtcTodayString(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function daysBetween(startDate: string, endDate: string): number {
  const startMs = parseIsoDateUtcMs(startDate);
  const endMs = parseIsoDateUtcMs(endDate);
  if (startMs === null || endMs === null) {
    throw new Error("Invalid ISO date string");
  }
  return Math.round((endMs - startMs) / MS_PER_DAY);
}

export function daySpanInclusive(startDate: string, endDate: string): number {
  return daysBetween(startDate, endDate) + 1;
}

export function isWithinOneDayOfUtc(
  clientToday: string,
  utcToday: string
): boolean {
  if (!isValidIsoDate(clientToday) || !isValidIsoDate(utcToday)) {
    return false;
  }
  return Math.abs(daysBetween(clientToday, utcToday)) <= 1;
}

export function datesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

export function approvedLoanBlocksRange(
  loan: { startDate: string; endDate: string },
  reqStart: string,
  reqEnd: string,
  today: string
): boolean {
  // Overdue unreturned loans block new requests until marked returned.
  if (loan.endDate < today) {
    return true;
  }
  return datesOverlap(loan.startDate, loan.endDate, reqStart, reqEnd);
}

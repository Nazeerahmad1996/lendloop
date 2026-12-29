import { describe, expect, it } from "vitest";
import {
  addDaysToDateString,
  findEarliestAvailableDate,
  formatDateRange,
  formatDateRangeWithDuration,
  formatShortDate,
} from "../src/lib/constants";

describe("date formatting helpers", () => {
  it("formats short dates in UTC without local timezone off-by-one shifts", () => {
    expect(formatShortDate("2026-06-15", 2026)).toBe("Jun 15");
    expect(formatShortDate("2027-01-01", 2026)).toBe("Jan 1, 2027");
    expect(formatShortDate("2026-12-31", 2026)).toBe("Dec 31");
  });

  it("collapses same-day ranges and uses an en-dash for multi-day ranges", () => {
    expect(formatDateRange("2026-06-15", "2026-06-15", 2026)).toBe("Jun 15");
    expect(formatDateRange("2026-06-15", "2026-06-18", 2026)).toBe(
      "Jun 15 – Jun 18"
    );
    expect(formatDateRange("2026-12-30", "2027-01-03", 2026)).toBe(
      "Dec 30 – Jan 3, 2027"
    );
  });

  it("appends singular/plural duration labels", () => {
    expect(formatDateRangeWithDuration("2026-06-15", "2026-06-15", 2026)).toBe(
      "Jun 15 · 1 day"
    );
    expect(formatDateRangeWithDuration("2026-06-15", "2026-06-18", 2026)).toBe(
      "Jun 15 – Jun 18 · 4 days"
    );
  });

  it("adds days across month and year boundaries in UTC", () => {
    expect(addDaysToDateString("2026-06-30", 1)).toBe("2026-07-01");
    expect(addDaysToDateString("2026-12-31", 2)).toBe("2027-01-02");
  });
});

describe("findEarliestAvailableDate", () => {
  it("returns today when there are no bookings", () => {
    expect(findEarliestAvailableDate("2026-06-15", [])).toBe("2026-06-15");
  });

  it("returns the day after an active booking covering today", () => {
    expect(
      findEarliestAvailableDate("2026-06-15", [
        { startDate: "2026-06-12", endDate: "2026-06-17" },
      ])
    ).toBe("2026-06-18");
  });

  it("skips contiguous back-to-back bookings", () => {
    expect(
      findEarliestAvailableDate("2026-06-15", [
        { startDate: "2026-06-18", endDate: "2026-06-20" },
        { startDate: "2026-06-14", endDate: "2026-06-17" },
        { startDate: "2026-06-21", endDate: "2026-06-22" },
      ])
    ).toBe("2026-06-23");
  });

  it("returns today when future bookings leave today free", () => {
    expect(
      findEarliestAvailableDate("2026-06-15", [
        { startDate: "2026-06-20", endDate: "2026-06-22" },
      ])
    ).toBe("2026-06-15");
  });
});

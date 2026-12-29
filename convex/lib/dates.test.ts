import { describe, expect, it } from "vitest";
import {
  approvedLoanBlocksRange,
  datesOverlap,
  daysBetween,
  daySpanInclusive,
  getUtcTodayString,
  isValidIsoDate,
  isWithinOneDayOfUtc,
} from "./dates";

describe("dates helper", () => {
  it("validates real ISO calendar dates and rejects impossible ones", () => {
    expect(isValidIsoDate("2026-12-29")).toBe(true);
    expect(isValidIsoDate("2024-02-29")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2026-02-31")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("29-12-2026")).toBe(false);
  });

  it("computes UTC today string and daysBetween across year & leap boundaries", () => {
    expect(getUtcTodayString(Date.UTC(2026, 11, 29, 23, 59, 0))).toBe(
      "2026-12-29"
    );
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2024-02-28", "2024-03-01")).toBe(2);
    expect(daysBetween("2026-06-15", "2026-06-12")).toBe(-3);
    expect(() => daysBetween("2026-02-31", "2026-03-01")).toThrow();
  });

  it("computes DST-safe inclusive day spans", () => {
    expect(daySpanInclusive("2026-03-07", "2026-03-09")).toBe(3);
    expect(daySpanInclusive("2026-11-01", "2026-11-01")).toBe(1);
    expect(daySpanInclusive("2026-01-01", "2026-03-01")).toBe(60);
  });

  it("allows clientToday within +/-1 day of UTC today including year rollover", () => {
    expect(isWithinOneDayOfUtc("2026-12-31", "2027-01-01")).toBe(true);
    expect(isWithinOneDayOfUtc("2026-06-14", "2026-06-15")).toBe(true);
    expect(isWithinOneDayOfUtc("2026-06-15", "2026-06-15")).toBe(true);
    expect(isWithinOneDayOfUtc("2026-06-16", "2026-06-15")).toBe(true);
    expect(isWithinOneDayOfUtc("2026-06-13", "2026-06-15")).toBe(false);
    expect(isWithinOneDayOfUtc("bad", "2026-06-15")).toBe(false);
  });

  it("detects inclusive date overlaps", () => {
    expect(datesOverlap("2026-06-10", "2026-06-12", "2026-06-12", "2026-06-14")).toBe(true);
    expect(datesOverlap("2026-06-10", "2026-06-12", "2026-06-13", "2026-06-15")).toBe(false);
  });

  it("blocks overdue unreturned loans and exact touching active loans", () => {
    expect(
      approvedLoanBlocksRange(
        { startDate: "2026-06-01", endDate: "2026-06-05" },
        "2026-06-20",
        "2026-06-22",
        "2026-06-15"
      )
    ).toBe(true);
    // Ends today: blocks today, allows tomorrow
    expect(
      approvedLoanBlocksRange(
        { startDate: "2026-06-10", endDate: "2026-06-15" },
        "2026-06-15",
        "2026-06-16",
        "2026-06-15"
      )
    ).toBe(true);
    expect(
      approvedLoanBlocksRange(
        { startDate: "2026-06-10", endDate: "2026-06-15" },
        "2026-06-16",
        "2026-06-18",
        "2026-06-15"
      )
    ).toBe(false);
  });
});

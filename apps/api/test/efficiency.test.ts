import { describe, expect, it } from "vitest";
import { calculateEfficiency } from "../src/efficiency.js";
import type { Policy } from "../src/types.js";

describe("efficiency calculation", () => {
  it("uses timezone-aware shift duration across the spring DST transition", () => {
    const policy: Policy = {
      companyName: "DST Test",
      timezone: "America/New_York",
      shiftStart: "01:00",
      shiftEnd: "05:00",
      breakStart: "04:00",
      breakEnd: "04:30",
      dwellSeconds: 60,
      autoCloseMode: "shift_end",
      defaultRadiusM: 100,
      minRadiusM: 50,
      overtimeCapPercent: null,
      workDays: [7],
      holidayDates: [],
      trackabilityStaleMinutes: 30,
    };
    const result = calculateEfficiency({
      inTime: "2026-03-08T06:00:00.000Z",
      outTime: "2026-03-08T09:00:00.000Z",
      policy,
    });
    expect(result.scheduledShiftSeconds).toBe(10_800);
    expect(result.breakSeconds).toBe(1_800);
    expect(result.efficientSeconds).toBe(9_000);
    expect(result.efficiencyPercent).toBe(83.33);
  });

  it("subtracts explicit exclusions after the unpaid break", () => {
    const policy: Policy = {
      companyName: "Test",
      timezone: "Asia/Kolkata",
      shiftStart: "09:00",
      shiftEnd: "18:00",
      breakStart: "13:00",
      breakEnd: "14:00",
      dwellSeconds: 60,
      autoCloseMode: "shift_end",
      defaultRadiusM: 100,
      minRadiusM: 50,
      overtimeCapPercent: 100,
      workDays: [1],
      holidayDates: [],
      trackabilityStaleMinutes: 30,
    };
    const result = calculateEfficiency({
      inTime: "2026-07-13T03:30:00.000Z",
      outTime: "2026-07-13T12:30:00.000Z",
      policy,
      excludedSeconds: 900,
    });
    expect(result.efficientSeconds).toBe(27_900);
    expect(result.efficiencyPercent).toBe(86.11);
  });

  it("excludes configured local holidays from the scheduled denominator", () => {
    const policy: Policy = {
      companyName: "Test",
      timezone: "Asia/Kolkata",
      shiftStart: "09:00",
      shiftEnd: "18:00",
      breakStart: "13:00",
      breakEnd: "14:00",
      dwellSeconds: 60,
      autoCloseMode: "shift_end",
      defaultRadiusM: 100,
      minRadiusM: 50,
      overtimeCapPercent: 100,
      workDays: [1],
      holidayDates: ["2026-07-13"],
      trackabilityStaleMinutes: 30,
    };
    const result = calculateEfficiency({
      inTime: "2026-07-13T03:30:00.000Z",
      outTime: "2026-07-13T12:30:00.000Z",
      policy,
    });
    expect(result).toMatchObject({
      scheduledShiftSeconds: 0,
      efficientSeconds: 0,
      efficiencyPercent: 0,
    });
  });
});

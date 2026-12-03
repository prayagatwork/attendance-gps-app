import { describe, expect, it } from "vitest";
import { aggregateAttendance } from "../src/reporting.js";

describe("daily report aggregation", () => {
  it("counts the scheduled denominator once for multiple same-day sessions", () => {
    const result = aggregateAttendance(
      [
        {
          userId: "employee-1",
          inTime: "2026-07-13T03:30:00.000Z",
          outTime: "2026-07-13T07:30:00.000Z",
          efficientSeconds: 14_400,
          scheduledShiftSeconds: 32_400,
        },
        {
          userId: "employee-1",
          inTime: "2026-07-13T08:30:00.000Z",
          outTime: "2026-07-13T12:30:00.000Z",
          efficientSeconds: 14_400,
          scheduledShiftSeconds: 32_400,
        },
      ],
      "Asia/Kolkata",
    );
    expect(result).toMatchObject({
      totalSessions: 2,
      totalEmployees: 1,
      totalEfficientSeconds: 28_800,
      totalScheduledSeconds: 32_400,
      averageEfficiencyPercent: 88.89,
    });
  });
});

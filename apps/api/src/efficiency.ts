import { DateTime } from "luxon";
import type { Policy } from "./types.js";

export interface EfficiencyResult {
  efficientSeconds: number;
  scheduledShiftSeconds: number;
  efficiencyPercent: number;
  breakSeconds: number;
}

function parseClock(clock: string): {
  hour: number;
  minute: number;
  second: number;
} {
  const parts = clock.split(":").map(Number);
  return { hour: parts[0] ?? 0, minute: parts[1] ?? 0, second: parts[2] ?? 0 };
}

function atClock(day: DateTime, clock: string): DateTime {
  return day.set({ ...parseClock(clock), millisecond: 0 });
}

function intersectionSeconds(
  aStart: DateTime,
  aEnd: DateTime,
  bStart: DateTime,
  bEnd: DateTime,
): number {
  const start = Math.max(aStart.toMillis(), bStart.toMillis());
  const end = Math.min(aEnd.toMillis(), bEnd.toMillis());
  return Math.max(0, Math.round((end - start) / 1000));
}

function attendanceDay(instant: DateTime, policy: Policy): DateTime {
  const local = instant.setZone(policy.timezone);
  const shiftStart = parseClock(policy.shiftStart);
  const shiftEnd = parseClock(policy.shiftEnd);
  const overnight =
    shiftEnd.hour * 60 + shiftEnd.minute <=
    shiftStart.hour * 60 + shiftStart.minute;
  const minuteOfDay = local.hour * 60 + local.minute;
  const endMinute = shiftEnd.hour * 60 + shiftEnd.minute;
  return (
    overnight && minuteOfDay < endMinute ? local.minus({ days: 1 }) : local
  ).startOf("day");
}

export function calculateEfficiency(input: {
  inTime: string | Date;
  outTime: string | Date;
  policy: Policy;
  locationBreakStart?: string | null;
  locationBreakEnd?: string | null;
  excludedSeconds?: number;
}): EfficiencyResult {
  const start = DateTime.fromJSDate(
    input.inTime instanceof Date ? input.inTime : new Date(input.inTime),
    { zone: "utc" },
  );
  const end = DateTime.fromJSDate(
    input.outTime instanceof Date ? input.outTime : new Date(input.outTime),
    { zone: "utc" },
  );
  if (!start.isValid || !end.isValid || end < start) {
    throw new Error("Invalid attendance interval");
  }

  const { policy } = input;
  let day = attendanceDay(start, policy);
  const finalDay = attendanceDay(end, policy);
  let scheduledShiftSeconds = 0;
  let insideShiftSeconds = 0;
  let breakSeconds = 0;

  while (day <= finalDay) {
    if (
      policy.workDays.includes(day.weekday) &&
      !policy.holidayDates.includes(day.toISODate()!)
    ) {
      const shiftStart = atClock(day, policy.shiftStart);
      let shiftEnd = atClock(day, policy.shiftEnd);
      if (shiftEnd <= shiftStart) shiftEnd = shiftEnd.plus({ days: 1 });
      scheduledShiftSeconds += Math.round(
        shiftEnd.diff(shiftStart, "seconds").seconds,
      );
      insideShiftSeconds += intersectionSeconds(
        start,
        end,
        shiftStart,
        shiftEnd,
      );

      const breakStartClock = input.locationBreakStart ?? policy.breakStart;
      const breakEndClock = input.locationBreakEnd ?? policy.breakEnd;
      if (breakStartClock && breakEndClock) {
        let breakStart = atClock(day, breakStartClock);
        if (shiftEnd.day !== shiftStart.day && breakStart < shiftStart)
          breakStart = breakStart.plus({ days: 1 });
        let breakEnd = atClock(day, breakEndClock);
        if (breakEnd <= atClock(day, breakStartClock))
          breakEnd = breakEnd.plus({ days: 1 });
        if (shiftEnd.day !== shiftStart.day && breakEnd < breakStart)
          breakEnd = breakEnd.plus({ days: 1 });
        breakSeconds += intersectionSeconds(start, end, breakStart, breakEnd);
      }
    }
    day = day.plus({ days: 1 });
  }

  const excludedSeconds = Math.max(0, Math.round(input.excludedSeconds ?? 0));
  const efficientSeconds = Math.max(
    0,
    insideShiftSeconds - breakSeconds - excludedSeconds,
  );
  let efficiencyPercent =
    scheduledShiftSeconds === 0
      ? 0
      : (efficientSeconds / scheduledShiftSeconds) * 100;
  if (policy.overtimeCapPercent !== null) {
    efficiencyPercent = Math.min(efficiencyPercent, policy.overtimeCapPercent);
  }

  return {
    efficientSeconds,
    scheduledShiftSeconds,
    efficiencyPercent: Math.round(efficiencyPercent * 100) / 100,
    breakSeconds,
  };
}

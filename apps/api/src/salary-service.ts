import { DateTime } from "luxon";
import type { SalarySummary } from "@fieldmark/shared";
import type { DbQueryable } from "./database.js";
import { ApiError } from "./errors.js";
import { getPolicy, numberValue } from "./mappers.js";

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function shiftEndForDate(
  date: DateTime,
  shiftStart: string,
  shiftEnd: string,
): DateTime {
  const start = DateTime.fromISO(`${date.toISODate()}T${shiftStart}`, {
    zone: date.zoneName ?? "utc",
  });
  let end = DateTime.fromISO(`${date.toISODate()}T${shiftEnd}`, {
    zone: date.zoneName ?? "utc",
  });
  if (end <= start) end = end.plus({ days: 1 });
  return end;
}

function scheduledSeconds(
  date: DateTime,
  shiftStart: string,
  shiftEnd: string,
  breakStart: string,
  breakEnd: string,
): number {
  const start = DateTime.fromISO(`${date.toISODate()}T${shiftStart}`, {
    zone: date.zoneName ?? "utc",
  });
  const end = shiftEndForDate(date, shiftStart, shiftEnd);
  const breakFrom = DateTime.fromISO(`${date.toISODate()}T${breakStart}`, {
    zone: date.zoneName ?? "utc",
  });
  let breakTo = DateTime.fromISO(`${date.toISODate()}T${breakEnd}`, {
    zone: date.zoneName ?? "utc",
  });
  if (breakTo <= breakFrom) breakTo = breakTo.plus({ days: 1 });
  return Math.max(
    1,
    Math.round(
      end.diff(start, "seconds").seconds -
        breakTo.diff(breakFrom, "seconds").seconds,
    ),
  );
}

export async function getSalarySummary(
  database: DbQueryable,
  userId: string,
  reference: DateTime<boolean> = DateTime.now(),
): Promise<SalarySummary> {
  const [userResult, policy] = await Promise.all([
    database.query(
      `SELECT id, monthly_salary, salary_currency
       FROM users WHERE id = $1 AND role = 'employee'`,
      [userId],
    ),
    getPolicy(database),
  ]);
  const user = userResult.rows[0];
  if (!user)
    throw new ApiError(404, "USER_NOT_FOUND", "Employee was not found");

  const now = reference.setZone(policy.timezone);
  const monthStart = now.startOf("month");
  const monthEnd = now.endOf("month");
  const [sessionRows, leaveRows] = await Promise.all([
    database.query(
      `SELECT in_time, efficient_seconds
       FROM attendance_sessions
       WHERE user_id = $1 AND in_time >= $2 AND in_time < $3`,
      [
        userId,
        monthStart.toUTC().toISO(),
        monthEnd.plus({ milliseconds: 1 }).toUTC().toISO(),
      ],
    ),
    database.query(
      `SELECT leave_date, duration, status
       FROM leave_requests
       WHERE user_id = $1 AND leave_date >= $2 AND leave_date <= $3
         AND status IN ('pending', 'approved')`,
      [userId, monthStart.toISODate(), monthEnd.toISODate()],
    ),
  ]);

  const efficientByDate = new Map<string, number>();
  for (const row of sessionRows.rows) {
    const date = DateTime.fromJSDate(new Date(row.in_time as string | Date), {
      zone: policy.timezone,
    }).toISODate();
    if (!date) continue;
    efficientByDate.set(
      date,
      (efficientByDate.get(date) ?? 0) + numberValue(row.efficient_seconds),
    );
  }

  const approvedLeaves = new Map<string, "full_day" | "half_day">();
  let pendingEquivalent = 0;
  for (const row of leaveRows.rows) {
    const date =
      row.leave_date instanceof Date
        ? row.leave_date.toISOString().slice(0, 10)
        : String(row.leave_date).slice(0, 10);
    const duration = row.duration as "full_day" | "half_day";
    if (row.status === "approved") approvedLeaves.set(date, duration);
    else pendingEquivalent += duration === "half_day" ? 0.5 : 1;
  }

  const holidaySet = new Set(policy.holidayDates);
  const workingDates: DateTime[] = [];
  let weeklyOffDays = 0;
  let publicHolidays = 0;
  for (let day = monthStart; day <= monthEnd; day = day.plus({ days: 1 })) {
    if (!policy.workDays.includes(day.weekday)) weeklyOffDays += 1;
    if (holidaySet.has(day.toISODate()!)) publicHolidays += 1;
    if (
      policy.workDays.includes(day.weekday) &&
      !holidaySet.has(day.toISODate()!)
    )
      workingDates.push(day);
  }

  const monthlySalary = numberValue(user.monthly_salary);
  const dailyRate = workingDates.length
    ? monthlySalary / workingDates.length
    : 0;
  let payableDayEquivalent = 0;
  let completedWorkingDays = 0;
  let approvedFullDayLeaves = 0;
  let approvedHalfDayLeaves = 0;

  for (const day of workingDates) {
    const dateKey = day.toISODate()!;
    const leave = approvedLeaves.get(dateKey);
    if (leave === "full_day") {
      approvedFullDayLeaves += 1;
      continue;
    }
    if (leave === "half_day") {
      approvedHalfDayLeaves += 1;
      payableDayEquivalent += 0.5;
      continue;
    }

    const complete =
      shiftEndForDate(day, policy.shiftStart, policy.shiftEnd) <= now;
    if (!complete) {
      payableDayEquivalent += 1;
      continue;
    }
    completedWorkingDays += 1;
    const expectedSeconds = scheduledSeconds(
      day,
      policy.shiftStart,
      policy.shiftEnd,
      policy.breakStart,
      policy.breakEnd,
    );
    payableDayEquivalent += Math.min(
      1,
      (efficientByDate.get(dateKey) ?? 0) / expectedSeconds,
    );
  }

  const projectedPayable = roundMoney(dailyRate * payableDayEquivalent);
  return {
    userId,
    month: monthStart.toFormat("yyyy-MM"),
    currency: String(user.salary_currency ?? "INR"),
    monthlySalary: roundMoney(monthlySalary),
    calendarDays: monthEnd.day,
    workingDays: workingDates.length,
    weeklyOffDays,
    publicHolidays,
    completedWorkingDays,
    payableDayEquivalent: Math.round(payableDayEquivalent * 100) / 100,
    approvedFullDayLeaves,
    approvedHalfDayLeaves,
    dailyRate: roundMoney(dailyRate),
    projectedPayable,
    projectedDeduction: roundMoney(
      Math.max(0, monthlySalary - projectedPayable),
    ),
    pendingLeavePotentialDeduction: roundMoney(dailyRate * pendingEquivalent),
  };
}

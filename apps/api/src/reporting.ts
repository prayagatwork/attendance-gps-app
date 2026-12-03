import { DateTime } from "luxon";

export interface EfficiencyContribution {
  userId: string;
  inTime: string;
  outTime: string | null;
  efficientSeconds: number;
  scheduledShiftSeconds: number;
}

export function aggregateAttendance(
  rows: EfficiencyContribution[],
  timezone: string,
) {
  const employees = new Set<string>();
  const daily = new Map<string, { efficient: number; scheduled: number }>();
  let totalDurationSeconds = 0;
  let totalEfficientSeconds = 0;

  for (const row of rows) {
    employees.add(row.userId);
    const localDate = DateTime.fromISO(row.inTime, { setZone: true })
      .setZone(timezone)
      .toISODate();
    const key = `${row.userId}:${localDate ?? row.inTime.slice(0, 10)}`;
    const bucket = daily.get(key) ?? { efficient: 0, scheduled: 0 };
    bucket.efficient += row.efficientSeconds;
    bucket.scheduled = Math.max(bucket.scheduled, row.scheduledShiftSeconds);
    daily.set(key, bucket);
    totalEfficientSeconds += row.efficientSeconds;
    if (row.outTime)
      totalDurationSeconds += Math.max(
        0,
        Math.round(
          (new Date(row.outTime).valueOf() - new Date(row.inTime).valueOf()) /
            1000,
        ),
      );
  }

  const totalScheduledSeconds = [...daily.values()].reduce(
    (sum, item) => sum + item.scheduled,
    0,
  );
  return {
    totalSessions: rows.length,
    totalEmployees: employees.size,
    totalDurationSeconds,
    totalEfficientSeconds,
    totalScheduledSeconds,
    averageEfficiencyPercent:
      totalScheduledSeconds === 0
        ? 0
        : Math.round((totalEfficientSeconds / totalScheduledSeconds) * 10000) /
          100,
  };
}

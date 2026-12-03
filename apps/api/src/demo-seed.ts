import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import { AttendanceService } from "./attendance-service.js";
import type { AppConfig } from "./config.js";
import type { Database } from "./database.js";
import { getPolicy } from "./mappers.js";

const IDS = {
  admin: "00000000-0000-4000-8000-000000000001",
  employee1: "00000000-0000-4000-8000-000000000002",
  employee2: "00000000-0000-4000-8000-000000000003",
  hq: "10000000-0000-4000-8000-000000000001",
  site: "10000000-0000-4000-8000-000000000002",
} as const;

function previousWorkday(
  from: DateTime,
  workDays: number[],
  steps: number,
): DateTime {
  let day = from.startOf("day");
  let remaining = steps;
  while (remaining > 0) {
    day = day.minus({ days: 1 });
    if (workDays.includes(day.weekday)) remaining -= 1;
  }
  return day;
}

export async function seedDemoAttendance(
  database: Database,
  attendance: AttendanceService,
  config: AppConfig,
): Promise<void> {
  if (!config.seedDemo) return;
  const count = await database.query<{ count: string }>(
    "SELECT count(*)::text AS count FROM attendance_sessions",
  );
  if (Number(count.rows[0]?.count ?? 0) > 0) return;
  const users = await database.query(
    "SELECT id FROM users WHERE id IN ($1, $2, $3)",
    [IDS.admin, IDS.employee1, IDS.employee2],
  );
  if (users.rowCount !== 3) return;

  const policy = await getPolicy(database);
  const now = DateTime.now().setZone(policy.timezone);
  const prior = previousWorkday(now, policy.workDays, 1);
  const earlier = previousWorkday(now, policy.workDays, 2);
  let autoClosedSessionId: string | null = null;

  await database.transaction(async (tx) => {
    const opened = await attendance.enter(tx, {
      userId: IDS.employee1,
      locationId: IDS.hq,
      at: prior.set({ hour: 9, minute: 4 }).toUTC().toISO()!,
      actor: { id: IDS.employee1, name: "Aisha Mehta" },
    });
    await attendance.exit(tx, {
      userId: IDS.employee1,
      locationId: IDS.hq,
      at: prior.set({ hour: 18, minute: 2 }).toUTC().toISO()!,
      actor: { id: IDS.employee1, name: "Aisha Mehta" },
    });
    if (!opened.sessionId)
      throw new Error("Could not seed completed demo session");
  });

  await database.transaction(async (tx) => {
    const opened = await attendance.enter(tx, {
      userId: IDS.employee2,
      locationId: IDS.site,
      at: earlier.set({ hour: 9, minute: 11 }).toUTC().toISO()!,
      actor: { id: IDS.employee2, name: "Rahul Nair" },
    });
    autoClosedSessionId = opened.sessionId;
  });
  await attendance.autoCloseDue(now.toJSDate());

  let openAt = now.minus({ minutes: 45 });
  if (policy.autoCloseMode === "midnight") {
    const cutoff = openAt.plus({ days: 1 }).startOf("day");
    if (cutoff.toMillis() <= now.toMillis()) openAt = now;
  } else {
    const [endHour = 0, endMinute = 0] = policy.shiftEnd.split(":").map(Number);
    const [startHour = 0, startMinute = 0] = policy.shiftStart
      .split(":")
      .map(Number);
    let cutoff = openAt
      .startOf("day")
      .set({ hour: endHour, minute: endMinute, second: 0, millisecond: 0 });
    if (endHour * 60 + endMinute <= startHour * 60 + startMinute) {
      cutoff = cutoff.plus({ days: 1 });
    }
    while (cutoff.toMillis() <= openAt.toMillis()) {
      cutoff = cutoff.plus({ days: 1 });
    }
    if (cutoff.toMillis() <= now.toMillis()) openAt = now;
  }
  await database.transaction(async (tx) => {
    await attendance.enter(tx, {
      userId: IDS.employee1,
      locationId: IDS.hq,
      at: openAt.toUTC().toISO()!,
      actor: { id: IDS.employee1, name: "Aisha Mehta" },
    });
  });

  if (autoClosedSessionId) {
    await attendance.createCorrection({
      actor: { id: IDS.employee2, name: "Rahul Nair" },
      userId: IDS.employee2,
      sessionId: autoClosedSessionId,
      locationId: IDS.site,
      reason: "My phone battery died before the site exit was recorded.",
      requestedInTime: earlier.set({ hour: 9, minute: 11 }).toUTC().toISO()!,
      requestedOutTime: earlier.set({ hour: 17, minute: 42 }).toUTC().toISO()!,
    });
  }

  await database.query(
    `INSERT INTO audit_logs(id, actor_id, actor_name, action, target_type, target_id, metadata_json)
     VALUES ($1, $2, 'System seed', 'demo.attendance_seeded', 'system', 'demo', $3::jsonb)`,
    [
      randomUUID(),
      IDS.admin,
      JSON.stringify({
        completed: 1,
        autoClosed: 1,
        open: 1,
        pendingCorrections: 1,
      }),
    ],
  );
}

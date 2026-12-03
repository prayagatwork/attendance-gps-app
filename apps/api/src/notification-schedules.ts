import type { DbQueryable } from "./database.js";

export function mapNotificationSchedule(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    time: String(row.time).slice(0, 5),
    message: String(row.message),
    isActive: Boolean(row.is_active),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString(),
  };
}

export async function listNotificationSchedules(
  database: DbQueryable,
  activeOnly = false,
) {
  const result = await database.query<Record<string, unknown>>(
    `SELECT id, time, message, is_active, created_at, updated_at
     FROM notification_schedules
     ${activeOnly ? "WHERE is_active = true" : ""}
     ORDER BY time, created_at`,
  );
  return result.rows.map(mapNotificationSchedule);
}

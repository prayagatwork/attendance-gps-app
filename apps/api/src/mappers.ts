import type { DbQueryable } from "./database.js";
import type { AttendanceRow, Policy } from "./types.js";

export function iso(value: string | Date | null): string | null {
  if (value === null) return null;
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

export function numberValue(value: unknown): number {
  return typeof value === "number" ? value : Number(value ?? 0);
}

export function mapPolicy(row: Record<string, unknown>): Policy {
  return {
    companyName: String(row.company_name),
    timezone: String(row.timezone),
    shiftStart: String(row.shift_start).slice(0, 5),
    shiftEnd: String(row.shift_end).slice(0, 5),
    breakStart: String(row.break_start).slice(0, 5),
    breakEnd: String(row.break_end).slice(0, 5),
    dwellSeconds: numberValue(row.dwell_seconds),
    autoCloseMode: row.auto_close_mode as Policy["autoCloseMode"],
    defaultRadiusM: numberValue(row.default_radius_m),
    minRadiusM: numberValue(row.min_radius_m),
    overtimeCapPercent:
      row.overtime_cap_percent === null
        ? null
        : numberValue(row.overtime_cap_percent),
    workDays: Array.isArray(row.work_days)
      ? row.work_days.map(numberValue)
      : [],
    holidayDates: Array.isArray(row.holiday_dates)
      ? row.holiday_dates.map((value) => {
          if (value instanceof Date) return value.toISOString().slice(0, 10);
          return String(value).slice(0, 10);
        })
      : [],
    trackabilityStaleMinutes: numberValue(row.trackability_stale_minutes),
  };
}

export async function getPolicy(db: DbQueryable): Promise<Policy> {
  const result = await db.query(
    "SELECT * FROM attendance_policy WHERE singleton = true",
  );
  const row = result.rows[0];
  if (!row) throw new Error("Attendance policy is not initialized");
  return mapPolicy(row);
}

export const ATTENDANCE_SELECT = `
  SELECT s.*, u.name AS employee_name, u.email AS employee_email, l.name AS location_name
  FROM attendance_sessions s
  JOIN users u ON u.id = s.user_id
  JOIN locations l ON l.id = s.location_id
`;

export function mapAttendance(row: AttendanceRow) {
  return {
    id: row.id,
    userId: row.user_id,
    employeeName: row.employee_name,
    employeeEmail: row.employee_email,
    locationId: row.location_id,
    locationName: row.location_name,
    inTime: iso(row.in_time)!,
    outTime: iso(row.out_time),
    status: row.status,
    source: row.source,
    closeReason: row.close_reason,
    efficientSeconds: numberValue(row.efficient_seconds),
    excludedSeconds: numberValue(row.excluded_seconds),
    scheduledShiftSeconds: numberValue(row.scheduled_shift_seconds),
    efficiencyPercent: numberValue(row.efficiency_percent),
    timezone: row.timezone,
    transferredToSessionId: row.transferred_to_session_id,
    needsReview: row.needs_review,
    createdAt: iso(row.created_at as string | Date)!,
    updatedAt: iso(row.updated_at as string | Date)!,
  };
}

export function mapLocation(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    name: String(row.name),
    address: String(row.address),
    latitude: numberValue(row.latitude),
    longitude: numberValue(row.longitude),
    radiusM: numberValue(row.radius_m),
    isActive: Boolean(row.is_active),
    breakStart:
      row.break_start === null ? null : String(row.break_start).slice(0, 5),
    breakEnd: row.break_end === null ? null : String(row.break_end).slice(0, 5),
    employeeCount: numberValue(row.employee_count),
    createdAt: iso(row.created_at as string | Date)!,
    updatedAt: iso(row.updated_at as string | Date)!,
  };
}

export function mapUser(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    phone: row.phone === null ? null : String(row.phone),
    role: row.role,
    status: row.status,
    locationIds: Array.isArray(row.location_ids)
      ? row.location_ids.map(String)
      : [],
    createdAt: iso(row.created_at as string | Date)!,
    monthlySalary: numberValue(row.monthly_salary),
    salaryCurrency: String(row.salary_currency ?? "INR"),
  };
}

export function mapTrackability(row: Record<string, unknown>) {
  return {
    userId: String(row.user_id),
    employeeName: String(row.employee_name ?? ""),
    state: String(row.state) as
      | "trackable"
      | "foreground_only"
      | "permission_denied"
      | "services_disabled"
      | "stale"
      | "unknown",
    platform: String(row.platform) as "ios" | "android" | "unknown",
    permission: String(row.permission),
    servicesEnabled: Boolean(row.services_enabled),
    lastHeartbeatAt: iso(row.last_heartbeat_at as string | Date | null),
    lastSyncAt: iso(row.last_sync_at as string | Date | null),
  };
}

export function mapCorrection(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    sessionId: row.session_id === null ? null : String(row.session_id),
    userId: String(row.user_id),
    employeeName: String(row.employee_name),
    locationId: String(row.location_id),
    locationName: String(row.location_name),
    reason: String(row.reason),
    requestedInTime: iso(row.requested_in_time as string | Date)!,
    requestedOutTime: iso(row.requested_out_time as string | Date)!,
    originalInTime: iso(row.original_in_time as string | Date | null),
    originalOutTime: iso(row.original_out_time as string | Date | null),
    status: row.status,
    reviewNote: row.review_note === null ? null : String(row.review_note),
    reviewedByName:
      row.reviewed_by_name === null ? null : String(row.reviewed_by_name),
    reviewedAt: iso(row.reviewed_at as string | Date | null),
    createdAt: iso(row.created_at as string | Date)!,
  };
}

function dateOnly(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

export function mapLeave(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    employeeName: String(row.employee_name),
    employeeEmail: String(row.employee_email),
    leaveDate: dateOnly(row.leave_date),
    leaveType: row.leave_type,
    duration: row.duration,
    reason: String(row.reason),
    sameDayAcknowledged: Boolean(row.same_day_acknowledged),
    status: row.status,
    reviewNote: row.review_note === null ? null : String(row.review_note),
    reviewedByName:
      row.reviewed_by_name === null ? null : String(row.reviewed_by_name),
    reviewedAt: iso(row.reviewed_at as string | Date | null),
    createdAt: iso(row.created_at as string | Date)!,
    updatedAt: iso(row.updated_at as string | Date)!,
  };
}

export const CORRECTION_SELECT = `
  SELECT c.*, u.name AS employee_name, l.name AS location_name,
         s.in_time AS original_in_time, s.out_time AS original_out_time,
         reviewer.name AS reviewed_by_name
  FROM correction_requests c
  JOIN users u ON u.id = c.user_id
  JOIN locations l ON l.id = c.location_id
  LEFT JOIN attendance_sessions s ON s.id = c.session_id
  LEFT JOIN users reviewer ON reviewer.id = c.reviewed_by
`;

export const LEAVE_SELECT = `
  SELECT r.*, u.name AS employee_name, u.email AS employee_email,
         reviewer.name AS reviewed_by_name
  FROM leave_requests r
  JOIN users u ON u.id = r.user_id
  LEFT JOIN users reviewer ON reviewer.id = r.reviewed_by
`;

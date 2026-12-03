import { randomUUID } from "node:crypto";
import { Router } from "express";
import { DateTime } from "luxon";
import { z } from "zod";
import type { Database } from "../database.js";
import { ApiError } from "../errors.js";
import { authenticatedUser } from "../auth.js";
import {
  ATTENDANCE_SELECT,
  CORRECTION_SELECT,
  LEAVE_SELECT,
  getPolicy,
  mapAttendance,
  mapCorrection,
  mapLeave,
  mapLocation,
  mapTrackability,
  mapUser,
} from "../mappers.js";
import type { AttendanceRow, AuthenticatedRequest } from "../types.js";
import {
  correctionInputSchema,
  dateRangeToUtc,
  geofenceEventSchema,
  leaveInputSchema,
  paginationQuery,
} from "../validation.js";
import { GeofenceService } from "../geofence-service.js";
import { AttendanceService } from "../attendance-service.js";
import { getSalarySummary } from "../salary-service.js";
import { listNotificationSchedules } from "../notification-schedules.js";

const trackabilitySchema = z.object({
  state: z.enum([
    "trackable",
    "foreground_only",
    "permission_denied",
    "services_disabled",
    "stale",
    "unknown",
  ]),
  platform: z.enum(["ios", "android", "unknown"]),
  permission: z.string().trim().min(1).max(100),
  servicesEnabled: z.boolean(),
  lastHeartbeatAt: z.string().datetime({ offset: true }).nullish(),
  lastSyncAt: z.string().datetime({ offset: true }).nullish(),
});

const attendanceQuerySchema = paginationQuery.extend({
  from: z.string().optional(),
  to: z.string().optional(),
  locationId: z.string().uuid().optional(),
  status: z
    .enum(["open", "closed", "auto_closed", "corrected", "disputed"])
    .optional(),
});

export function createMobileRouter(
  database: Database,
  geofence: GeofenceService,
  attendance: AttendanceService,
): Router {
  const router = Router();

  router.get("/bootstrap", async (request: AuthenticatedRequest, response) => {
    await attendance.autoCloseDue();
    const auth = authenticatedUser(request);
    if (auth.role !== "employee")
      throw new ApiError(
        403,
        "EMPLOYEE_ONLY",
        "Mobile bootstrap is available to employees only",
      );
    const [
      userResult,
      locationsResult,
      currentResult,
      trackabilityResult,
      policy,
      notificationSchedules,
    ] = await Promise.all([
      database.query(
        `SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.created_at,
                u.monthly_salary, u.salary_currency,
                COALESCE(array_agg(a.location_id) FILTER (WHERE a.location_id IS NOT NULL), ARRAY[]::uuid[]) AS location_ids
         FROM users u LEFT JOIN employee_location_assignments a ON a.user_id = u.id
         WHERE u.id = $1 GROUP BY u.id`,
        [auth.id],
      ),
      database.query(
        `SELECT l.*, (SELECT count(*)::int FROM employee_location_assignments x WHERE x.location_id = l.id) AS employee_count
         FROM locations l JOIN employee_location_assignments a ON a.location_id = l.id
         WHERE a.user_id = $1 AND l.is_active = true ORDER BY l.name`,
        [auth.id],
      ),
      database.query<AttendanceRow>(
        `${ATTENDANCE_SELECT} WHERE s.user_id = $1 AND s.status = 'open'`,
        [auth.id],
      ),
      database.query(
        `SELECT t.*, u.name AS employee_name FROM device_trackability t JOIN users u ON u.id = t.user_id WHERE t.user_id = $1`,
        [auth.id],
      ),
      getPolicy(database),
      listNotificationSchedules(database, true),
    ]);
    response.json({
      user: mapUser(userResult.rows[0]!),
      policy,
      locations: locationsResult.rows.map(mapLocation),
      currentSession: currentResult.rows[0]
        ? mapAttendance(currentResult.rows[0])
        : null,
      trackability: trackabilityResult.rows[0]
        ? mapTrackability(trackabilityResult.rows[0])
        : null,
      notificationSchedules,
    });
  });

  router.post(
    "/geofence-events/batch",
    async (request: AuthenticatedRequest, response) => {
      const auth = authenticatedUser(request);
      if (auth.role !== "employee")
        throw new ApiError(
          403,
          "EMPLOYEE_ONLY",
          "Geofence events are accepted from employees only",
        );
      const input = z
        .object({ events: z.array(geofenceEventSchema).min(1).max(100) })
        .parse(request.body);
      await attendance.autoCloseDue();
      response.json({
        results: await geofence.ingestBatch(
          { id: auth.id, name: auth.name },
          input.events,
        ),
      });
    },
  );

  router.put(
    "/trackability",
    async (request: AuthenticatedRequest, response) => {
      const auth = authenticatedUser(request);
      if (auth.role !== "employee")
        throw new ApiError(
          403,
          "EMPLOYEE_ONLY",
          "Trackability is available to employees only",
        );
      const input = trackabilitySchema.parse(request.body);
      const receivedAt = new Date().toISOString();
      const strictTrackingLoss = new Set([
        "foreground_only",
        "permission_denied",
        "services_disabled",
      ]).has(input.state);
      const result = await database.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO device_trackability(
          user_id, state, platform, permission, services_enabled, last_heartbeat_at, last_sync_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, now())
        ON CONFLICT (user_id) DO UPDATE SET
          state = EXCLUDED.state, platform = EXCLUDED.platform, permission = EXCLUDED.permission,
          services_enabled = EXCLUDED.services_enabled,
          last_heartbeat_at = GREATEST(device_trackability.last_heartbeat_at, EXCLUDED.last_heartbeat_at),
          last_sync_at = EXCLUDED.last_sync_at, updated_at = now()`,
          [
            auth.id,
            input.state,
            input.platform,
            input.permission,
            input.servicesEnabled,
            receivedAt,
            input.lastSyncAt ?? receivedAt,
          ],
        );
        const autoClosedSessionId = strictTrackingLoss
          ? await attendance.autoCloseForTrackingLoss(tx, {
              userId: auth.id,
              at: receivedAt,
            })
          : null;
        const trackability = await tx.query(
          `SELECT t.*, u.name AS employee_name FROM device_trackability t JOIN users u ON u.id = t.user_id WHERE t.user_id = $1`,
          [auth.id],
        );
        return {
          trackability: mapTrackability(trackability.rows[0]!),
          autoClosedSessionId,
        };
      });
      response.json({
        trackability: result.trackability,
        sessionAutoClosed: result.autoClosedSessionId !== null,
        autoClosedSessionId: result.autoClosedSessionId,
      });
    },
  );

  return router;
}

export function createMeRouter(
  database: Database,
  attendance: AttendanceService,
): Router {
  const router = Router();

  router.get(
    "/me/attendance",
    async (request: AuthenticatedRequest, response) => {
      const auth = authenticatedUser(request);
      const query = attendanceQuerySchema.parse(request.query);
      const policy = await getPolicy(database);
      const range = dateRangeToUtc(query.from, query.to, policy.timezone);
      const conditions = ["s.user_id = $1"];
      const values: unknown[] = [auth.id];
      if (range.from) {
        values.push(range.from);
        conditions.push(`s.in_time >= $${values.length}`);
      }
      if (range.toExclusive) {
        values.push(range.toExclusive);
        conditions.push(`s.in_time < $${values.length}`);
      }
      if (query.locationId) {
        values.push(query.locationId);
        conditions.push(`s.location_id = $${values.length}`);
      }
      if (query.status) {
        values.push(query.status);
        conditions.push(`s.status = $${values.length}`);
      }
      const where = conditions.join(" AND ");
      const count = await database.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM attendance_sessions s WHERE ${where}`,
        values,
      );
      values.push(query.pageSize, (query.page - 1) * query.pageSize);
      const rows = await database.query<AttendanceRow>(
        `${ATTENDANCE_SELECT} WHERE ${where} ORDER BY s.in_time DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
        values,
      );
      response.json({
        items: rows.rows.map(mapAttendance),
        total: Number(count.rows[0]?.count ?? 0),
        page: query.page,
        pageSize: query.pageSize,
      });
    },
  );

  router.get(
    "/me/corrections",
    async (request: AuthenticatedRequest, response) => {
      const auth = authenticatedUser(request);
      const rows = await database.query(
        `${CORRECTION_SELECT} WHERE c.user_id = $1 ORDER BY c.created_at DESC`,
        [auth.id],
      );
      response.json(rows.rows.map(mapCorrection));
    },
  );

  router.post(
    "/corrections",
    async (request: AuthenticatedRequest, response) => {
      const auth = authenticatedUser(request);
      const input = correctionInputSchema.parse(request.body);
      const correction = await attendance.createCorrection({
        actor: { id: auth.id, name: auth.name },
        userId: auth.id,
        ...input,
      });
      response.status(201).json({ correction });
    },
  );

  router.get("/me/leaves", async (request: AuthenticatedRequest, response) => {
    const auth = authenticatedUser(request);
    const rows = await database.query(
      `${LEAVE_SELECT} WHERE r.user_id = $1 ORDER BY r.leave_date DESC, r.created_at DESC`,
      [auth.id],
    );
    response.json(rows.rows.map(mapLeave));
  });

  router.get("/me/salary", async (request: AuthenticatedRequest, response) => {
    const auth = authenticatedUser(request);
    if (auth.role !== "employee")
      throw new ApiError(
        403,
        "EMPLOYEE_ONLY",
        "Salary status is available to employees only",
      );
    response.json(await getSalarySummary(database, auth.id));
  });

  router.post("/leaves", async (request: AuthenticatedRequest, response) => {
    const auth = authenticatedUser(request);
    if (auth.role !== "employee")
      throw new ApiError(
        403,
        "EMPLOYEE_ONLY",
        "Leave requests are available to employees only",
      );
    const input = leaveInputSchema.parse(request.body);
    const policy = await getPolicy(database);
    const now = DateTime.now().setZone(policy.timezone);
    const leaveDate = DateTime.fromISO(input.leaveDate, {
      zone: policy.timezone,
    }).startOf("day");
    if (!leaveDate.isValid || leaveDate.toISODate() !== input.leaveDate)
      throw new ApiError(400, "INVALID_LEAVE_DATE", "Leave date is invalid");

    if (input.leaveType === "same_day") {
      if (!leaveDate.hasSame(now, "day"))
        throw new ApiError(
          400,
          "SAME_DAY_DATE_REQUIRED",
          "Same-day leave can only be requested for today",
        );
      if (!input.sameDayAcknowledged)
        throw new ApiError(
          400,
          "SAME_DAY_ACKNOWLEDGEMENT_REQUIRED",
          "Confirm that same-day leave is an urgent exception and still requires admin approval",
        );
    } else {
      if (input.sameDayAcknowledged)
        throw new ApiError(
          400,
          "INVALID_PLANNED_ACKNOWLEDGEMENT",
          "Urgent acknowledgement is only used for same-day leave",
        );
      if (leaveDate.diff(now, "hours").hours < 24)
        throw new ApiError(
          400,
          "PLANNED_NOTICE_TOO_SHORT",
          "Planned leave must be submitted at least 24 hours before the leave date",
        );
    }

    const id = randomUUID();
    const leave = await database.transaction(async (tx) => {
      const duplicate = await tx.query(
        `SELECT 1 FROM leave_requests
           WHERE user_id = $1 AND leave_date = $2 AND status IN ('pending', 'approved')`,
        [auth.id, input.leaveDate],
      );
      if (duplicate.rowCount > 0)
        throw new ApiError(
          409,
          "LEAVE_ALREADY_REQUESTED",
          "A pending or approved leave request already exists for this date",
        );
      await tx.query(
        `INSERT INTO leave_requests(
             id, user_id, leave_date, leave_type, reason, same_day_acknowledged
             , duration
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          id,
          auth.id,
          input.leaveDate,
          input.leaveType,
          input.reason,
          input.sameDayAcknowledged,
          input.duration,
        ],
      );
      await tx.query(
        `INSERT INTO audit_logs(id, actor_id, actor_name, action, target_type, target_id, metadata_json)
           VALUES ($1, $2, $3, 'leave.requested', 'leave_request', $4, $5::jsonb)`,
        [
          randomUUID(),
          auth.id,
          auth.name,
          id,
          JSON.stringify({
            leaveDate: input.leaveDate,
            leaveType: input.leaveType,
            duration: input.duration,
          }),
        ],
      );
      const row = await tx.query(`${LEAVE_SELECT} WHERE r.id = $1`, [id]);
      return mapLeave(row.rows[0]!);
    });
    response.status(201).json({ leave });
  });

  return router;
}

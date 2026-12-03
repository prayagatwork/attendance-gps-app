import { randomBytes, randomUUID } from "node:crypto";
import { Router } from "express";
import { hash } from "bcryptjs";
import { DateTime, IANAZone } from "luxon";
import { z } from "zod";
import { authenticatedUser, revokeUserSessions } from "../auth.js";
import type { Database, DbQueryable } from "../database.js";
import { ApiError } from "../errors.js";
import { AttendanceService } from "../attendance-service.js";
import { getMobileRelease } from "../mobile-release.js";
import {
  listNotificationSchedules,
  mapNotificationSchedule,
} from "../notification-schedules.js";
import { getSalarySummary } from "../salary-service.js";
import {
  CORRECTION_SELECT,
  LEAVE_SELECT,
  getPolicy,
  mapCorrection,
  mapLeave,
  mapLocation,
  mapPolicy,
  mapUser,
} from "../mappers.js";
import type { AuthenticatedRequest } from "../types.js";
import { clock, paginationQuery } from "../validation.js";

async function audit(
  tx: DbQueryable,
  actor: { id: string; name: string },
  action: string,
  targetType: string,
  targetId: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  await tx.query(
    `INSERT INTO audit_logs(id, actor_id, actor_name, action, target_type, target_id, metadata_json)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      randomUUID(),
      actor.id,
      actor.name,
      action,
      targetType,
      targetId,
      JSON.stringify(metadata),
    ],
  );
}

const locationBase = z.object({
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().min(3).max(500),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  radiusM: z.number().int().min(50).max(10_000),
  isActive: z.boolean(),
  breakStart: clock.nullable(),
  breakEnd: clock.nullable(),
});

const locationInput = locationBase
  .extend({
    isActive: z.boolean().default(true),
    breakStart: clock.nullish().transform((value) => value ?? null),
    breakEnd: clock.nullish().transform((value) => value ?? null),
  })
  .refine(
    (value) => (value.breakStart === null) === (value.breakEnd === null),
    {
      path: ["breakEnd"],
      message: "Both location break times must be set together",
    },
  );

const locationPatch = locationBase
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one location field is required",
  });

const employeeCreate = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(320),
  phone: z
    .string()
    .trim()
    .max(40)
    .nullish()
    .transform((value) => value || null),
  status: z.enum(["active", "inactive", "invited"]).default("active"),
  password: z.string().min(8).max(200).optional(),
  locationIds: z.array(z.string().uuid()).max(20).default([]),
  monthlySalary: z.number().finite().min(0).max(100_000_000).default(0),
  salaryCurrency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/)
    .default("INR"),
});

const employeePatch = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    email: z.string().trim().toLowerCase().email().max(320).optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    status: z.enum(["active", "inactive", "invited"]).optional(),
    monthlySalary: z.number().finite().min(0).max(100_000_000).optional(),
    salaryCurrency: z
      .string()
      .trim()
      .regex(/^[A-Z]{3}$/)
      .optional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one field is required",
  );

const settingsPatch = z
  .object({
    companyName: z.string().trim().min(2).max(160).optional(),
    timezone: z
      .string()
      .refine((value) => IANAZone.isValidZone(value), "Invalid IANA timezone")
      .optional(),
    shiftStart: clock.optional(),
    shiftEnd: clock.optional(),
    breakStart: clock.optional(),
    breakEnd: clock.optional(),
    dwellSeconds: z.number().int().min(30).max(3600).optional(),
    autoCloseMode: z.enum(["shift_end", "midnight"]).optional(),
    defaultRadiusM: z.number().int().min(50).max(10_000).optional(),
    minRadiusM: z.number().int().min(50).max(10_000).optional(),
    overtimeCapPercent: z.number().min(0).max(500).nullable().optional(),
    workDays: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(),
    holidayDates: z
      .array(
        z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .refine((value) => {
            const parsed = DateTime.fromISO(value, { zone: "utc" });
            return parsed.isValid && parsed.toISODate() === value;
          }, "Invalid calendar date"),
      )
      .max(366)
      .transform((dates) => [...new Set(dates)].sort())
      .optional(),
    trackabilityStaleMinutes: z.number().int().min(5).max(1440).optional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one setting is required",
  );

const mobileReleasePatch = z
  .object({
    version: z
      .string()
      .trim()
      .regex(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/)
      .optional(),
    buildNumber: z.number().int().positive().optional(),
    downloadUrl: z
      .string()
      .trim()
      .url()
      .refine((value) => value.startsWith("https://"), "HTTPS is required")
      .nullable()
      .optional(),
    releaseNotes: z.string().trim().max(2000).optional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one release field is required",
  );

const notificationScheduleInput = z.object({
  time: clock,
  message: z.string().trim().min(1).max(500),
  isActive: z.boolean().default(true),
});

const notificationSchedulePatch = notificationScheduleInput
  .partial()
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one notification field is required",
  );

async function fetchLocation(database: DbQueryable, id: string) {
  const result = await database.query(
    `SELECT l.*, (SELECT count(*)::int FROM employee_location_assignments a WHERE a.location_id = l.id) AS employee_count
     FROM locations l WHERE l.id = $1`,
    [id],
  );
  if (!result.rows[0])
    throw new ApiError(404, "LOCATION_NOT_FOUND", "Location was not found");
  return mapLocation(result.rows[0]);
}

async function fetchUser(database: DbQueryable, id: string) {
  const result = await database.query(
    `SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.created_at,
            u.monthly_salary, u.salary_currency,
            COALESCE(array_agg(a.location_id) FILTER (WHERE a.location_id IS NOT NULL), ARRAY[]::uuid[]) AS location_ids
     FROM users u LEFT JOIN employee_location_assignments a ON a.user_id = u.id
     WHERE u.id = $1 GROUP BY u.id`,
    [id],
  );
  if (!result.rows[0])
    throw new ApiError(404, "USER_NOT_FOUND", "Employee was not found");
  return mapUser(result.rows[0]);
}

export function createAdminCrudRouter(
  database: Database,
  attendance: AttendanceService,
): Router {
  const router = Router();

  router.get("/locations", async (_request, response) => {
    const rows = await database.query(
      `SELECT l.*, (SELECT count(*)::int FROM employee_location_assignments a WHERE a.location_id = l.id) AS employee_count
       FROM locations l ORDER BY l.name`,
    );
    response.json(rows.rows.map(mapLocation));
  });

  router.post("/locations", async (request: AuthenticatedRequest, response) => {
    const actor = authenticatedUser(request);
    const input = locationInput.parse(request.body);
    const policy = await getPolicy(database);
    if (input.radiusM < policy.minRadiusM)
      throw new ApiError(
        400,
        "RADIUS_TOO_SMALL",
        `Radius must be at least ${policy.minRadiusM} metres`,
      );
    const id = randomUUID();
    const location = await database.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO locations(
          id, name, address, latitude, longitude, radius_m, is_active, break_start, break_end, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          id,
          input.name,
          input.address,
          input.latitude,
          input.longitude,
          input.radiusM,
          input.isActive,
          input.breakStart,
          input.breakEnd,
          actor.id,
        ],
      );
      await audit(tx, actor, "location.created", "location", id, input);
      return fetchLocation(tx, id);
    });
    response.status(201).json(location);
  });

  router.get("/locations/:id", async (request, response) =>
    response.json(
      await fetchLocation(database, z.string().uuid().parse(request.params.id)),
    ),
  );

  router.patch(
    "/locations/:id",
    async (request: AuthenticatedRequest, response) => {
      const actor = authenticatedUser(request);
      const id = z.string().uuid().parse(request.params.id);
      const input = locationPatch.parse(request.body);
      const current = await fetchLocation(database, id);
      const policy = await getPolicy(database);
      if (input.radiusM !== undefined && input.radiusM < policy.minRadiusM)
        throw new ApiError(
          400,
          "RADIUS_TOO_SMALL",
          `Radius must be at least ${policy.minRadiusM} metres`,
        );
      const next = { ...current, ...input, required: true };
      if ((next.breakStart === null) !== (next.breakEnd === null))
        throw new ApiError(
          400,
          "BREAK_WINDOW_INCOMPLETE",
          "Both location break times must be set together",
        );
      const location = await database.transaction(async (tx) => {
        await tx.query(
          `UPDATE locations SET name = $2, address = $3, latitude = $4, longitude = $5,
          radius_m = $6, is_active = $7, break_start = $8, break_end = $9, updated_at = now()
         WHERE id = $1`,
          [
            id,
            next.name,
            next.address,
            next.latitude,
            next.longitude,
            next.radiusM,
            next.isActive,
            next.breakStart,
            next.breakEnd,
          ],
        );
        await audit(tx, actor, "location.updated", "location", id, {
          before: current,
          changes: input,
        });
        return fetchLocation(tx, id);
      });
      response.json(location);
    },
  );

  router.delete(
    "/locations/:id",
    async (request: AuthenticatedRequest, response) => {
      const actor = authenticatedUser(request);
      const id = z.string().uuid().parse(request.params.id);
      await database.transaction(async (tx) => {
        const result = await tx.query(
          "UPDATE locations SET is_active = false, updated_at = now() WHERE id = $1",
          [id],
        );
        if (result.rowCount === 0)
          throw new ApiError(
            404,
            "LOCATION_NOT_FOUND",
            "Location was not found",
          );
        await audit(tx, actor, "location.deactivated", "location", id);
      });
      response.status(204).end();
    },
  );

  router.put(
    "/locations/:id/assignments",
    async (request: AuthenticatedRequest, response) => {
      const actor = authenticatedUser(request);
      const locationId = z.string().uuid().parse(request.params.id);
      const { userIds } = z
        .object({ userIds: z.array(z.string().uuid()).max(500) })
        .parse(request.body);
      await fetchLocation(database, locationId);
      await database.transaction(async (tx) => {
        await tx.query(
          "DELETE FROM employee_location_assignments WHERE location_id = $1",
          [locationId],
        );
        for (const userId of new Set(userIds)) {
          const user = await tx.query(
            "SELECT 1 FROM users WHERE id = $1 AND role = 'employee'",
            [userId],
          );
          if (user.rowCount === 0)
            throw new ApiError(
              400,
              "INVALID_EMPLOYEE",
              `Employee ${userId} does not exist`,
            );
          await tx.query(
            "INSERT INTO employee_location_assignments(id, user_id, location_id) VALUES ($1, $2, $3)",
            [randomUUID(), userId, locationId],
          );
        }
        await audit(
          tx,
          actor,
          "location.assignments_replaced",
          "location",
          locationId,
          { userIds: [...new Set(userIds)] },
        );
      });
      response.json(await fetchLocation(database, locationId));
    },
  );

  router.get("/employees", async (request, response) => {
    const query = paginationQuery
      .extend({
        search: z.string().trim().max(120).optional(),
        status: z.enum(["active", "inactive", "invited"]).optional(),
      })
      .parse(request.query);
    const conditions = ["u.role = 'employee'"];
    const values: unknown[] = [];
    if (query.search) {
      values.push(`%${query.search}%`);
      conditions.push(
        `(u.name ILIKE $${values.length} OR u.email ILIKE $${values.length})`,
      );
    }
    if (query.status) {
      values.push(query.status);
      conditions.push(`u.status = $${values.length}`);
    }
    const where = conditions.join(" AND ");
    const count = await database.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM users u WHERE ${where}`,
      values,
    );
    values.push(query.pageSize, (query.page - 1) * query.pageSize);
    const rows = await database.query(
      `SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.created_at,
              u.monthly_salary, u.salary_currency,
              COALESCE(array_agg(a.location_id) FILTER (WHERE a.location_id IS NOT NULL), ARRAY[]::uuid[]) AS location_ids
       FROM users u LEFT JOIN employee_location_assignments a ON a.user_id = u.id
       WHERE ${where} GROUP BY u.id ORDER BY u.name LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    response.json({
      items: rows.rows.map(mapUser),
      total: Number(count.rows[0]?.count ?? 0),
      page: query.page,
      pageSize: query.pageSize,
    });
  });

  router.post("/employees", async (request: AuthenticatedRequest, response) => {
    const actor = authenticatedUser(request);
    const input = employeeCreate.parse(request.body);
    const id = randomUUID();
    const temporaryPassword =
      input.password ?? `Fm!${randomBytes(9).toString("base64url")}`;
    const passwordHash = await hash(temporaryPassword, 12);
    const employee = await database.transaction(async (tx) => {
      try {
        await tx.query(
          `INSERT INTO users(
             id, name, email, phone, password_hash, role, status,
             monthly_salary, salary_currency
           ) VALUES ($1, $2, $3, $4, $5, 'employee', $6, $7, $8)`,
          [
            id,
            input.name,
            input.email,
            input.phone,
            passwordHash,
            input.status,
            input.monthlySalary,
            input.salaryCurrency,
          ],
        );
      } catch (error) {
        if (error instanceof Error && error.message.includes("unique"))
          throw new ApiError(
            409,
            "EMAIL_EXISTS",
            "An account with this email already exists",
          );
        throw error;
      }
      for (const locationId of new Set(input.locationIds)) {
        const location = await tx.query(
          "SELECT 1 FROM locations WHERE id = $1",
          [locationId],
        );
        if (location.rowCount === 0)
          throw new ApiError(
            400,
            "INVALID_LOCATION",
            `Location ${locationId} does not exist`,
          );
        await tx.query(
          "INSERT INTO employee_location_assignments(id, user_id, location_id) VALUES ($1, $2, $3)",
          [randomUUID(), id, locationId],
        );
      }
      await audit(tx, actor, "employee.created", "user", id, {
        email: input.email,
        status: input.status,
        locationIds: input.locationIds,
        monthlySalary: input.monthlySalary,
        salaryCurrency: input.salaryCurrency,
      });
      return fetchUser(tx, id);
    });
    response.status(201).json({
      employee,
      temporaryPassword: input.password ? null : temporaryPassword,
    });
  });

  router.get("/employees/:id", async (request, response) =>
    response.json(
      await fetchUser(database, z.string().uuid().parse(request.params.id)),
    ),
  );

  router.patch(
    "/employees/:id",
    async (request: AuthenticatedRequest, response) => {
      const actor = authenticatedUser(request);
      const id = z.string().uuid().parse(request.params.id);
      const input = employeePatch.parse(request.body);
      const current = await fetchUser(database, id);
      const next = { ...current, ...input };
      const employee = await database.transaction(async (tx) => {
        await tx.query(
          `UPDATE users SET name = $2, email = $3, phone = $4, status = $5,
             monthly_salary = $6, salary_currency = $7, updated_at = now()
           WHERE id = $1 AND role = 'employee'`,
          [
            id,
            next.name,
            next.email,
            next.phone,
            next.status,
            next.monthlySalary,
            next.salaryCurrency,
          ],
        );
        if (next.status !== "active") {
          await revokeUserSessions(tx, id, "account_inactive");
        }
        await audit(tx, actor, "employee.updated", "user", id, {
          before: current,
          changes: input,
        });
        return fetchUser(tx, id);
      });
      response.json(employee);
    },
  );

  router.delete(
    "/employees/:id",
    async (request: AuthenticatedRequest, response) => {
      const actor = authenticatedUser(request);
      const id = z.string().uuid().parse(request.params.id);
      await database.transaction(async (tx) => {
        const result = await tx.query(
          "UPDATE users SET status = 'inactive', updated_at = now() WHERE id = $1 AND role = 'employee'",
          [id],
        );
        if (result.rowCount === 0)
          throw new ApiError(404, "USER_NOT_FOUND", "Employee was not found");
        await revokeUserSessions(tx, id, "account_inactive");
        await audit(tx, actor, "employee.deactivated", "user", id);
      });
      response.status(204).end();
    },
  );

  router.put(
    "/employees/:id/assignments",
    async (request: AuthenticatedRequest, response) => {
      const actor = authenticatedUser(request);
      const userId = z.string().uuid().parse(request.params.id);
      const { locationIds } = z
        .object({ locationIds: z.array(z.string().uuid()).max(20) })
        .parse(request.body);
      await fetchUser(database, userId);
      await database.transaction(async (tx) => {
        await tx.query(
          "DELETE FROM employee_location_assignments WHERE user_id = $1",
          [userId],
        );
        for (const locationId of new Set(locationIds)) {
          const location = await tx.query(
            "SELECT 1 FROM locations WHERE id = $1",
            [locationId],
          );
          if (location.rowCount === 0)
            throw new ApiError(
              400,
              "INVALID_LOCATION",
              `Location ${locationId} does not exist`,
            );
          await tx.query(
            "INSERT INTO employee_location_assignments(id, user_id, location_id) VALUES ($1, $2, $3)",
            [randomUUID(), userId, locationId],
          );
        }
        await audit(
          tx,
          actor,
          "employee.assignments_replaced",
          "user",
          userId,
          { locationIds: [...new Set(locationIds)] },
        );
      });
      response.json(await fetchUser(database, userId));
    },
  );

  router.post(
    "/employees/:id/reset-credentials",
    async (request: AuthenticatedRequest, response) => {
      const actor = authenticatedUser(request);
      const userId = z.string().uuid().parse(request.params.id);
      const {
        temporaryPassword = `Fm!${randomBytes(9).toString("base64url")}`,
      } = z
        .object({ temporaryPassword: z.string().min(8).max(200).optional() })
        .parse(request.body);
      const passwordHash = await hash(temporaryPassword, 12);
      await database.transaction(async (tx) => {
        const result = await tx.query(
          "UPDATE users SET password_hash = $2, status = 'active', updated_at = now() WHERE id = $1 AND role = 'employee'",
          [userId, passwordHash],
        );
        if (result.rowCount === 0)
          throw new ApiError(404, "USER_NOT_FOUND", "Employee was not found");
        await revokeUserSessions(tx, userId, "credentials_reset");
        await audit(tx, actor, "employee.credentials_reset", "user", userId);
      });
      response.json({ temporaryPassword });
    },
  );

  router.get("/employees/:id/salary", async (request, response) => {
    const userId = z.string().uuid().parse(request.params.id);
    response.json(await getSalarySummary(database, userId));
  });

  router.get("/corrections", async (request, response) => {
    const query = paginationQuery
      .extend({
        status: z.enum(["pending", "approved", "rejected"]).optional(),
        userId: z.string().uuid().optional(),
      })
      .parse(request.query);
    const conditions: string[] = [];
    const values: unknown[] = [];
    if (query.status) {
      values.push(query.status);
      conditions.push(`c.status = $${values.length}`);
    }
    if (query.userId) {
      values.push(query.userId);
      conditions.push(`c.user_id = $${values.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const count = await database.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM correction_requests c ${where}`,
      values,
    );
    values.push(query.pageSize, (query.page - 1) * query.pageSize);
    const rows = await database.query(
      `${CORRECTION_SELECT} ${where} ORDER BY c.created_at DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    response.json({
      items: rows.rows.map(mapCorrection),
      total: Number(count.rows[0]?.count ?? 0),
      page: query.page,
      pageSize: query.pageSize,
    });
  });

  router.patch(
    "/corrections/:id",
    async (request: AuthenticatedRequest, response) => {
      const actor = authenticatedUser(request);
      const correctionId = z.string().uuid().parse(request.params.id);
      const input = z
        .object({
          decision: z.enum(["approved", "rejected"]),
          reviewNote: z
            .string()
            .trim()
            .max(1000)
            .nullish()
            .transform((value) => value ?? null),
        })
        .parse(request.body);
      response.json(
        await attendance.reviewCorrection({ correctionId, actor, ...input }),
      );
    },
  );

  router.get("/leaves", async (request, response) => {
    const query = paginationQuery
      .extend({
        status: z.enum(["pending", "approved", "rejected"]).optional(),
        leaveType: z.enum(["planned", "same_day"]).optional(),
        userId: z.string().uuid().optional(),
      })
      .parse(request.query);
    const conditions: string[] = [];
    const values: unknown[] = [];
    if (query.status) {
      values.push(query.status);
      conditions.push(`r.status = $${values.length}`);
    }
    if (query.leaveType) {
      values.push(query.leaveType);
      conditions.push(`r.leave_type = $${values.length}`);
    }
    if (query.userId) {
      values.push(query.userId);
      conditions.push(`r.user_id = $${values.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const count = await database.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM leave_requests r ${where}`,
      values,
    );
    values.push(query.pageSize, (query.page - 1) * query.pageSize);
    const rows = await database.query(
      `${LEAVE_SELECT} ${where}
       ORDER BY CASE WHEN r.status = 'pending' AND r.leave_type = 'same_day' THEN 0 ELSE 1 END,
                r.created_at DESC
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    response.json({
      items: rows.rows.map(mapLeave),
      total: Number(count.rows[0]?.count ?? 0),
      page: query.page,
      pageSize: query.pageSize,
    });
  });

  router.patch(
    "/leaves/:id",
    async (request: AuthenticatedRequest, response) => {
      const actor = authenticatedUser(request);
      const leaveId = z.string().uuid().parse(request.params.id);
      const input = z
        .object({
          decision: z.enum(["approved", "rejected"]),
          reviewNote: z
            .string()
            .trim()
            .max(1000)
            .nullish()
            .transform((value) => value || null),
        })
        .parse(request.body);

      const leave = await database.transaction(async (tx) => {
        const current = await tx.query(
          `${LEAVE_SELECT} WHERE r.id = $1 FOR UPDATE OF r`,
          [leaveId],
        );
        if (!current.rows[0])
          throw new ApiError(
            404,
            "LEAVE_NOT_FOUND",
            "Leave request was not found",
          );
        const existing = mapLeave(current.rows[0]);
        if (existing.status !== "pending")
          throw new ApiError(
            409,
            "LEAVE_ALREADY_REVIEWED",
            "Leave request has already been reviewed",
          );
        if (
          (input.decision === "rejected" ||
            existing.leaveType === "same_day") &&
          !input.reviewNote
        )
          throw new ApiError(
            400,
            "REVIEW_NOTE_REQUIRED",
            existing.leaveType === "same_day"
              ? "A review note is required for every same-day leave decision"
              : "A review note is required when rejecting leave",
          );

        await tx.query(
          `UPDATE leave_requests
           SET status = $2, review_note = $3, reviewed_by = $4,
               reviewed_at = now(), updated_at = now()
           WHERE id = $1`,
          [leaveId, input.decision, input.reviewNote, actor.id],
        );
        await audit(
          tx,
          actor,
          `leave.${input.decision}`,
          "leave_request",
          leaveId,
          {
            employeeId: existing.userId,
            leaveDate: existing.leaveDate,
            leaveType: existing.leaveType,
            reviewNote: input.reviewNote,
          },
        );
        const updated = await tx.query(`${LEAVE_SELECT} WHERE r.id = $1`, [
          leaveId,
        ]);
        return mapLeave(updated.rows[0]!);
      });
      response.json(leave);
    },
  );

  router.get("/settings", async (_request, response) =>
    response.json(await getPolicy(database)),
  );

  router.patch("/settings", async (request: AuthenticatedRequest, response) => {
    const actor = authenticatedUser(request);
    const input = settingsPatch.parse(request.body);
    const current = await getPolicy(database);
    const next = { ...current, ...input };
    if (next.defaultRadiusM < next.minRadiusM)
      throw new ApiError(
        400,
        "INVALID_RADIUS_POLICY",
        "Default radius cannot be less than minimum radius",
      );
    const policy = await database.transaction(async (tx) => {
      const row = await tx.query(
        `UPDATE attendance_policy SET
          company_name = $1, timezone = $2, shift_start = $3, shift_end = $4,
          break_start = $5, break_end = $6, dwell_seconds = $7, auto_close_mode = $8,
          default_radius_m = $9, min_radius_m = $10, overtime_cap_percent = $11,
          work_days = $12, holiday_dates = $13, trackability_stale_minutes = $14, updated_by = $15, updated_at = now()
         WHERE singleton = true RETURNING *`,
        [
          next.companyName,
          next.timezone,
          next.shiftStart,
          next.shiftEnd,
          next.breakStart,
          next.breakEnd,
          next.dwellSeconds,
          next.autoCloseMode,
          next.defaultRadiusM,
          next.minRadiusM,
          next.overtimeCapPercent,
          next.workDays,
          next.holidayDates,
          next.trackabilityStaleMinutes,
          actor.id,
        ],
      );
      await audit(
        tx,
        actor,
        "settings.updated",
        "attendance_policy",
        "company",
        { before: current, changes: input },
      );
      return mapPolicy(row.rows[0]!);
    });
    response.json(policy);
  });

  router.get("/mobile-release", async (_request, response) =>
    response.json(await getMobileRelease(database)),
  );

  router.patch(
    "/mobile-release",
    async (request: AuthenticatedRequest, response) => {
      const actor = authenticatedUser(request);
      const input = mobileReleasePatch.parse(request.body);
      const current = await getMobileRelease(database);
      if (!current)
        throw new ApiError(
          500,
          "MOBILE_RELEASE_MISSING",
          "Mobile release settings are unavailable",
        );
      const next = { ...current, ...input };
      const release = await database.transaction(async (tx) => {
        await tx.query(
          `UPDATE mobile_release SET version = $1, build_number = $2, download_url = $3,
             required = $4, release_notes = $5, updated_by = $6, updated_at = now()
           WHERE singleton = true`,
          [
            next.version,
            next.buildNumber,
            next.downloadUrl,
            true,
            next.releaseNotes,
            actor.id,
          ],
        );
        await audit(
          tx,
          actor,
          "mobile_release.updated",
          "mobile_release",
          "android",
          { before: current, changes: input },
        );
        return getMobileRelease(tx);
      });
      response.json(release);
    },
  );

  router.get("/notification-schedules", async (_request, response) =>
    response.json(await listNotificationSchedules(database)),
  );

  router.post(
    "/notification-schedules",
    async (request: AuthenticatedRequest, response) => {
      const actor = authenticatedUser(request);
      const input = notificationScheduleInput.parse(request.body);
      const id = randomUUID();
      const schedule = await database.transaction(async (tx) => {
        const result = await tx.query<Record<string, unknown>>(
          `INSERT INTO notification_schedules(
             id, time, message, is_active, created_by, updated_by
           ) VALUES ($1, $2, $3, $4, $5, $5)
           RETURNING id, time, message, is_active, created_at, updated_at`,
          [id, input.time, input.message, input.isActive, actor.id],
        );
        await audit(
          tx,
          actor,
          "notification_schedule.created",
          "notification_schedule",
          id,
          input,
        );
        return mapNotificationSchedule(result.rows[0]!);
      });
      response.status(201).json(schedule);
    },
  );

  router.patch(
    "/notification-schedules/:id",
    async (request: AuthenticatedRequest, response) => {
      const actor = authenticatedUser(request);
      const id = z.string().uuid().parse(request.params.id);
      const input = notificationSchedulePatch.parse(request.body);
      const existing = await database.query<Record<string, unknown>>(
        `SELECT id, time, message, is_active, created_at, updated_at
         FROM notification_schedules WHERE id = $1`,
        [id],
      );
      if (!existing.rows[0])
        throw new ApiError(
          404,
          "NOTIFICATION_SCHEDULE_NOT_FOUND",
          "Notification schedule was not found",
        );
      const current = mapNotificationSchedule(existing.rows[0]);
      const next = { ...current, ...input };
      const schedule = await database.transaction(async (tx) => {
        const result = await tx.query<Record<string, unknown>>(
          `UPDATE notification_schedules SET time = $2, message = $3,
             is_active = $4, updated_by = $5, updated_at = now()
           WHERE id = $1
           RETURNING id, time, message, is_active, created_at, updated_at`,
          [id, next.time, next.message, next.isActive, actor.id],
        );
        await audit(
          tx,
          actor,
          "notification_schedule.updated",
          "notification_schedule",
          id,
          { before: current, changes: input },
        );
        return mapNotificationSchedule(result.rows[0]!);
      });
      response.json(schedule);
    },
  );

  router.delete(
    "/notification-schedules/:id",
    async (request: AuthenticatedRequest, response) => {
      const actor = authenticatedUser(request);
      const id = z.string().uuid().parse(request.params.id);
      await database.transaction(async (tx) => {
        const deleted = await tx.query(
          "DELETE FROM notification_schedules WHERE id = $1 RETURNING id",
          [id],
        );
        if (deleted.rowCount === 0)
          throw new ApiError(
            404,
            "NOTIFICATION_SCHEDULE_NOT_FOUND",
            "Notification schedule was not found",
          );
        await audit(
          tx,
          actor,
          "notification_schedule.deleted",
          "notification_schedule",
          id,
        );
      });
      response.status(204).send();
    },
  );

  return router;
}

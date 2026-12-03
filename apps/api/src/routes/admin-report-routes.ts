import { Router } from "express";
import { DateTime } from "luxon";
import PDFDocument from "pdfkit";
import type { SalarySummary } from "@fieldmark/shared";
import { z } from "zod";
import { authenticatedUser } from "../auth.js";
import { AttendanceService } from "../attendance-service.js";
import type { Database } from "../database.js";
import {
  ATTENDANCE_SELECT,
  getPolicy,
  iso,
  mapAttendance,
  mapTrackability,
} from "../mappers.js";
import type { AttendanceRow, AuthenticatedRequest, Policy } from "../types.js";
import { dateRangeToUtc, paginationQuery } from "../validation.js";
import { aggregateAttendance } from "../reporting.js";
import { getSalarySummary } from "../salary-service.js";

const reportFilters = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  userId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  status: z
    .enum(["open", "closed", "auto_closed", "corrected", "disputed"])
    .optional(),
  search: z.string().trim().max(120).optional(),
});

function buildAttendanceWhere(
  query: z.infer<typeof reportFilters>,
  policy: Policy,
): { where: string; values: unknown[] } {
  const range = dateRangeToUtc(query.from, query.to, policy.timezone);
  const conditions: string[] = [];
  const values: unknown[] = [];
  if (range.from) {
    values.push(range.from);
    conditions.push(`s.in_time >= $${values.length}`);
  }
  if (range.toExclusive) {
    values.push(range.toExclusive);
    conditions.push(`s.in_time < $${values.length}`);
  }
  if (query.userId) {
    values.push(query.userId);
    conditions.push(`s.user_id = $${values.length}`);
  }
  if (query.locationId) {
    values.push(query.locationId);
    conditions.push(`s.location_id = $${values.length}`);
  }
  if (query.status) {
    values.push(query.status);
    conditions.push(`s.status = $${values.length}`);
  }
  if (query.search) {
    values.push(`%${query.search}%`);
    conditions.push(
      `(u.name ILIKE $${values.length} OR u.email ILIKE $${values.length})`,
    );
  }
  return {
    where: conditions.length ? `WHERE ${conditions.join(" AND ")}` : "",
    values,
  };
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

interface PayrollExportRow extends SalarySummary {
  employeeName: string;
  employeeEmail: string;
}

function money(value: number, currency: string): string {
  return `${currency} ${value.toFixed(2)}`;
}

function sessionsCsv(
  rows: ReturnType<typeof mapAttendance>[],
  payroll: PayrollExportRow[],
): string {
  const payrollHeader = [
    "Employee",
    "Email",
    "Month",
    "Assigned income",
    "Total working days",
    "Off days",
    "Public holidays",
    "Approved full-day leave",
    "Approved half-day leave",
    "Payable day equivalent",
    "Total deduction",
    "Total to pay",
  ];
  const payrollLines = payroll.map((row) =>
    [
      row.employeeName,
      row.employeeEmail,
      row.month,
      money(row.monthlySalary, row.currency),
      row.workingDays,
      row.weeklyOffDays,
      row.publicHolidays,
      row.approvedFullDayLeaves,
      row.approvedHalfDayLeaves,
      row.payableDayEquivalent,
      money(row.projectedDeduction, row.currency),
      money(row.projectedPayable, row.currency),
    ]
      .map(csvCell)
      .join(","),
  );
  const header = [
    "Employee",
    "Email",
    "Date",
    "Location",
    "In time",
    "Out time",
    "Duration seconds",
    "Efficient seconds",
    "Efficiency %",
    "Status",
    "Source",
    "Close reason",
    "Needs review",
  ];
  const lines = rows.map((row) => {
    const duration = row.outTime
      ? Math.max(
          0,
          Math.round(
            (new Date(row.outTime).valueOf() - new Date(row.inTime).valueOf()) /
              1000,
          ),
        )
      : "";
    return [
      row.employeeName,
      row.employeeEmail,
      row.inTime.slice(0, 10),
      row.locationName,
      row.inTime,
      row.outTime,
      duration,
      row.efficientSeconds,
      row.efficiencyPercent,
      row.status,
      row.source,
      row.closeReason,
      row.needsReview,
    ]
      .map(csvCell)
      .join(",");
  });
  return `\uFEFF${[
    "Monthly payroll summary",
    payrollHeader.join(","),
    ...payrollLines,
    "",
    "Attendance details",
    header.join(","),
    ...lines,
  ].join("\r\n")}\r\n`;
}

async function sessionsPdf(
  rows: ReturnType<typeof mapAttendance>[],
  policy: Policy,
  payroll: PayrollExportRow[],
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({
      size: "A4",
      layout: "landscape",
      margin: 32,
      bufferPages: true,
    });
    const chunks: Buffer[] = [];
    document.on("data", (chunk: Buffer) => chunks.push(chunk));
    document.on("error", reject);
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document
      .fontSize(18)
      .text(`${policy.companyName} - Monthly attendance & salary`);
    document
      .moveDown(0.25)
      .fontSize(8)
      .fillColor("#555")
      .text(
        `Generated ${DateTime.now().setZone(policy.timezone).toFormat("dd LLL yyyy, HH:mm ZZZZ")}`,
      );
    document.moveDown().fillColor("#111");
    document
      .font("Helvetica-Bold")
      .fontSize(11)
      .text("Monthly payroll summary");
    document.moveDown(0.45);
    const payrollWidths = [120, 75, 48, 48, 52, 52, 45, 65, 78];
    const payrollHeaders = [
      "Employee",
      "Assigned income",
      "Working",
      "Off",
      "Holidays",
      "Full leave",
      "Half",
      "Payable days",
      "Total to pay",
    ];
    const renderPayrollRow = (cells: string[], bold = false) => {
      if (document.y > 535) document.addPage();
      const y = document.y;
      document.font(bold ? "Helvetica-Bold" : "Helvetica");
      cells.forEach((cell, index) =>
        document
          .fontSize(7)
          .text(
            cell,
            32 +
              payrollWidths
                .slice(0, index)
                .reduce((sum, width) => sum + width, 0),
            y,
            {
              width: payrollWidths[index]! - 5,
              height: 24,
              ellipsis: true,
            },
          ),
      );
      document.y = y + 26;
      document
        .moveTo(32, document.y - 2)
        .lineTo(
          32 + payrollWidths.reduce((sum, width) => sum + width, 0),
          document.y - 2,
        )
        .strokeColor("#dddddd")
        .stroke();
    };
    renderPayrollRow(payrollHeaders, true);
    for (const row of payroll) {
      renderPayrollRow([
        row.employeeName,
        money(row.monthlySalary, row.currency),
        String(row.workingDays),
        String(row.weeklyOffDays),
        String(row.publicHolidays),
        String(row.approvedFullDayLeaves),
        String(row.approvedHalfDayLeaves),
        `${row.payableDayEquivalent}/${row.workingDays}`,
        money(row.projectedPayable, row.currency),
      ]);
    }
    if (payroll.length === 0)
      document
        .font("Helvetica")
        .fontSize(8)
        .text("No employees match this report.");

    document.addPage();
    document.font("Helvetica-Bold").fontSize(11).text("Attendance details");
    document.moveDown(0.45).fillColor("#111");
    const widths = [100, 92, 80, 105, 105, 60, 58, 72];
    const headers = [
      "Employee",
      "Location",
      "In",
      "Out",
      "Duration",
      "Eff. %",
      "Status",
      "Review",
    ];
    const renderRow = (cells: string[], bold = false) => {
      if (document.y > 545) document.addPage();
      const y = document.y;
      if (bold) document.font("Helvetica-Bold");
      else document.font("Helvetica");
      cells.forEach((cell, index) =>
        document
          .fontSize(7)
          .text(
            cell,
            32 + widths.slice(0, index).reduce((sum, width) => sum + width, 0),
            y,
            { width: widths[index]! - 5, height: 22, ellipsis: true },
          ),
      );
      document.y = y + 24;
      document
        .moveTo(32, document.y - 2)
        .lineTo(808, document.y - 2)
        .strokeColor("#dddddd")
        .stroke();
    };
    renderRow(headers, true);
    for (const row of rows) {
      const durationSeconds = row.outTime
        ? Math.max(
            0,
            Math.round(
              (new Date(row.outTime).valueOf() -
                new Date(row.inTime).valueOf()) /
                1000,
            ),
          )
        : 0;
      renderRow([
        row.employeeName,
        row.locationName,
        DateTime.fromISO(row.inTime)
          .setZone(policy.timezone)
          .toFormat("dd LLL HH:mm"),
        row.outTime
          ? DateTime.fromISO(row.outTime)
              .setZone(policy.timezone)
              .toFormat("dd LLL HH:mm")
          : "Open",
        `${Math.floor(durationSeconds / 3600)}h ${Math.floor((durationSeconds % 3600) / 60)}m`,
        row.efficiencyPercent.toFixed(1),
        row.status.replaceAll("_", " "),
        row.needsReview ? "Needs review" : "",
      ]);
    }
    document.end();
  });
}

export function createAdminReportRouter(
  database: Database,
  attendance: AttendanceService,
): Router {
  const router = Router();

  router.get("/attendance", async (request, response) => {
    const query = paginationQuery.merge(reportFilters).parse(request.query);
    const policy = await getPolicy(database);
    const filter = buildAttendanceWhere(query, policy);
    const count = await database.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM attendance_sessions s JOIN users u ON u.id = s.user_id ${filter.where}`,
      filter.values,
    );
    const values = [
      ...filter.values,
      query.pageSize,
      (query.page - 1) * query.pageSize,
    ];
    const rows = await database.query<AttendanceRow>(
      `${ATTENDANCE_SELECT} ${filter.where} ORDER BY s.in_time DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    response.json({
      items: rows.rows.map(mapAttendance),
      total: Number(count.rows[0]?.count ?? 0),
      page: query.page,
      pageSize: query.pageSize,
    });
  });

  router.patch(
    "/attendance/:id",
    async (request: AuthenticatedRequest, response) => {
      const actor = authenticatedUser(request);
      const sessionId = z.string().uuid().parse(request.params.id);
      const input = z
        .object({
          inTime: z.string().datetime({ offset: true }),
          outTime: z.string().datetime({ offset: true }),
          locationId: z.string().uuid().optional(),
          excludedSeconds: z.number().int().min(0).max(86_400).optional(),
          disputed: z.boolean().optional(),
          reason: z.string().trim().min(5).max(1000),
        })
        .refine((value) => new Date(value.outTime) >= new Date(value.inTime), {
          path: ["outTime"],
          message: "Out time must follow in time",
        })
        .parse(request.body);
      response.json(
        await attendance.adminOverride({ sessionId, actor, ...input }),
      );
    },
  );

  router.post("/attendance/auto-close", async (_request, response) => {
    response.json({ closed: await attendance.autoCloseDue() });
  });

  router.get("/reports/summary", async (request, response) => {
    const query = reportFilters.parse(request.query);
    const policy = await getPolicy(database);
    const filter = buildAttendanceWhere(query, policy);
    const result = await database.query<AttendanceRow>(
      `${ATTENDANCE_SELECT} ${filter.where}`,
      filter.values,
    );
    const summary = aggregateAttendance(
      result.rows.map(mapAttendance),
      policy.timezone,
    );
    response.json({
      totalSessions: summary.totalSessions,
      totalEmployees: summary.totalEmployees,
      totalDurationSeconds: summary.totalDurationSeconds,
      totalEfficientSeconds: summary.totalEfficientSeconds,
      averageEfficiencyPercent: summary.averageEfficiencyPercent,
    });
  });

  router.get("/audit", async (request, response) => {
    const query = paginationQuery
      .extend({
        actorId: z.string().uuid().optional(),
        action: z.string().trim().max(120).optional(),
      })
      .parse(request.query);
    const conditions: string[] = [];
    const values: unknown[] = [];
    if (query.actorId) {
      values.push(query.actorId);
      conditions.push(`actor_id = $${values.length}`);
    }
    if (query.action) {
      values.push(`${query.action}%`);
      conditions.push(`action ILIKE $${values.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const count = await database.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit_logs ${where}`,
      values,
    );
    values.push(query.pageSize, (query.page - 1) * query.pageSize);
    const rows = await database.query(
      `SELECT * FROM audit_logs ${where} ORDER BY created_at DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    response.json({
      items: rows.rows.map((row) => ({
        id: String(row.id),
        actorId: row.actor_id === null ? null : String(row.actor_id),
        actorName: String(row.actor_name),
        action: String(row.action),
        targetType: String(row.target_type),
        targetId: String(row.target_id),
        metadata: (row.metadata_json ?? {}) as Record<string, unknown>,
        createdAt: iso(row.created_at as string | Date)!,
      })),
      total: Number(count.rows[0]?.count ?? 0),
      page: query.page,
      pageSize: query.pageSize,
    });
  });

  router.get("/reports/export", async (request, response) => {
    const query = reportFilters
      .extend({ format: z.enum(["csv", "pdf"]).default("csv") })
      .parse(request.query);
    const policy = await getPolicy(database);
    const filter = buildAttendanceWhere(query, policy);
    const result = await database.query<AttendanceRow>(
      `${ATTENDANCE_SELECT} ${filter.where} ORDER BY s.in_time DESC LIMIT 10000`,
      filter.values,
    );
    const rows = result.rows.map(mapAttendance);
    const now = DateTime.now().setZone(policy.timezone);
    let reportMonth = now;
    if (query.from) {
      const requestedMonth = DateTime.fromISO(query.from, {
        zone: policy.timezone,
      });
      if (requestedMonth.isValid) reportMonth = requestedMonth;
    }
    const salaryReference = reportMonth.hasSame(now, "month")
      ? now
      : reportMonth < now
        ? reportMonth.endOf("month")
        : reportMonth.startOf("month");
    const employeeConditions = ["role = 'employee'"];
    const employeeValues: unknown[] = [];
    if (query.userId) {
      employeeValues.push(query.userId);
      employeeConditions.push(`id = $${employeeValues.length}`);
    }
    if (query.search) {
      employeeValues.push(`%${query.search}%`);
      employeeConditions.push(
        `(name ILIKE $${employeeValues.length} OR email ILIKE $${employeeValues.length})`,
      );
    }
    if (query.locationId) {
      employeeValues.push(query.locationId);
      employeeConditions.push(
        `EXISTS (
          SELECT 1 FROM employee_location_assignments a
          WHERE a.user_id = users.id AND a.location_id = $${employeeValues.length}
        )`,
      );
    }
    const employees = await database.query<{
      id: string;
      name: string;
      email: string;
    }>(
      `SELECT id, name, email FROM users
       WHERE ${employeeConditions.join(" AND ")} ORDER BY name`,
      employeeValues,
    );
    const payroll = await Promise.all(
      employees.rows.map(async (employee) => ({
        ...(await getSalarySummary(database, employee.id, salaryReference)),
        employeeName: employee.name,
        employeeEmail: employee.email,
      })),
    );
    const date = DateTime.now().setZone(policy.timezone).toFormat("yyyy-LL-dd");
    if (query.format === "csv") {
      response.set({
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="attendance-${date}.csv"`,
      });
      response.send(sessionsCsv(rows, payroll));
      return;
    }
    const pdf = await sessionsPdf(rows, policy, payroll);
    response.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="attendance-${date}.pdf"`,
    });
    response.send(pdf);
  });

  router.get("/dashboard", async (_request, response) => {
    await attendance.autoCloseDue();
    const policy = await getPolicy(database);
    const now = DateTime.now().setZone(policy.timezone);
    const todayStart = now.startOf("day").toUTC().toISO()!;
    const tomorrowStart = now.plus({ days: 1 }).startOf("day").toUTC().toISO()!;
    const expectedTodayResult = await database.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM users WHERE role = 'employee' AND status = 'active'",
    );
    const expectedToday = policy.workDays.includes(now.weekday)
      ? Number(expectedTodayResult.rows[0]?.count ?? 0)
      : 0;
    const [
      liveRows,
      attendedRows,
      correctionCount,
      autoClosedCount,
      trackabilityRows,
      todaySessions,
      recentSessions,
    ] = await Promise.all([
      database.query<AttendanceRow & Record<string, unknown>>(
        `${ATTENDANCE_SELECT.replace("SELECT s.*", "SELECT s.*, t.state AS track_state, t.last_sync_at, t.last_heartbeat_at")}
         LEFT JOIN device_trackability t ON t.user_id = s.user_id WHERE s.status = 'open' ORDER BY s.in_time`,
      ),
      database.query<{ count: string }>(
        "SELECT count(DISTINCT user_id)::text AS count FROM attendance_sessions WHERE in_time >= $1 AND in_time < $2",
        [todayStart, tomorrowStart],
      ),
      database.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM correction_requests WHERE status = 'pending'",
      ),
      database.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM attendance_sessions WHERE status = 'auto_closed' AND needs_review = true",
      ),
      database.query(
        `SELECT t.*, u.name AS employee_name FROM device_trackability t JOIN users u ON u.id = t.user_id
         WHERE u.role = 'employee' AND u.status = 'active'`,
      ),
      database.query<AttendanceRow>(
        `${ATTENDANCE_SELECT} WHERE s.in_time >= $1 AND s.in_time < $2`,
        [todayStart, tomorrowStart],
      ),
      database.query<AttendanceRow>(
        `${ATTENDANCE_SELECT} WHERE s.in_time >= $1 ORDER BY s.in_time`,
        [now.minus({ days: 6 }).startOf("day").toUTC().toISO()],
      ),
    ]);

    const staleBefore = Date.now() - policy.trackabilityStaleMinutes * 60_000;
    const trackability = trackabilityRows.rows
      .map(mapTrackability)
      .map((row) => {
        const last = row.lastHeartbeatAt ?? row.lastSyncAt;
        return last && new Date(last).valueOf() < staleBefore
          ? { ...row, state: "stale" as const }
          : row;
      });
    const notTrackable = trackability.filter(
      (row) => row.state !== "trackable",
    ).length;
    const live = liveRows.rows.map((raw) => {
      const session = mapAttendance(raw);
      const device = trackability.find(
        (item) => item.userId === session.userId,
      );
      return {
        sessionId: session.id,
        userId: session.userId,
        employeeName: session.employeeName,
        employeeEmail: session.employeeEmail,
        locationId: session.locationId,
        locationName: session.locationName,
        since: session.inTime,
        elapsedSeconds: Math.max(
          0,
          Math.round((Date.now() - new Date(session.inTime).valueOf()) / 1000),
        ),
        trackability: device?.state ?? "unknown",
        lastSyncAt: device?.lastSyncAt ?? null,
      };
    });

    const trend = new Map<
      string,
      {
        users: Set<string>;
        efficient: number;
        scheduledByUser: Map<string, number>;
      }
    >();
    for (let offset = 6; offset >= 0; offset -= 1)
      trend.set(now.minus({ days: offset }).toISODate()!, {
        users: new Set(),
        efficient: 0,
        scheduledByUser: new Map(),
      });
    for (const raw of recentSessions.rows) {
      const row = mapAttendance(raw);
      const date = DateTime.fromISO(row.inTime)
        .setZone(policy.timezone)
        .toISODate()!;
      const bucket = trend.get(date);
      if (!bucket) continue;
      bucket.users.add(row.userId);
      bucket.efficient += row.efficientSeconds;
      bucket.scheduledByUser.set(
        row.userId,
        Math.max(
          bucket.scheduledByUser.get(row.userId) ?? 0,
          row.scheduledShiftSeconds,
        ),
      );
    }
    const dailyTrend = [...trend.entries()].map(([date, bucket]) => ({
      date,
      attendancePercent:
        expectedToday === 0
          ? 0
          : Math.round((bucket.users.size / expectedToday) * 10000) / 100,
      efficiencyPercent:
        [...bucket.scheduledByUser.values()].reduce(
          (sum, value) => sum + value,
          0,
        ) === 0
          ? 0
          : Math.round(
              (bucket.efficient /
                [...bucket.scheduledByUser.values()].reduce(
                  (sum, value) => sum + value,
                  0,
                )) *
                10000,
            ) / 100,
    }));
    const locationMap = new Map<
      string,
      { locationId: string; locationName: string; count: number }
    >();
    live.forEach((row) => {
      const item = locationMap.get(row.locationId) ?? {
        locationId: row.locationId,
        locationName: row.locationName,
        count: 0,
      };
      item.count += 1;
      locationMap.set(row.locationId, item);
    });
    const exceptions = [
      ...(
        await database.query<Record<string, unknown>>(
          `SELECT c.id, 'correction' AS kind, u.name, c.reason AS detail, c.created_at
         FROM correction_requests c JOIN users u ON u.id = c.user_id WHERE c.status = 'pending' ORDER BY c.created_at DESC LIMIT 10`,
        )
      ).rows.map((row) => ({
        id: String(row.id),
        kind: "correction" as const,
        title: `${row.name} requested a correction`,
        detail: String(row.detail),
        createdAt: iso(row.created_at as string | Date)!,
      })),
      ...trackability
        .filter((row) => row.state !== "trackable")
        .slice(0, 10)
        .map((row) => ({
          id: `trackability-${row.userId}`,
          kind: "trackability" as const,
          title: `${row.employeeName} is not trackable`,
          detail: `Device state: ${row.state.replaceAll("_", " ")}`,
          createdAt: row.lastSyncAt ?? now.toUTC().toISO()!,
        })),
      ...(
        await database.query<Record<string, unknown>>(
          `SELECT s.id, u.name, l.name AS location_name, s.close_reason, s.created_at FROM attendance_sessions s
          JOIN users u ON u.id = s.user_id JOIN locations l ON l.id = s.location_id
          WHERE s.status = 'auto_closed' AND s.needs_review = true ORDER BY s.updated_at DESC LIMIT 10`,
        )
      ).rows.map((row) => ({
        id: String(row.id),
        kind: "auto_closed" as const,
        title: `${row.name}'s session was auto-closed`,
        detail:
          row.close_reason === "tracking_lost"
            ? `Tracking was disabled. Review the session at ${row.location_name}`
            : `Review the session at ${row.location_name}`,
        createdAt: iso(row.created_at as string | Date)!,
      })),
    ]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 15);
    const todayAggregate = aggregateAttendance(
      todaySessions.rows.map(mapAttendance),
      policy.timezone,
    );
    response.json({
      onSiteNow: live.length,
      expectedToday,
      attendancePercent:
        expectedToday === 0
          ? 0
          : Math.round(
              (Number(attendedRows.rows[0]?.count ?? 0) / expectedToday) *
                10000,
            ) / 100,
      averageEfficiencyPercent: todayAggregate.averageEfficiencyPercent,
      pendingCorrections: Number(correctionCount.rows[0]?.count ?? 0),
      notTrackable,
      autoClosedNeedsReview: Number(autoClosedCount.rows[0]?.count ?? 0),
      live,
      exceptions,
      dailyTrend,
      locationPresence: [...locationMap.values()],
    });
  });

  return router;
}

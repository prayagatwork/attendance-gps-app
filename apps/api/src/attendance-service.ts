import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import type { Database, DbQueryable } from "./database.js";
import { calculateEfficiency } from "./efficiency.js";
import { ApiError } from "./errors.js";
import {
  ATTENDANCE_SELECT,
  CORRECTION_SELECT,
  getPolicy,
  mapAttendance,
  mapCorrection,
} from "./mappers.js";
import type { AttendanceRow, SessionSource, SessionStatus } from "./types.js";

interface Actor {
  id: string | null;
  name: string;
}

interface TransitionInput {
  userId: string;
  locationId: string;
  at: string;
  actor: Actor;
}

interface RawSessionRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  location_id: string;
  in_time: string | Date;
  out_time: string | Date | null;
  status: SessionStatus;
  source: SessionSource;
  excluded_seconds: number;
  timezone: string;
}

export class AttendanceService {
  constructor(private readonly database: Database) {}

  private async audit(
    tx: DbQueryable,
    actor: Actor,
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

  private async fetchSession(
    tx: DbQueryable,
    sessionId: string,
  ): Promise<ReturnType<typeof mapAttendance>> {
    const result = await tx.query<AttendanceRow>(
      `${ATTENDANCE_SELECT} WHERE s.id = $1`,
      [sessionId],
    );
    const row = result.rows[0];
    if (!row)
      throw new ApiError(
        404,
        "SESSION_NOT_FOUND",
        "Attendance session was not found",
      );
    return mapAttendance(row);
  }

  private async rawOpenSession(
    tx: DbQueryable,
    userId: string,
  ): Promise<RawSessionRow | null> {
    const result = await tx.query<RawSessionRow>(
      `SELECT id, user_id, location_id, in_time, out_time, status, source, excluded_seconds, timezone
       FROM attendance_sessions WHERE user_id = $1 AND status = 'open' FOR UPDATE`,
      [userId],
    );
    return result.rows[0] ?? null;
  }

  private async insertOpen(
    tx: DbQueryable,
    input: TransitionInput,
    source: SessionSource = "auto",
  ): Promise<string> {
    const policy = await getPolicy(tx);
    const id = randomUUID();
    await tx.query(
      `INSERT INTO attendance_sessions(
        id, user_id, location_id, in_time, status, source, timezone
      ) VALUES ($1, $2, $3, $4, 'open', $5, $6)`,
      [id, input.userId, input.locationId, input.at, source, policy.timezone],
    );
    await this.audit(
      tx,
      input.actor,
      "attendance.opened",
      "attendance_session",
      id,
      {
        userId: input.userId,
        locationId: input.locationId,
        inTime: input.at,
        source,
      },
    );
    return id;
  }

  private async closeRaw(
    tx: DbQueryable,
    session: RawSessionRow,
    outTime: string,
    status: Exclude<SessionStatus, "open">,
    closeReason:
      "exit" | "transfer" | "cutoff" | "correction" | "tracking_lost",
    actor: Actor,
    needsReview = false,
    excludedSeconds = Number(session.excluded_seconds),
  ): Promise<void> {
    const start = new Date(session.in_time);
    const end = new Date(outTime);
    if (!Number.isFinite(end.valueOf()) || end < start) {
      throw new ApiError(
        409,
        "EVENT_OUT_OF_ORDER",
        "The attendance event predates the open session",
      );
    }
    const policy = await getPolicy(tx);
    const locationResult = await tx.query<{
      break_start: string | null;
      break_end: string | null;
    }>("SELECT break_start, break_end FROM locations WHERE id = $1", [
      session.location_id,
    ]);
    const location = locationResult.rows[0];
    if (!location)
      throw new ApiError(404, "LOCATION_NOT_FOUND", "Location was not found");
    const efficiency = calculateEfficiency({
      inTime: start,
      outTime: end,
      policy,
      locationBreakStart: location.break_start,
      locationBreakEnd: location.break_end,
      excludedSeconds,
    });
    await tx.query(
      `UPDATE attendance_sessions SET
        in_time = $2, out_time = $3, status = $4, close_reason = $5,
        efficient_seconds = $6, excluded_seconds = $7,
        scheduled_shift_seconds = $8, efficiency_percent = $9,
        needs_review = $10, updated_at = now()
       WHERE id = $1`,
      [
        session.id,
        session.in_time,
        outTime,
        status,
        closeReason,
        efficiency.efficientSeconds,
        excludedSeconds,
        efficiency.scheduledShiftSeconds,
        efficiency.efficiencyPercent,
        needsReview,
      ],
    );
    await this.audit(
      tx,
      actor,
      `attendance.${status}`,
      "attendance_session",
      session.id,
      {
        outTime,
        closeReason,
        efficientSeconds: efficiency.efficientSeconds,
        scheduledShiftSeconds: efficiency.scheduledShiftSeconds,
        formula:
          "(inside shift - overlapping unpaid break - excluded seconds) / scheduled shift",
      },
    );
  }

  async enter(
    tx: DbQueryable,
    input: TransitionInput,
  ): Promise<{
    outcome: "opened" | "transferred" | "ignored";
    sessionId: string | null;
    message: string;
  }> {
    const open = await this.rawOpenSession(tx, input.userId);
    if (open?.location_id === input.locationId) {
      return {
        outcome: "ignored",
        sessionId: open.id,
        message: "Employee is already checked in at this location",
      };
    }
    if (!open) {
      const sessionId = await this.insertOpen(tx, input);
      return {
        outcome: "opened",
        sessionId,
        message: "Attendance session opened",
      };
    }

    await this.closeRaw(tx, open, input.at, "closed", "transfer", input.actor);
    const newSessionId = await this.insertOpen(tx, input);
    await tx.query(
      "UPDATE attendance_sessions SET transferred_to_session_id = $2, updated_at = now() WHERE id = $1",
      [open.id, newSessionId],
    );
    await this.audit(
      tx,
      input.actor,
      "attendance.transferred",
      "attendance_session",
      open.id,
      {
        fromLocationId: open.location_id,
        toLocationId: input.locationId,
        transferredToSessionId: newSessionId,
      },
    );
    return {
      outcome: "transferred",
      sessionId: newSessionId,
      message: "Previous session closed and a transfer session opened",
    };
  }

  async exit(
    tx: DbQueryable,
    input: TransitionInput,
  ): Promise<{
    outcome: "closed" | "ignored";
    sessionId: string | null;
    message: string;
  }> {
    const open = await this.rawOpenSession(tx, input.userId);
    if (!open || open.location_id !== input.locationId) {
      return {
        outcome: "ignored",
        sessionId: open?.id ?? null,
        message: "No open session exists at this location",
      };
    }
    await this.closeRaw(tx, open, input.at, "closed", "exit", input.actor);
    return {
      outcome: "closed",
      sessionId: open.id,
      message: "Attendance session closed",
    };
  }

  async autoCloseForTrackingLoss(
    tx: DbQueryable,
    input: {
      userId: string;
      at: string;
    },
  ): Promise<string | null> {
    const open = await this.rawOpenSession(tx, input.userId);
    if (!open) return null;

    const reportedAt = new Date(input.at);
    const openedAt = new Date(open.in_time);
    const safeOutTime = new Date(
      Math.max(reportedAt.valueOf(), openedAt.valueOf()),
    ).toISOString();
    await this.closeRaw(
      tx,
      open,
      safeOutTime,
      "auto_closed",
      "tracking_lost",
      { id: null, name: "System" },
      true,
    );
    return open.id;
  }

  async autoCloseDue(now = new Date()): Promise<number> {
    return this.database.transaction(async (tx) => {
      const policy = await getPolicy(tx);
      const open = await tx.query<RawSessionRow>(
        `SELECT id, user_id, location_id, in_time, out_time, status, source, excluded_seconds, timezone
         FROM attendance_sessions WHERE status = 'open' FOR UPDATE`,
      );
      let closed = 0;
      for (const session of open.rows) {
        const localIn = DateTime.fromJSDate(new Date(session.in_time), {
          zone: "utc",
        }).setZone(policy.timezone);
        let cutoff: DateTime;
        if (policy.autoCloseMode === "midnight") {
          cutoff = localIn.plus({ days: 1 }).startOf("day");
        } else {
          const [hour = 0, minute = 0] = policy.shiftEnd.split(":").map(Number);
          cutoff = localIn
            .startOf("day")
            .set({ hour, minute, second: 0, millisecond: 0 });
          const [startHour = 0, startMinute = 0] = policy.shiftStart
            .split(":")
            .map(Number);
          if (hour * 60 + minute <= startHour * 60 + startMinute)
            cutoff = cutoff.plus({ days: 1 });
        }
        while (cutoff.toMillis() <= new Date(session.in_time).valueOf())
          cutoff = cutoff.plus({ days: 1 });
        if (
          cutoff.toMillis() <= now.valueOf() &&
          cutoff.toMillis() >= new Date(session.in_time).valueOf()
        ) {
          await this.closeRaw(
            tx,
            session,
            cutoff.toUTC().toISO()!,
            "auto_closed",
            "cutoff",
            { id: null, name: "System" },
            true,
          );
          closed += 1;
        }
      }
      return closed;
    });
  }

  async createCorrection(input: {
    actor: Actor;
    userId: string;
    sessionId: string | null;
    locationId: string;
    reason: string;
    requestedInTime: string;
    requestedOutTime: string;
  }) {
    return this.database.transaction(async (tx) => {
      if (new Date(input.requestedOutTime) < new Date(input.requestedInTime)) {
        throw new ApiError(
          400,
          "INVALID_INTERVAL",
          "Requested out time must be after requested in time",
        );
      }
      if (
        new Date(input.requestedOutTime).valueOf() -
          new Date(input.requestedInTime).valueOf() >
        24 * 60 * 60 * 1000
      ) {
        throw new ApiError(
          400,
          "INTERVAL_TOO_LONG",
          "A correction interval cannot exceed 24 hours",
        );
      }
      if (input.sessionId) {
        const session = await tx.query<{
          user_id: string;
          location_id: string;
        }>(
          "SELECT user_id, location_id FROM attendance_sessions WHERE id = $1",
          [input.sessionId],
        );
        const row = session.rows[0];
        if (!row || row.user_id !== input.userId)
          throw new ApiError(
            404,
            "SESSION_NOT_FOUND",
            "Attendance session was not found",
          );
        if (row.location_id !== input.locationId)
          throw new ApiError(
            400,
            "LOCATION_MISMATCH",
            "Correction location must match the session",
          );
      } else {
        const assignment = await tx.query(
          `SELECT 1 FROM employee_location_assignments a JOIN locations l ON l.id = a.location_id
           WHERE a.user_id = $1 AND a.location_id = $2 AND l.is_active = true`,
          [input.userId, input.locationId],
        );
        if (assignment.rowCount === 0)
          throw new ApiError(
            403,
            "LOCATION_NOT_ASSIGNED",
            "Employee is not assigned to this active location",
          );
      }

      const id = randomUUID();
      await tx.query(
        `INSERT INTO correction_requests(
          id, session_id, user_id, location_id, reason, requested_in_time, requested_out_time
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          id,
          input.sessionId,
          input.userId,
          input.locationId,
          input.reason,
          input.requestedInTime,
          input.requestedOutTime,
        ],
      );
      await this.audit(
        tx,
        input.actor,
        "correction.requested",
        "correction_request",
        id,
        {
          sessionId: input.sessionId,
          requestedInTime: input.requestedInTime,
          requestedOutTime: input.requestedOutTime,
          reason: input.reason,
        },
      );
      const result = await tx.query(`${CORRECTION_SELECT} WHERE c.id = $1`, [
        id,
      ]);
      return mapCorrection(result.rows[0]!);
    });
  }

  private async assertNoOverlap(
    tx: DbQueryable,
    userId: string,
    inTime: string,
    outTime: string,
    excludingSessionId: string | null,
  ): Promise<void> {
    const overlap = await tx.query(
      `SELECT id FROM attendance_sessions
       WHERE user_id = $1 AND id <> COALESCE($4::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
         AND in_time < $3::timestamptz AND COALESCE(out_time, 'infinity'::timestamptz) > $2::timestamptz
       LIMIT 1`,
      [userId, inTime, outTime, excludingSessionId],
    );
    if (overlap.rowCount > 0)
      throw new ApiError(
        409,
        "ATTENDANCE_OVERLAP",
        "The requested interval overlaps another attendance session",
      );
  }

  async reviewCorrection(input: {
    correctionId: string;
    decision: "approved" | "rejected";
    reviewNote: string | null;
    actor: Actor;
  }) {
    return this.database.transaction(async (tx) => {
      const result = await tx.query<Record<string, unknown>>(
        "SELECT * FROM correction_requests WHERE id = $1 FOR UPDATE",
        [input.correctionId],
      );
      const correction = result.rows[0];
      if (!correction)
        throw new ApiError(
          404,
          "CORRECTION_NOT_FOUND",
          "Correction request was not found",
        );
      if (correction.status !== "pending")
        throw new ApiError(
          409,
          "CORRECTION_REVIEWED",
          "Correction request has already been reviewed",
        );

      if (input.decision === "approved") {
        const userId = String(correction.user_id);
        const inTime = new Date(
          correction.requested_in_time as string | Date,
        ).toISOString();
        const outTime = new Date(
          correction.requested_out_time as string | Date,
        ).toISOString();
        const sessionId =
          correction.session_id === null
            ? randomUUID()
            : String(correction.session_id);
        await this.assertNoOverlap(
          tx,
          userId,
          inTime,
          outTime,
          correction.session_id === null ? null : sessionId,
        );
        const policy = await getPolicy(tx);
        const locationResult = await tx.query<{
          break_start: string | null;
          break_end: string | null;
        }>("SELECT break_start, break_end FROM locations WHERE id = $1", [
          correction.location_id,
        ]);
        const location = locationResult.rows[0];
        if (!location)
          throw new ApiError(
            404,
            "LOCATION_NOT_FOUND",
            "Location was not found",
          );
        const efficiency = calculateEfficiency({
          inTime,
          outTime,
          policy,
          locationBreakStart: location.break_start,
          locationBreakEnd: location.break_end,
        });

        if (correction.session_id === null) {
          await tx.query(
            `INSERT INTO attendance_sessions(
              id, user_id, location_id, in_time, out_time, status, source, close_reason,
              efficient_seconds, scheduled_shift_seconds, efficiency_percent, timezone, needs_review
            ) VALUES ($1, $2, $3, $4, $5, 'corrected', 'manual', 'correction', $6, $7, $8, $9, false)`,
            [
              sessionId,
              userId,
              correction.location_id,
              inTime,
              outTime,
              efficiency.efficientSeconds,
              efficiency.scheduledShiftSeconds,
              efficiency.efficiencyPercent,
              policy.timezone,
            ],
          );
        } else {
          await tx.query(
            `UPDATE attendance_sessions SET
              location_id = $2, in_time = $3, out_time = $4, status = 'corrected', source = 'manual',
              close_reason = 'correction', efficient_seconds = $5, scheduled_shift_seconds = $6,
              efficiency_percent = $7, needs_review = false, updated_at = now()
             WHERE id = $1`,
            [
              sessionId,
              correction.location_id,
              inTime,
              outTime,
              efficiency.efficientSeconds,
              efficiency.scheduledShiftSeconds,
              efficiency.efficiencyPercent,
            ],
          );
        }
        await this.audit(
          tx,
          input.actor,
          "attendance.corrected",
          "attendance_session",
          sessionId,
          {
            correctionId: input.correctionId,
            inTime,
            outTime,
            previousSessionId: correction.session_id,
          },
        );
      }

      await tx.query(
        `UPDATE correction_requests SET status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now()
         WHERE id = $1`,
        [input.correctionId, input.decision, input.reviewNote, input.actor.id],
      );
      await this.audit(
        tx,
        input.actor,
        `correction.${input.decision}`,
        "correction_request",
        input.correctionId,
        {
          reviewNote: input.reviewNote,
        },
      );
      const updated = await tx.query(`${CORRECTION_SELECT} WHERE c.id = $1`, [
        input.correctionId,
      ]);
      return mapCorrection(updated.rows[0]!);
    });
  }

  async adminOverride(input: {
    sessionId: string;
    inTime: string;
    outTime: string;
    locationId?: string;
    excludedSeconds?: number;
    disputed?: boolean;
    reason: string;
    actor: Actor;
  }) {
    return this.database.transaction(async (tx) => {
      const result = await tx.query<RawSessionRow>(
        `SELECT id, user_id, location_id, in_time, out_time, status, source, excluded_seconds, timezone
         FROM attendance_sessions WHERE id = $1 FOR UPDATE`,
        [input.sessionId],
      );
      const session = result.rows[0];
      if (!session)
        throw new ApiError(
          404,
          "SESSION_NOT_FOUND",
          "Attendance session was not found",
        );
      await this.assertNoOverlap(
        tx,
        session.user_id,
        input.inTime,
        input.outTime,
        session.id,
      );
      if (input.locationId) session.location_id = input.locationId;
      session.in_time = input.inTime;
      await this.closeRaw(
        tx,
        session,
        input.outTime,
        input.disputed ? "disputed" : "corrected",
        "correction",
        input.actor,
        Boolean(input.disputed),
        input.excludedSeconds ?? Number(session.excluded_seconds),
      );
      await tx.query(
        "UPDATE attendance_sessions SET source = 'admin_override', location_id = $2 WHERE id = $1",
        [session.id, session.location_id],
      );
      await this.audit(
        tx,
        input.actor,
        "attendance.admin_override",
        "attendance_session",
        session.id,
        { reason: input.reason },
      );
      return this.fetchSession(tx, session.id);
    });
  }

  async getSession(sessionId: string) {
    return this.fetchSession(this.database, sessionId);
  }
}

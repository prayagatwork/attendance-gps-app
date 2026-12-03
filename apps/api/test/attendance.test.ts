import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AttendanceService } from "../src/attendance-service.js";
import type { Database } from "../src/database.js";
import { FIXTURE, createTestContext } from "./helpers.js";

describe("AttendanceService state machine", () => {
  let database: Database;
  let attendance: AttendanceService;

  beforeEach(async () => {
    ({ database } = await createTestContext());
    attendance = new AttendanceService(database);
  });

  afterEach(async () => database.close());

  const actor = { id: FIXTURE.employeeId, name: "Test Employee" };

  async function enter(
    locationId = FIXTURE.hqId,
    at = "2026-07-13T03:25:00.000Z",
  ) {
    return database.transaction((tx) =>
      attendance.enter(tx, {
        userId: FIXTURE.employeeId,
        locationId,
        at,
        actor,
      }),
    );
  }

  async function exit(
    locationId = FIXTURE.hqId,
    at = "2026-07-13T12:35:00.000Z",
  ) {
    return database.transaction((tx) =>
      attendance.exit(tx, {
        userId: FIXTURE.employeeId,
        locationId,
        at,
        actor,
      }),
    );
  }

  it("opens and closes a normal session with efficiency and audit entries", async () => {
    const opened = await enter();
    expect(opened.outcome).toBe("opened");
    const closed = await exit();
    expect(closed.outcome).toBe("closed");
    const session = await attendance.getSession(opened.sessionId!);
    expect(session).toMatchObject({
      status: "closed",
      closeReason: "exit",
      efficientSeconds: 28_800,
      scheduledShiftSeconds: 32_400,
      efficiencyPercent: 88.89,
    });
    const audit = await database.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM audit_logs WHERE target_id = $1",
      [session.id],
    );
    expect(Number(audit.rows[0]?.count)).toBe(2);
  });

  it("auto-closes the first session and links a transfer", async () => {
    const first = await enter(FIXTURE.hqId, "2026-07-13T03:30:00.000Z");
    const transfer = await enter(FIXTURE.siteId, "2026-07-13T06:30:00.000Z");
    expect(transfer.outcome).toBe("transferred");
    const oldSession = await attendance.getSession(first.sessionId!);
    const newSession = await attendance.getSession(transfer.sessionId!);
    expect(oldSession).toMatchObject({
      status: "closed",
      closeReason: "transfer",
      transferredToSessionId: newSession.id,
    });
    expect(newSession).toMatchObject({
      status: "open",
      locationId: FIXTURE.siteId,
    });
  });

  it("auto-closes a missed checkout at shift end and flags review", async () => {
    const opened = await enter(FIXTURE.hqId, "2026-07-13T03:40:00.000Z");
    const closed = await attendance.autoCloseDue(
      new Date("2026-07-13T12:40:00.000Z"),
    );
    expect(closed).toBe(1);
    expect(await attendance.getSession(opened.sessionId!)).toMatchObject({
      status: "auto_closed",
      closeReason: "cutoff",
      outTime: "2026-07-13T12:30:00.000Z",
      needsReview: true,
    });
  });

  it("auto-closes tracking loss immediately and flags admin review", async () => {
    const opened = await enter(FIXTURE.hqId, "2026-07-13T03:40:00.000Z");
    const closedId = await database.transaction((tx) =>
      attendance.autoCloseForTrackingLoss(tx, {
        userId: FIXTURE.employeeId,
        at: "2026-07-13T04:10:00.000Z",
      }),
    );
    expect(closedId).toBe(opened.sessionId);
    expect(await attendance.getSession(opened.sessionId!)).toMatchObject({
      status: "auto_closed",
      closeReason: "tracking_lost",
      outTime: "2026-07-13T04:10:00.000Z",
      needsReview: true,
    });
  });

  it("uses the next shift-end cutoff for a session opened after shift end", async () => {
    const opened = await enter(FIXTURE.hqId, "2026-07-13T14:30:00.000Z"); // 20:00 local
    expect(
      await attendance.autoCloseDue(new Date("2026-07-14T12:20:00.000Z")),
    ).toBe(0);
    expect(
      await attendance.autoCloseDue(new Date("2026-07-14T12:35:00.000Z")),
    ).toBe(1);
    expect(await attendance.getSession(opened.sessionId!)).toMatchObject({
      status: "auto_closed",
      outTime: "2026-07-14T12:30:00.000Z",
    });
  });

  it("approves and rejects correction requests transactionally", async () => {
    const opened = await enter();
    await exit();
    const request = await attendance.createCorrection({
      actor,
      userId: FIXTURE.employeeId,
      sessionId: opened.sessionId,
      locationId: FIXTURE.hqId,
      reason: "The recorded check-in was delayed by indoor GPS drift.",
      requestedInTime: "2026-07-13T03:30:00.000Z",
      requestedOutTime: "2026-07-13T12:15:00.000Z",
    });
    const approved = await attendance.reviewCorrection({
      correctionId: request.id,
      decision: "approved",
      reviewNote: "Verified with supervisor",
      actor: { id: FIXTURE.adminId, name: "Test Admin" },
    });
    expect(approved.status).toBe("approved");
    expect(await attendance.getSession(opened.sessionId!)).toMatchObject({
      status: "corrected",
      inTime: "2026-07-13T03:30:00.000Z",
      outTime: "2026-07-13T12:15:00.000Z",
    });

    const second = await attendance.createCorrection({
      actor,
      userId: FIXTURE.employeeId,
      sessionId: opened.sessionId,
      locationId: FIXTURE.hqId,
      reason: "A second adjustment is requested for verification.",
      requestedInTime: "2026-07-13T03:35:00.000Z",
      requestedOutTime: "2026-07-13T12:10:00.000Z",
    });
    const rejected = await attendance.reviewCorrection({
      correctionId: second.id,
      decision: "rejected",
      reviewNote: "No supporting record",
      actor: { id: FIXTURE.adminId, name: "Test Admin" },
    });
    expect(rejected.status).toBe("rejected");
    expect((await attendance.getSession(opened.sessionId!)).inTime).toBe(
      "2026-07-13T03:30:00.000Z",
    );
  });

  it("persists the changed start time during an admin override", async () => {
    const opened = await enter();
    await exit();
    const updated = await attendance.adminOverride({
      sessionId: opened.sessionId!,
      inTime: "2026-07-13T04:00:00.000Z",
      outTime: "2026-07-13T12:00:00.000Z",
      excludedSeconds: 600,
      reason: "Verified paper timesheet",
      actor: { id: FIXTURE.adminId, name: "Test Admin" },
    });
    expect(updated).toMatchObject({
      inTime: "2026-07-13T04:00:00.000Z",
      outTime: "2026-07-13T12:00:00.000Z",
      source: "admin_override",
      excludedSeconds: 600,
    });
  });
});

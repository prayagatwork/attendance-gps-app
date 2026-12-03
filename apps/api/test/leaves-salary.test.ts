import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { DateTime } from "luxon";
import { createApp } from "../src/app.js";
import type { Database } from "../src/database.js";
import type { AppConfig } from "../src/config.js";
import { FIXTURE, createTestContext } from "./helpers.js";

describe("leave approval and salary projection", () => {
  let database: Database;
  let config: AppConfig;
  let app: ReturnType<typeof createApp>;
  let employeeToken: string;
  let otherEmployeeToken: string;
  let adminToken: string;

  beforeEach(async () => {
    ({ database, config } = await createTestContext());
    app = createApp(database, config);
    employeeToken = await login("employee@test.local");
    otherEmployeeToken = await login("other@test.local");
    adminToken = await login("admin@test.local");
  });

  afterEach(async () => database.close());

  async function login(email: string): Promise<string> {
    const response = await request(app)
      .post("/api/auth/login")
      .send({ email, password: FIXTURE.password })
      .expect(200);
    return response.body.token as string;
  }

  it("enforces 24-hour planned notice and strict same-day acknowledgement", async () => {
    const now = DateTime.now().setZone("Asia/Kolkata");
    const today = now.toISODate()!;
    const future = now.plus({ days: 3 }).toISODate()!;

    const shortNotice = await request(app)
      .post("/api/leaves")
      .set("Authorization", `Bearer ${employeeToken}`)
      .send({
        leaveType: "planned",
        leaveDate: today,
        duration: "full_day",
        reason: "A planned appointment requiring leave.",
        sameDayAcknowledged: false,
      })
      .expect(400);
    expect(shortNotice.body.error.code).toBe("PLANNED_NOTICE_TOO_SHORT");

    const unacknowledged = await request(app)
      .post("/api/leaves")
      .set("Authorization", `Bearer ${employeeToken}`)
      .send({
        leaveType: "same_day",
        leaveDate: today,
        duration: "half_day",
        reason: "An urgent family matter needs my attention.",
        sameDayAcknowledged: false,
      })
      .expect(400);
    expect(unacknowledged.body.error.code).toBe(
      "SAME_DAY_ACKNOWLEDGEMENT_REQUIRED",
    );

    const sameDay = await request(app)
      .post("/api/leaves")
      .set("Authorization", `Bearer ${employeeToken}`)
      .send({
        leaveType: "same_day",
        leaveDate: today,
        duration: "half_day",
        reason: "An urgent family matter needs my attention.",
        sameDayAcknowledged: true,
      })
      .expect(201);
    expect(sameDay.body.leave).toMatchObject({
      userId: FIXTURE.employeeId,
      leaveType: "same_day",
      duration: "half_day",
      status: "pending",
    });

    await request(app)
      .post("/api/leaves")
      .set("Authorization", `Bearer ${otherEmployeeToken}`)
      .send({
        leaveType: "planned",
        leaveDate: future,
        duration: "full_day",
        reason: "Travel booked for an important family event.",
        sameDayAcknowledged: false,
      })
      .expect(201);

    const mine = await request(app)
      .get("/api/me/leaves")
      .set("Authorization", `Bearer ${employeeToken}`)
      .expect(200);
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0].userId).toBe(FIXTURE.employeeId);
  });

  it("requires an admin note for same-day decisions and updates salary status", async () => {
    const today = DateTime.now().setZone("Asia/Kolkata").toISODate()!;
    const created = await request(app)
      .post("/api/leaves")
      .set("Authorization", `Bearer ${employeeToken}`)
      .send({
        leaveType: "same_day",
        leaveDate: today,
        duration: "half_day",
        reason: "A medical issue requires urgent same-day leave.",
        sameDayAcknowledged: true,
      })
      .expect(201);
    const leaveId = created.body.leave.id as string;

    await request(app)
      .patch(`/api/admin/employees/${FIXTURE.employeeId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ monthlySalary: 62_000, salaryCurrency: "INR" })
      .expect(200);

    const noNote = await request(app)
      .patch(`/api/admin/leaves/${leaveId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "approved" })
      .expect(400);
    expect(noNote.body.error.code).toBe("REVIEW_NOTE_REQUIRED");

    const approved = await request(app)
      .patch(`/api/admin/leaves/${leaveId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        decision: "approved",
        reviewNote: "Urgency confirmed with the employee's manager.",
      })
      .expect(200);
    expect(approved.body).toMatchObject({
      status: "approved",
      duration: "half_day",
      reviewedByName: "Test Admin",
    });

    await request(app)
      .patch(`/api/admin/leaves/${leaveId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "rejected", reviewNote: "Duplicate review." })
      .expect(409);

    const salary = await request(app)
      .get("/api/me/salary")
      .set("Authorization", `Bearer ${employeeToken}`)
      .expect(200);
    expect(salary.body).toMatchObject({
      userId: FIXTURE.employeeId,
      currency: "INR",
      monthlySalary: 62_000,
      approvedHalfDayLeaves: 1,
    });
    expect(salary.body.workingDays).toBeGreaterThan(0);
    expect(salary.body.weeklyOffDays).toBeGreaterThanOrEqual(0);
    expect(salary.body.projectedPayable).toBeLessThanOrEqual(62_000);
  });

  it("includes monthly payroll totals in attendance exports", async () => {
    await request(app)
      .patch(`/api/admin/employees/${FIXTURE.employeeId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ monthlySalary: 62_000, salaryCurrency: "INR" })
      .expect(200);

    const now = DateTime.now().setZone("Asia/Kolkata");
    const exported = await request(app)
      .get("/api/admin/reports/export")
      .query({
        format: "csv",
        from: now.startOf("month").toISODate(),
        to: now.endOf("month").toISODate(),
        userId: FIXTURE.employeeId,
      })
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    expect(exported.text).toContain("Monthly payroll summary");
    expect(exported.text).toContain("Assigned income");
    expect(exported.text).toContain("Total working days");
    expect(exported.text).toContain("Off days");
    expect(exported.text).toContain("Public holidays");
    expect(exported.text).toContain("Total to pay");
    expect(exported.text).toContain("Test Employee");
    expect(exported.text).toContain("INR 62000.00");
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import request from "supertest";
import { createApp } from "../src/app.js";
import { AttendanceService } from "../src/attendance-service.js";
import { loadConfig } from "../src/config.js";
import {
  createDatabase,
  runMigrations,
  seedDemoData,
  type Database,
} from "../src/database.js";
import { seedDemoAttendance } from "../src/demo-seed.js";

describe("zero-setup seeded API", () => {
  let database: Database;
  let app: ReturnType<typeof createApp>;
  let adminToken: string;

  beforeAll(async () => {
    const config = loadConfig({
      nodeEnv: "test",
      jwtSecret: "demo-smoke-secret-with-enough-length-for-tests",
      databaseUrl: null,
      pgliteDataDir: "unused",
      seedDemo: true,
      demoAdminPassword: "Admin@123",
      demoEmployeePassword: "Employee@123",
    });
    database = await createDatabase(config, true);
    await runMigrations(database);
    await seedDemoData(database, config);
    const attendance = new AttendanceService(database);
    await seedDemoAttendance(database, attendance, config);
    app = createApp(database, config);
    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@fieldmark.local", password: "Admin@123" })
      .expect(200);
    adminToken = login.body.token as string;
  }, 20_000);

  afterAll(async () => database.close());

  it("serves dashboard, report data, and both exports", async () => {
    const dashboard = await request(app)
      .get("/api/admin/dashboard")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(dashboard.body).toMatchObject({
      expectedToday:
        DateTime.now().setZone("Asia/Kolkata").weekday <= 5 ? 2 : 0,
      pendingCorrections: 1,
      autoClosedNeedsReview: 1,
    });
    expect(dashboard.body.live.length).toBeGreaterThanOrEqual(1);

    const summary = await request(app)
      .get("/api/admin/reports/summary")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(summary.body.totalSessions).toBeGreaterThanOrEqual(3);
    await request(app)
      .get("/api/admin/reports/export?format=csv")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect("Content-Type", /text\/csv/)
      .expect(200);
    const pdf = await request(app)
      .get("/api/admin/reports/export?format=pdf")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect("Content-Type", /application\/pdf/)
      .expect(200);
    expect(Buffer.from(pdf.body).subarray(0, 4).toString()).toBe("%PDF");
  });

  it("serves employee bootstrap and rejects impossible holiday dates", async () => {
    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: "aisha@fieldmark.local", password: "Employee@123" })
      .expect(200);
    const bootstrap = await request(app)
      .get("/api/mobile/bootstrap")
      .set("Authorization", `Bearer ${login.body.token}`)
      .expect(200);
    expect(bootstrap.body).toMatchObject({
      user: { email: "aisha@fieldmark.local" },
      policy: { holidayDates: [] },
    });
    expect(bootstrap.body.locations).toHaveLength(2);

    const invalid = await request(app)
      .patch("/api/admin/settings")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ holidayDates: ["2026-99-99"] })
      .expect(400);
    expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
  });
});

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import type { Database } from "../src/database.js";
import type { AppConfig } from "../src/config.js";
import { FIXTURE, createTestContext } from "./helpers.js";
import { AttendanceService } from "../src/attendance-service.js";

describe("API authentication and RBAC", () => {
  let database: Database;
  let config: AppConfig;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    ({ database, config } = await createTestContext());
    app = createApp(database, config);
  });
  afterEach(async () => database.close());

  async function login(email: string): Promise<string> {
    const response = await request(app)
      .post("/api/auth/login")
      .send({ email, password: FIXTURE.password })
      .expect(200);
    return response.body.token as string;
  }

  it("rejects unauthenticated attendance access and employee admin access", async () => {
    await request(app).get("/api/me/attendance").expect(401);
    const employeeToken = await login("employee@test.local");
    const forbidden = await request(app)
      .get("/api/admin/dashboard")
      .set("Authorization", `Bearer ${employeeToken}`)
      .expect(403);
    expect(forbidden.body.error.code).toBe("FORBIDDEN");
  });

  it("allows admins and keeps employee attendance scoped to the JWT subject", async () => {
    const attendance = new AttendanceService(database);
    await database.transaction((tx) =>
      attendance.enter(tx, {
        userId: FIXTURE.employee2Id,
        locationId: FIXTURE.hqId,
        at: new Date().toISOString(),
        actor: { id: FIXTURE.employee2Id, name: "Other Employee" },
      }),
    );
    const employeeToken = await login("employee@test.local");
    const mine = await request(app)
      .get("/api/me/attendance")
      .set("Authorization", `Bearer ${employeeToken}`)
      .expect(200);
    expect(mine.body.total).toBe(0);
    const adminToken = await login("admin@test.local");
    const all = await request(app)
      .get("/api/admin/attendance")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(all.body.total).toBe(1);
  });
});

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import type { AppConfig } from "../src/config.js";
import type { Database } from "../src/database.js";
import { FIXTURE, createTestContext } from "./helpers.js";

describe("admin location management", () => {
  let database: Database;
  let config: AppConfig;
  let app: ReturnType<typeof createApp>;
  let adminToken: string;

  beforeEach(async () => {
    ({ database, config } = await createTestContext());
    app = createApp(database, config);
    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@test.local", password: FIXTURE.password })
      .expect(200);
    adminToken = login.body.token as string;
  });

  afterEach(async () => database.close());

  it("updates an existing geofence and replaces its assignments", async () => {
    const updated = await request(app)
      .patch(`/api/admin/locations/${FIXTURE.hqId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Harni Office",
        address: "Harni Road, Vadodara",
        latitude: 22.320905,
        longitude: 73.219443,
        radiusM: 500,
        isActive: true,
        breakStart: "13:00",
        breakEnd: "14:00",
      })
      .expect(200);

    expect(updated.body).toMatchObject({
      id: FIXTURE.hqId,
      name: "Harni Office",
      address: "Harni Road, Vadodara",
      latitude: 22.320905,
      longitude: 73.219443,
      radiusM: 500,
    });

    const assigned = await request(app)
      .put(`/api/admin/locations/${FIXTURE.hqId}/assignments`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ userIds: [FIXTURE.employeeId] })
      .expect(200);
    expect(assigned.body.employeeCount).toBe(1);
  });

  it("keeps a disabled location disabled during unrelated partial updates", async () => {
    const disabled = await request(app)
      .patch(`/api/admin/locations/${FIXTURE.siteId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isActive: false })
      .expect(200);
    expect(disabled.body.isActive).toBe(false);

    const resized = await request(app)
      .patch(`/api/admin/locations/${FIXTURE.siteId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ radiusM: 200 })
      .expect(200);
    expect(resized.body).toMatchObject({ isActive: false, radiusM: 200 });
  });

  it("returns a controlled error for an incomplete break window", async () => {
    const invalid = await request(app)
      .patch(`/api/admin/locations/${FIXTURE.hqId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ breakStart: null })
      .expect(400);
    expect(invalid.body.error.code).toBe("BREAK_WINDOW_INCOMPLETE");

    const unchanged = await request(app)
      .get(`/api/admin/locations/${FIXTURE.hqId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(unchanged.body).toMatchObject({
      breakStart: "13:00",
      breakEnd: "14:00",
    });
  });
});

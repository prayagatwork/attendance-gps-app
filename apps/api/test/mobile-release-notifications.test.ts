import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import type { AppConfig } from "../src/config.js";
import type { Database } from "../src/database.js";
import { FIXTURE, createTestContext } from "./helpers.js";

describe("mobile releases and shared notification schedules", () => {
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

  it("publishes binary release metadata for unauthenticated app checks", async () => {
    const initial = await request(app).get("/api/mobile-release").expect(200);
    expect(initial.body).toMatchObject({
      version: "1.0.2",
      buildNumber: 3,
      downloadUrl: null,
      required: true,
    });

    const adminToken = await login("admin@test.local");
    await request(app)
      .patch("/api/admin/mobile-release")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        version: "1.0.3",
        buildNumber: 4,
        downloadUrl: "https://example.com/fieldmark-1.0.3.apk",
        required: false,
        releaseNotes: "Adds in-app updates and shared reminders.",
      })
      .expect(200);

    const published = await request(app).get("/api/mobile-release").expect(200);
    expect(published.body).toMatchObject({
      version: "1.0.3",
      buildNumber: 4,
      downloadUrl: "https://example.com/fieldmark-1.0.3.apk",
      required: true,
    });
  });

  it("shares only active admin-managed reminders with employee phones", async () => {
    const adminToken = await login("admin@test.local");
    const employeeToken = await login("employee@test.local");
    const initial = await request(app)
      .get("/api/admin/notification-schedules")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(initial.body).toEqual([
      expect.objectContaining({
        time: "09:00",
        isActive: true,
        message: expect.stringContaining("open Fieldmark"),
      }),
    ]);

    const created = await request(app)
      .post("/api/admin/notification-schedules")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        time: "17:45",
        message: "Prepare to finish your workday.",
        isActive: true,
      })
      .expect(201);
    await request(app)
      .patch(`/api/admin/notification-schedules/${created.body.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isActive: false })
      .expect(200);

    const bootstrap = await request(app)
      .get("/api/mobile/bootstrap")
      .set("Authorization", `Bearer ${employeeToken}`)
      .expect(200);
    expect(bootstrap.body.notificationSchedules).toHaveLength(1);
    expect(bootstrap.body.notificationSchedules[0]).toMatchObject({
      time: "09:00",
      isActive: true,
    });

    await request(app)
      .delete(`/api/admin/notification-schedules/${created.body.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(204);
  });
});

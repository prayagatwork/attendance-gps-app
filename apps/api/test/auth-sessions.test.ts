import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import type { AppConfig } from "../src/config.js";
import type { Database } from "../src/database.js";
import { FIXTURE, createTestContext } from "./helpers.js";

describe("persistent authentication sessions", () => {
  let database: Database;
  let config: AppConfig;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    ({ database, config } = await createTestContext());
    app = createApp(database, config);
  });

  afterEach(async () => database.close());

  async function login(
    email: string,
    password = FIXTURE.password,
  ): Promise<{ token: string; refreshToken: string }> {
    const response = await request(app)
      .post("/api/auth/login")
      .send({ email, password })
      .expect(200);
    expect(response.body.refreshToken).toEqual(expect.any(String));
    return response.body;
  }

  it("stores only a hash and supports idempotent refresh retries", async () => {
    const initial = await login("employee@test.local");
    const sessionId = initial.refreshToken.split(".")[0];
    const stored = await database.query<{ current_token_hash: string }>(
      "SELECT current_token_hash FROM auth_sessions WHERE id = $1",
      [sessionId],
    );
    expect(stored.rows[0]?.current_token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(initial.refreshToken).not.toContain(
      stored.rows[0]?.current_token_hash ?? "missing",
    );

    const first = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: initial.refreshToken })
      .expect(200);
    expect(first.body.refreshToken).toBe(initial.refreshToken);

    const retries = await Promise.all(
      Array.from({ length: 3 }, () =>
        request(app)
          .post("/api/auth/refresh")
          .send({ refreshToken: initial.refreshToken }),
      ),
    );
    for (const retry of retries) {
      expect(retry.status).toBe(200);
      expect(retry.body.refreshToken).toBe(initial.refreshToken);
    }

    await database.query(
      `UPDATE auth_sessions
       SET created_at = now() - interval '10 years',
           last_refreshed_at = now() - interval '10 years'
       WHERE id = $1`,
      [sessionId],
    );
    const longLived = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: initial.refreshToken })
      .expect(200);
    expect(longLived.body.refreshToken).toBe(initial.refreshToken);
  });

  it("revokes refresh and access tokens on logout", async () => {
    const session = await login("employee@test.local");

    await request(app)
      .post("/api/auth/logout")
      .send({ refreshToken: session.refreshToken })
      .expect(204);
    await request(app)
      .post("/api/auth/logout")
      .send({ refreshToken: session.refreshToken })
      .expect(204);

    await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: session.refreshToken })
      .expect(401);
    await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${session.token}`)
      .expect(401);
  });

  it("renews an expired access token without another login", async () => {
    config = { ...config, jwtExpiresIn: "1s" };
    app = createApp(database, config);
    const session = await login("employee@test.local");

    await new Promise((resolve) => setTimeout(resolve, 1_100));
    await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${session.token}`)
      .expect(401);

    const refreshed = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: session.refreshToken })
      .expect(200);
    expect(refreshed.body.refreshToken).toBe(session.refreshToken);
    await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${refreshed.body.token}`)
      .expect(200);
  });

  it("revokes sessions when an account is made inactive", async () => {
    const admin = await login("admin@test.local");
    const employee = await login("employee@test.local");

    await request(app)
      .patch(`/api/admin/employees/${FIXTURE.employeeId}`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ status: "inactive" })
      .expect(200);

    await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${employee.token}`)
      .expect(401);
    await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: employee.refreshToken })
      .expect(401);

    await request(app)
      .patch(`/api/admin/employees/${FIXTURE.employeeId}`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ status: "active" })
      .expect(200);
    await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: employee.refreshToken })
      .expect(401);
  });

  it("revokes sessions when employee credentials are reset", async () => {
    const admin = await login("admin@test.local");
    const employee = await login("employee@test.local");
    const replacementPassword = "Replacement@123";

    await request(app)
      .post(`/api/admin/employees/${FIXTURE.employeeId}/reset-credentials`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ temporaryPassword: replacementPassword })
      .expect(200);

    await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${employee.token}`)
      .expect(401);
    await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: employee.refreshToken })
      .expect(401);
    await request(app)
      .post("/api/auth/login")
      .send({ email: "employee@test.local", password: FIXTURE.password })
      .expect(401);

    await login("employee@test.local", replacementPassword);
  });
});

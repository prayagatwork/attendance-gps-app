import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { AttendanceService } from "../src/attendance-service.js";
import type { AppConfig } from "../src/config.js";
import type {
  Database,
  DbQueryable,
  DbResult,
  DbRow,
} from "../src/database.js";
import { FIXTURE, createTestContext } from "./helpers.js";

describe("mobile trackability enforcement", () => {
  let database: Database;
  let config: AppConfig;
  let app: ReturnType<typeof createApp>;
  let attendance: AttendanceService;

  beforeEach(async () => {
    ({ database, config } = await createTestContext());
    attendance = new AttendanceService(database);
    app = createApp(database, config);
  });

  afterEach(async () => database.close());

  async function login(): Promise<string> {
    const response = await request(app)
      .post("/api/auth/login")
      .send({ email: "employee@test.local", password: FIXTURE.password })
      .expect(200);
    return response.body.token as string;
  }

  async function openSession(): Promise<string> {
    const at = new Date(Date.now() - 5 * 60_000).toISOString();
    const opened = await database.transaction((tx) =>
      attendance.enter(tx, {
        userId: FIXTURE.employeeId,
        locationId: FIXTURE.hqId,
        at,
        actor: { id: FIXTURE.employeeId, name: "Test Employee" },
      }),
    );
    return opened.sessionId!;
  }

  async function reportState(
    token: string,
    state: "services_disabled" | "unknown",
  ) {
    return request(app)
      .put("/api/mobile/trackability")
      .set("Authorization", `Bearer ${token}`)
      .send({
        state,
        platform: "android",
        permission: "foreground:granted;background:granted",
        servicesEnabled: state !== "services_disabled",
        lastHeartbeatAt: new Date().toISOString(),
        lastSyncAt: new Date().toISOString(),
      })
      .expect(200);
  }

  it("auto-closes an open session when location services are disabled", async () => {
    const token = await login();
    const sessionId = await openSession();
    const response = await reportState(token, "services_disabled");

    expect(response.body).toMatchObject({
      sessionAutoClosed: true,
      autoClosedSessionId: sessionId,
      trackability: { state: "services_disabled" },
    });
    expect(await attendance.getSession(sessionId)).toMatchObject({
      status: "auto_closed",
      closeReason: "tracking_lost",
      needsReview: true,
    });
  });

  it("does not close a session for an unverified temporary status", async () => {
    const token = await login();
    const sessionId = await openSession();
    const response = await reportState(token, "unknown");

    expect(response.body).toMatchObject({
      sessionAutoClosed: false,
      autoClosedSessionId: null,
    });
    expect(await attendance.getSession(sessionId)).toMatchObject({
      status: "open",
      needsReview: false,
    });
  });

  it("uses the server receive time for heartbeats", async () => {
    const token = await login();
    const clientHeartbeatAt = "2099-01-01T00:00:00.000Z";
    const clientSyncAt = "2026-01-02T03:04:05.000Z";
    const beforeRequest = Date.now();

    const response = await request(app)
      .put("/api/mobile/trackability")
      .set("Authorization", `Bearer ${token}`)
      .send({
        state: "trackable",
        platform: "android",
        permission: "foreground:granted;background:granted",
        servicesEnabled: true,
        lastHeartbeatAt: clientHeartbeatAt,
        lastSyncAt: clientSyncAt,
      })
      .expect(200);
    const afterRequest = Date.now();
    const stored = await database.query<{
      last_heartbeat_at: string | Date;
      last_sync_at: string | Date;
    }>(
      "SELECT last_heartbeat_at, last_sync_at FROM device_trackability WHERE user_id = $1",
      [FIXTURE.employeeId],
    );
    const responseHeartbeat = Date.parse(
      response.body.trackability.lastHeartbeatAt as string,
    );
    const storedHeartbeat = new Date(
      stored.rows[0]!.last_heartbeat_at,
    ).getTime();

    expect(responseHeartbeat).toBeGreaterThanOrEqual(beforeRequest);
    expect(responseHeartbeat).toBeLessThanOrEqual(afterRequest);
    expect(storedHeartbeat).toBe(responseHeartbeat);
    expect(response.body.trackability.lastHeartbeatAt).not.toBe(
      clientHeartbeatAt,
    );
    expect(response.body.trackability.lastSyncAt).toBe(clientSyncAt);
    expect(new Date(stored.rows[0]!.last_sync_at).toISOString()).toBe(
      clientSyncAt,
    );
  });

  it("does not let a delayed heartbeat move the stored time backward", async () => {
    const token = await login();
    let transactionCount = 0;
    let releaseFirstTransaction!: () => void;
    let markFirstTransactionWaiting!: () => void;
    const firstTransactionWaiting = new Promise<void>((resolve) => {
      markFirstTransactionWaiting = resolve;
    });
    const firstTransactionRelease = new Promise<void>((resolve) => {
      releaseFirstTransaction = resolve;
    });
    const delayedDatabase: Database = {
      kind: database.kind,
      query<T extends DbRow = DbRow>(
        sql: string,
        params?: readonly unknown[],
      ): Promise<DbResult<T>> {
        return database.query<T>(sql, params);
      },
      exec(sql: string): Promise<void> {
        return database.exec(sql);
      },
      async transaction<T>(
        callback: (tx: DbQueryable) => Promise<T>,
      ): Promise<T> {
        transactionCount += 1;
        if (transactionCount === 1) {
          markFirstTransactionWaiting();
          await firstTransactionRelease;
        }
        return database.transaction(callback);
      },
      close(): Promise<void> {
        return database.close();
      },
    };
    const concurrentApp = createApp(delayedDatabase, config);
    const payload = {
      state: "unknown",
      platform: "android",
      permission: "foreground:granted;background:granted",
      servicesEnabled: true,
      lastHeartbeatAt: "2099-01-01T00:00:00.000Z",
      lastSyncAt: "2026-01-02T03:04:05.000Z",
    };
    const firstRequest = request(concurrentApp)
      .put("/api/mobile/trackability")
      .set("Authorization", `Bearer ${token}`)
      .send(payload)
      .expect(200);
    const firstResponsePromise = Promise.resolve(firstRequest);

    await firstTransactionWaiting;
    await new Promise((resolve) => setTimeout(resolve, 20));

    let secondResponse;
    try {
      secondResponse = await request(concurrentApp)
        .put("/api/mobile/trackability")
        .set("Authorization", `Bearer ${token}`)
        .send(payload)
        .expect(200);
    } finally {
      releaseFirstTransaction();
    }
    const firstResponse = await firstResponsePromise;
    const stored = await database.query<{ last_heartbeat_at: string | Date }>(
      "SELECT last_heartbeat_at FROM device_trackability WHERE user_id = $1",
      [FIXTURE.employeeId],
    );
    const firstHeartbeat = Date.parse(
      firstResponse.body.trackability.lastHeartbeatAt as string,
    );
    const secondHeartbeat = Date.parse(
      secondResponse.body.trackability.lastHeartbeatAt as string,
    );

    expect(firstHeartbeat).toBe(secondHeartbeat);
    expect(new Date(stored.rows[0]!.last_heartbeat_at).getTime()).toBe(
      secondHeartbeat,
    );
  });
});

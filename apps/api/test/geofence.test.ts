import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AttendanceService } from "../src/attendance-service.js";
import { ApiError } from "../src/errors.js";
import { GeofenceService } from "../src/geofence-service.js";
import type { Database } from "../src/database.js";
import { FIXTURE, createTestContext } from "./helpers.js";

describe("GeofenceService ingestion", () => {
  let database: Database;
  let geofence: GeofenceService;

  beforeEach(async () => {
    ({ database } = await createTestContext());
    geofence = new GeofenceService(database, new AttendanceService(database));
  });
  afterEach(async () => database.close());

  it("validates dwell and processes an idempotency key only once", async () => {
    const event = {
      idempotencyKey: "device-event-0001",
      locationId: FIXTURE.hqId,
      transition: "enter" as const,
      deviceTimestamp: new Date().toISOString(),
      latitude: 12.9756,
      longitude: 77.6064,
      accuracyM: 12,
      dwellSeconds: 60,
    };
    const first = await geofence.ingest(
      { id: FIXTURE.employeeId, name: "Test Employee" },
      event,
    );
    const duplicate = await geofence.ingest(
      { id: FIXTURE.employeeId, name: "Test Employee" },
      event,
    );
    expect(first.outcome).toBe("opened");
    expect(duplicate).toMatchObject({
      outcome: "duplicate",
      session: { id: first.session?.id },
    });
    const sessions = await database.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM attendance_sessions",
    );
    expect(Number(sessions.rows[0]?.count)).toBe(1);
  });

  it("ignores insufficient dwell and coordinate-inconsistent entries", async () => {
    const base = {
      locationId: FIXTURE.hqId,
      transition: "enter" as const,
      deviceTimestamp: new Date().toISOString(),
      accuracyM: 10,
    };
    const dwell = await geofence.ingest(
      { id: FIXTURE.employeeId, name: "Test Employee" },
      {
        ...base,
        idempotencyKey: "device-event-dwell",
        latitude: 12.9756,
        longitude: 77.6064,
        dwellSeconds: 30,
      },
    );
    const coordinate = await geofence.ingest(
      { id: FIXTURE.employeeId, name: "Test Employee" },
      {
        ...base,
        idempotencyKey: "device-event-coord",
        latitude: 13.5,
        longitude: 77.6064,
        dwellSeconds: 60,
      },
    );
    expect(dwell.outcome).toBe("ignored");
    expect(coordinate).toMatchObject({ outcome: "ignored" });
  });

  it("returns controlled errors for invalid locations and clock skew", async () => {
    const base = {
      idempotencyKey: "device-event-error",
      transition: "enter" as const,
      latitude: 12.9756,
      longitude: 77.6064,
      accuracyM: 10,
      dwellSeconds: 60,
    };
    await expect(
      geofence.ingest(
        { id: FIXTURE.employeeId, name: "Test Employee" },
        {
          ...base,
          locationId: "40000000-0000-4000-8000-000000000099",
          deviceTimestamp: new Date().toISOString(),
        },
      ),
    ).rejects.toMatchObject<ApiError>({
      code: "LOCATION_NOT_FOUND",
      status: 404,
    });
    await expect(
      geofence.ingest(
        { id: FIXTURE.employeeId, name: "Test Employee" },
        {
          ...base,
          locationId: FIXTURE.hqId,
          deviceTimestamp: new Date(Date.now() + 10 * 60_000).toISOString(),
        },
      ),
    ).rejects.toMatchObject<ApiError>({ code: "FUTURE_EVENT", status: 400 });
  });

  it("deterministically suppresses the farther normalized entry for overlapping geofences", async () => {
    const overlapId = "30000000-0000-4000-8000-000000000099";
    await database.query(
      `INSERT INTO locations(id, name, address, latitude, longitude, radius_m, is_active, created_by)
       VALUES ($1, 'Overlapping Annex', 'Next to HQ', 12.9759, 77.6064, 120, true, $2)`,
      [overlapId, FIXTURE.adminId],
    );
    await database.query(
      "INSERT INTO employee_location_assignments(id, user_id, location_id) VALUES ($1, $2, $3)",
      ["60000000-0000-4000-8000-000000000001", FIXTURE.employeeId, overlapId],
    );
    const at = new Date().toISOString();
    const results = await geofence.ingestBatch(
      { id: FIXTURE.employeeId, name: "Test Employee" },
      [
        {
          idempotencyKey: "overlap-annex-event",
          locationId: overlapId,
          transition: "enter",
          deviceTimestamp: at,
          latitude: 12.9756,
          longitude: 77.6064,
          accuracyM: 8,
          dwellSeconds: 60,
        },
        {
          idempotencyKey: "overlap-hq-event",
          locationId: FIXTURE.hqId,
          transition: "enter",
          deviceTimestamp: at,
          latitude: 12.9756,
          longitude: 77.6064,
          accuracyM: 8,
          dwellSeconds: 60,
        },
      ],
    );
    expect(results[0]).toMatchObject({ outcome: "ignored" });
    expect(results[0]?.message).toContain("Suppressed overlapping entry");
    expect(results[1]).toMatchObject({
      outcome: "opened",
      session: { locationId: FIXTURE.hqId },
    });
  });
});

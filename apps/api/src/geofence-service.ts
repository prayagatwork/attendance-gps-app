import { randomUUID } from "node:crypto";
import type { Database } from "./database.js";
import { distanceMeters, transitionMatchesCoordinates } from "./geo.js";
import { AttendanceService } from "./attendance-service.js";
import { ATTENDANCE_SELECT, mapAttendance } from "./mappers.js";
import type { AttendanceRow } from "./types.js";
import { ApiError } from "./errors.js";

export interface GeofenceEvent {
  idempotencyKey: string;
  locationId: string;
  transition: "enter" | "exit";
  deviceTimestamp: string;
  latitude: number;
  longitude: number;
  accuracyM: number;
  dwellSeconds: number;
}

interface EventResult {
  idempotencyKey: string;
  outcome: "opened" | "closed" | "transferred" | "duplicate" | "ignored";
  message: string;
  session: Awaited<ReturnType<AttendanceService["getSession"]>> | null;
}

export class GeofenceService {
  constructor(
    private readonly database: Database,
    private readonly attendance: AttendanceService,
  ) {}

  private async sessionWithin(
    tx: Parameters<AttendanceService["enter"]>[0],
    sessionId: string | null,
  ) {
    if (!sessionId) return null;
    const result = await tx.query<AttendanceRow>(
      `${ATTENDANCE_SELECT} WHERE s.id = $1`,
      [sessionId],
    );
    return result.rows[0] ? mapAttendance(result.rows[0]) : null;
  }

  async ingest(
    user: { id: string; name: string },
    event: GeofenceEvent,
    suppressedReason?: string,
  ): Promise<EventResult> {
    return this.database.transaction(async (tx) => {
      const timestamp = new Date(event.deviceTimestamp).valueOf();
      if (!Number.isFinite(timestamp))
        throw new ApiError(
          400,
          "INVALID_TIMESTAMP",
          "Device timestamp is invalid",
        );
      if (timestamp > Date.now() + 5 * 60_000)
        throw new ApiError(
          400,
          "FUTURE_EVENT",
          "Device timestamp is more than five minutes in the future",
        );
      if (timestamp < Date.now() - 30 * 24 * 60 * 60_000)
        throw new ApiError(
          400,
          "EVENT_TOO_OLD",
          "Offline events older than 30 days are not accepted",
        );

      const locationResult = await tx.query<{
        id: string;
        latitude: number;
        longitude: number;
        radius_m: number;
        is_active: boolean;
      }>(
        "SELECT id, latitude, longitude, radius_m, is_active FROM locations WHERE id = $1",
        [event.locationId],
      );
      const location = locationResult.rows[0];
      if (!location)
        throw new ApiError(
          404,
          "LOCATION_NOT_FOUND",
          "Location does not exist",
        );

      const inserted = await tx.query<{ id: string }>(
        `INSERT INTO geofence_events(
          id, user_id, idempotency_key, location_id, transition, device_timestamp,
          latitude, longitude, accuracy_m, dwell_seconds, outcome, message
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending', 'Processing')
        ON CONFLICT (user_id, idempotency_key) DO NOTHING RETURNING id`,
        [
          randomUUID(),
          user.id,
          event.idempotencyKey,
          event.locationId,
          event.transition,
          event.deviceTimestamp,
          event.latitude,
          event.longitude,
          event.accuracyM,
          event.dwellSeconds,
        ],
      );

      if (inserted.rowCount === 0) {
        const prior = await tx.query<{
          session_id: string | null;
          message: string;
        }>(
          "SELECT session_id, message FROM geofence_events WHERE user_id = $1 AND idempotency_key = $2",
          [user.id, event.idempotencyKey],
        );
        const row = prior.rows[0];
        return {
          idempotencyKey: event.idempotencyKey,
          outcome: "duplicate",
          message: row?.message ?? "Event was already processed",
          session: await this.sessionWithin(tx, row?.session_id ?? null),
        };
      }

      const policyResult = await tx.query<{ dwell_seconds: number }>(
        "SELECT dwell_seconds FROM attendance_policy WHERE singleton = true",
      );
      const dwellRequired = Number(policyResult.rows[0]?.dwell_seconds ?? 60);
      let outcome: EventResult["outcome"] = "ignored";
      let message = "Event ignored";
      let sessionId: string | null = null;

      if (suppressedReason) {
        message = suppressedReason;
      } else if (event.dwellSeconds < dwellRequired) {
        message = `Dwell threshold not met (${event.dwellSeconds}/${dwellRequired} seconds)`;
      } else if (
        event.accuracyM > Math.max(200, Number(location.radius_m) * 2)
      ) {
        message = "Location fix accuracy is too low to verify the transition";
      } else {
        const geometry = transitionMatchesCoordinates({
          transition: event.transition,
          eventLatitude: event.latitude,
          eventLongitude: event.longitude,
          accuracyM: event.accuracyM,
          centerLatitude: Number(location.latitude),
          centerLongitude: Number(location.longitude),
          radiusM: Number(location.radius_m),
        });

        if (!geometry.matches) {
          message = `Coordinates do not support the ${event.transition} transition (${Math.round(geometry.distanceM)}m from center)`;
        } else if (event.transition === "enter" && !location.is_active) {
          message = "Location is inactive";
        } else {
          if (event.transition === "enter") {
            const assignment = await tx.query(
              `SELECT 1 FROM employee_location_assignments
               WHERE user_id = $1 AND location_id = $2`,
              [user.id, event.locationId],
            );
            if (assignment.rowCount === 0) {
              message = "Employee is not assigned to this location";
            } else {
              const result = await this.attendance.enter(tx, {
                userId: user.id,
                locationId: event.locationId,
                at: event.deviceTimestamp,
                actor: { id: user.id, name: user.name },
              });
              outcome = result.outcome;
              message = result.message;
              sessionId = result.sessionId;
            }
          } else {
            const result = await this.attendance.exit(tx, {
              userId: user.id,
              locationId: event.locationId,
              at: event.deviceTimestamp,
              actor: { id: user.id, name: user.name },
            });
            outcome = result.outcome;
            message = result.message;
            sessionId = result.sessionId;
          }
        }
      }

      await tx.query(
        `UPDATE geofence_events SET outcome = $3, message = $4, session_id = $5
         WHERE user_id = $1 AND idempotency_key = $2`,
        [user.id, event.idempotencyKey, outcome, message, sessionId],
      );
      return {
        idempotencyKey: event.idempotencyKey,
        outcome,
        message,
        session: await this.sessionWithin(tx, sessionId),
      };
    });
  }

  async ingestBatch(
    user: { id: string; name: string },
    events: GeofenceEvent[],
  ): Promise<EventResult[]> {
    const policy = await this.database.query<{ dwell_seconds: number }>(
      "SELECT dwell_seconds FROM attendance_policy WHERE singleton = true",
    );
    const dwellMs = Number(policy.rows[0]?.dwell_seconds ?? 60) * 1000;
    const locationIds = [
      ...new Set(
        events
          .filter((event) => event.transition === "enter")
          .map((event) => event.locationId),
      ),
    ];
    const locations = new Map<
      string,
      { id: string; latitude: number; longitude: number; radius_m: number }
    >();
    for (const id of locationIds) {
      const result = await this.database.query<{
        id: string;
        latitude: number;
        longitude: number;
        radius_m: number;
      }>(
        "SELECT id, latitude, longitude, radius_m FROM locations WHERE id = $1",
        [id],
      );
      if (result.rows[0]) locations.set(id, result.rows[0]);
    }

    const enterIndexes = events
      .map((event, index) => ({ event, index }))
      .filter(({ event }) => event.transition === "enter");
    const parent = enterIndexes.map((_item, index) => index);
    const find = (index: number): number =>
      parent[index] === index ? index : (parent[index] = find(parent[index]!));
    const union = (a: number, b: number) => {
      const left = find(a);
      const right = find(b);
      if (left !== right) parent[right] = left;
    };
    for (let left = 0; left < enterIndexes.length; left += 1) {
      for (let right = left + 1; right < enterIndexes.length; right += 1) {
        const a = enterIndexes[left]!;
        const b = enterIndexes[right]!;
        const aLocation = locations.get(a.event.locationId);
        const bLocation = locations.get(b.event.locationId);
        if (!aLocation || !bLocation || aLocation.id === bLocation.id) continue;
        const closeInTime =
          Math.abs(
            new Date(a.event.deviceTimestamp).valueOf() -
              new Date(b.event.deviceTimestamp).valueOf(),
          ) <= dwellMs;
        const overlaps =
          distanceMeters(
            {
              latitude: Number(aLocation.latitude),
              longitude: Number(aLocation.longitude),
            },
            {
              latitude: Number(bLocation.latitude),
              longitude: Number(bLocation.longitude),
            },
          ) <=
          Number(aLocation.radius_m) + Number(bLocation.radius_m);
        if (closeInTime && overlaps) union(left, right);
      }
    }

    const components = new Map<number, typeof enterIndexes>();
    enterIndexes.forEach((item, position) => {
      const root = find(position);
      const group = components.get(root) ?? [];
      group.push(item);
      components.set(root, group);
    });
    const suppressed = new Map<number, string>();
    for (const group of components.values()) {
      if (group.length < 2) continue;
      const ranked = group
        .map((item) => {
          const location = locations.get(item.event.locationId)!;
          const normalizedDistance =
            distanceMeters(
              {
                latitude: item.event.latitude,
                longitude: item.event.longitude,
              },
              {
                latitude: Number(location.latitude),
                longitude: Number(location.longitude),
              },
            ) / Number(location.radius_m);
          return { ...item, normalizedDistance };
        })
        .sort(
          (a, b) =>
            a.normalizedDistance - b.normalizedDistance ||
            a.event.locationId.localeCompare(b.event.locationId),
        );
      const winner = ranked[0]!;
      for (const item of ranked.slice(1)) {
        suppressed.set(
          item.index,
          `Suppressed overlapping entry; location ${winner.event.locationId} has the smallest normalized distance`,
        );
      }
    }

    const ordered = events
      .map((event, index) => ({ event, index }))
      .sort(
        (a, b) =>
          new Date(a.event.deviceTimestamp).valueOf() -
            new Date(b.event.deviceTimestamp).valueOf() || a.index - b.index,
      );
    const results: EventResult[] = new Array(events.length);
    for (const item of ordered)
      results[item.index] = await this.ingest(
        user,
        item.event,
        suppressed.get(item.index),
      );
    return results;
  }
}

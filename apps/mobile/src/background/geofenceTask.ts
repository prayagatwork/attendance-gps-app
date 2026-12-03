import type { GeofenceTransition } from "@fieldmark/shared";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";

import { GEOFENCE_TASK_NAME } from "../config";
import { recordBoundaryCandidate } from "../services/geofenceRuntime";

interface GeofenceTaskData {
  eventType: Location.GeofencingEventType;
  region: Location.LocationRegion;
}

TaskManager.defineTask<GeofenceTaskData>(
  GEOFENCE_TASK_NAME,
  async ({ data, error }) => {
    if (error || !data?.region.identifier) return;
    let transition: GeofenceTransition | null = null;
    if (data.eventType === Location.GeofencingEventType.Enter)
      transition = "enter";
    if (data.eventType === Location.GeofencingEventType.Exit)
      transition = "exit";
    if (!transition) return;

    try {
      await recordBoundaryCandidate({
        locationId: data.region.identifier,
        transition,
        latitude: data.region.latitude,
        longitude: data.region.longitude,
        radiusM: data.region.radius,
      });
    } catch {
      // The candidate is durable and will be retried when the app next becomes active.
    }
  },
);

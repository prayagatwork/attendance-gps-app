import * as Location from "expo-location";
import { Platform } from "react-native";

import { GEOFENCE_TASK_NAME, HEARTBEAT_TASK_NAME } from "../config";

const MIN_HEARTBEAT_INTERVAL_MS = 60_000;
const MAX_HEARTBEAT_INTERVAL_MS = 5 * 60_000;

export interface NativeMonitoringStatus {
  geofencingActive: boolean;
  heartbeatActive: boolean;
}

export function requiresHeartbeatService(): boolean {
  return Platform.OS === "android";
}

export function heartbeatIntervalMs(staleMinutes: number): number {
  const staleMs =
    Number.isFinite(staleMinutes) && staleMinutes > 0
      ? staleMinutes * 60_000
      : 30 * 60_000;
  return Math.max(
    MIN_HEARTBEAT_INTERVAL_MS,
    Math.min(MAX_HEARTBEAT_INTERVAL_MS, Math.floor(staleMs / 3)),
  );
}

export async function getNativeMonitoringStatus(): Promise<NativeMonitoringStatus> {
  const [geofencingActive, heartbeatActive] = await Promise.all([
    Location.hasStartedGeofencingAsync(GEOFENCE_TASK_NAME).catch(() => false),
    requiresHeartbeatService()
      ? Location.hasStartedLocationUpdatesAsync(HEARTBEAT_TASK_NAME).catch(
          () => false,
        )
      : Promise.resolve(true),
  ]);
  return { geofencingActive, heartbeatActive };
}

export async function startHeartbeatService(
  intervalMs: number,
  restart = false,
): Promise<void> {
  if (!requiresHeartbeatService()) return;
  if (
    restart &&
    (await Location.hasStartedLocationUpdatesAsync(HEARTBEAT_TASK_NAME).catch(
      () => false,
    ))
  ) {
    await Location.stopLocationUpdatesAsync(HEARTBEAT_TASK_NAME);
  }
  await Location.startLocationUpdatesAsync(HEARTBEAT_TASK_NAME, {
    accuracy: Location.Accuracy.Balanced,
    timeInterval: intervalMs,
    distanceInterval: 0,
    foregroundService: {
      notificationTitle: "Fieldmark attendance active",
      notificationBody: "Workplace monitoring is running in the background.",
      notificationColor: "#006D4C",
      killServiceOnDestroy: false,
    },
  });
}

export async function stopNativeMonitoring(): Promise<void> {
  const status = await getNativeMonitoringStatus();
  await Promise.all([
    status.geofencingActive
      ? Location.stopGeofencingAsync(GEOFENCE_TASK_NAME).catch(() => undefined)
      : Promise.resolve(),
    requiresHeartbeatService() && status.heartbeatActive
      ? Location.stopLocationUpdatesAsync(HEARTBEAT_TASK_NAME).catch(
          () => undefined,
        )
      : Promise.resolve(),
  ]);
}

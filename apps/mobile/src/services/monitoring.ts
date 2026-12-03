import type {
  DeviceTrackability,
  GeofenceLocation,
  TrackabilityState,
} from "@fieldmark/shared";
import { IOS_MAX_GEOFENCES } from "@fieldmark/shared";
import * as Location from "expo-location";
import { Platform } from "react-native";

import { GEOFENCE_TASK_NAME } from "../config";
import { updateTrackability } from "../lib/api";
import { clearQueuedEvents } from "./eventQueue";
import {
  clearGeofenceRuntime,
  getGeofenceRuntime,
  saveGeofenceRuntime,
} from "./geofenceRuntime";
import {
  getNativeMonitoringStatus,
  heartbeatIntervalMs,
  requiresHeartbeatService,
  startHeartbeatService,
  stopNativeMonitoring,
} from "./nativeMonitoring";

export interface LocalTrackability {
  state: TrackabilityState;
  permission: string;
  servicesEnabled: boolean;
  backgroundGranted: boolean;
  foregroundGranted: boolean;
  monitoringActive: boolean;
  capacityExceeded: boolean;
  message: string;
}

function platformName(): "ios" | "android" | "unknown" {
  if (Platform.OS === "ios" || Platform.OS === "android") return Platform.OS;
  return "unknown";
}

export async function inspectTrackability(
  activeLocationCount: number,
): Promise<LocalTrackability> {
  const [servicesCheck, foreground, background, nativeMonitoring] =
    await Promise.all([
      Location.hasServicesEnabledAsync()
        .then((enabled) => ({ enabled, failed: false }))
        .catch(() => ({ enabled: false, failed: true })),
      Location.getForegroundPermissionsAsync(),
      Location.getBackgroundPermissionsAsync(),
      getNativeMonitoringStatus(),
    ]);
  const monitoringActive =
    nativeMonitoring.geofencingActive && nativeMonitoring.heartbeatActive;
  const servicesEnabled = servicesCheck.enabled;
  const capacityExceeded =
    Platform.OS === "ios" && activeLocationCount > IOS_MAX_GEOFENCES;
  const permission = `foreground:${foreground.status};background:${background.status}`;

  if (servicesCheck.failed) {
    return {
      state: "unknown",
      permission,
      servicesEnabled,
      backgroundGranted: background.granted,
      foregroundGranted: foreground.granted,
      monitoringActive,
      capacityExceeded,
      message:
        "Location status could not be verified. Reopen Fieldmark and check your phone settings.",
    };
  }

  if (!servicesEnabled) {
    return {
      state: "services_disabled",
      permission,
      servicesEnabled,
      backgroundGranted: background.granted,
      foregroundGranted: foreground.granted,
      monitoringActive,
      capacityExceeded,
      message:
        "Location services are off. Fieldmark cannot detect arrivals or departures.",
    };
  }
  if (!foreground.granted) {
    return {
      state: "permission_denied",
      permission,
      servicesEnabled,
      backgroundGranted: background.granted,
      foregroundGranted: foreground.granted,
      monitoringActive,
      capacityExceeded,
      message:
        "Location access is off. Attendance will not be recorded automatically.",
    };
  }
  if (!background.granted) {
    return {
      state: "foreground_only",
      permission,
      servicesEnabled,
      backgroundGranted: background.granted,
      foregroundGranted: foreground.granted,
      monitoringActive,
      capacityExceeded,
      message:
        "Allow location at all times so Fieldmark can record attendance when closed.",
    };
  }
  if (capacityExceeded) {
    return {
      state: "unknown",
      permission,
      servicesEnabled,
      backgroundGranted: background.granted,
      foregroundGranted: foreground.granted,
      monitoringActive: false,
      capacityExceeded,
      message: `Monitoring is paused because iOS supports ${IOS_MAX_GEOFENCES} assigned locations at once. Contact an admin.`,
    };
  }
  if (activeLocationCount > 0 && !monitoringActive) {
    return {
      state: "unknown",
      permission,
      servicesEnabled,
      backgroundGranted: background.granted,
      foregroundGranted: foreground.granted,
      monitoringActive,
      capacityExceeded,
      message:
        "Workplace monitoring is not running. Open Fieldmark to restart it.",
    };
  }
  return {
    state: "trackable",
    permission,
    servicesEnabled,
    backgroundGranted: background.granted,
    foregroundGranted: foreground.granted,
    monitoringActive: activeLocationCount === 0 ? true : monitoringActive,
    capacityExceeded,
    message:
      activeLocationCount === 0
        ? "No active workplaces are currently assigned."
        : "Background workplace monitoring is active.",
  };
}

export async function requestLocationPermissions(): Promise<{
  foregroundGranted: boolean;
  backgroundGranted: boolean;
}> {
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (!foreground.granted) {
    return { foregroundGranted: false, backgroundGranted: false };
  }
  const background = await Location.requestBackgroundPermissionsAsync();
  return {
    foregroundGranted: true,
    backgroundGranted: background.granted,
  };
}

export async function configureGeofencing(input: {
  userId: string;
  dwellSeconds: number;
  trackabilityStaleMinutes: number;
  locations: GeofenceLocation[];
}): Promise<LocalTrackability> {
  const active = input.locations.filter((location) => location.isActive);
  const regionSignature = active
    .map(
      (location) =>
        `${location.id}:${location.latitude}:${location.longitude}:${location.radiusM}`,
    )
    .sort()
    .join("|");
  let state = await inspectTrackability(active.length);

  const canMonitor =
    state.servicesEnabled &&
    state.foregroundGranted &&
    state.backgroundGranted &&
    !state.capacityExceeded;

  if (!canMonitor || active.length === 0) {
    await stopNativeMonitoring();
    await clearGeofenceRuntime();
    return inspectTrackability(active.length);
  }

  const runtime = await getGeofenceRuntime();
  const intervalMs = heartbeatIntervalMs(input.trackabilityStaleMinutes);
  const nativeMonitoring = await getNativeMonitoringStatus();
  const geofenceConfigurationChanged =
    runtime?.userId !== input.userId ||
    runtime.dwellSeconds !== input.dwellSeconds ||
    runtime.regionSignature !== regionSignature;
  const heartbeatConfigurationChanged =
    runtime?.userId !== input.userId ||
    runtime?.heartbeatIntervalMs !== intervalMs;

  if (geofenceConfigurationChanged || heartbeatConfigurationChanged) {
    await saveGeofenceRuntime({
      userId: input.userId,
      dwellSeconds: input.dwellSeconds,
      locationIds: active.map((location) => location.id),
      regionSignature,
      heartbeatIntervalMs: intervalMs,
    });
  }
  if (!nativeMonitoring.geofencingActive || geofenceConfigurationChanged) {
    await Location.startGeofencingAsync(
      GEOFENCE_TASK_NAME,
      active.map((location) => ({
        identifier: location.id,
        latitude: location.latitude,
        longitude: location.longitude,
        radius: location.radiusM,
        notifyOnEnter: true,
        notifyOnExit: true,
      })),
    );
  }
  if (
    requiresHeartbeatService() &&
    (!nativeMonitoring.heartbeatActive || heartbeatConfigurationChanged)
  ) {
    await startHeartbeatService(
      intervalMs,
      nativeMonitoring.heartbeatActive && heartbeatConfigurationChanged,
    );
  }
  state = await inspectTrackability(active.length);
  return state;
}

export async function stopGeofencing(options?: {
  discardQueuedEvents?: boolean;
}): Promise<void> {
  const runtime = await getGeofenceRuntime();
  await stopNativeMonitoring();
  await clearGeofenceRuntime();
  if (options?.discardQueuedEvents && runtime) {
    await clearQueuedEvents(runtime.userId);
  }
}

export async function sendTrackabilityHeartbeat(
  input: {
    local: LocalTrackability;
    lastSyncAt: string | null;
  },
  expectedUserId?: string,
): Promise<{
  trackability: DeviceTrackability;
  sessionAutoClosed: boolean;
  autoClosedSessionId: string | null;
}> {
  return updateTrackability(
    {
      state: input.local.state,
      platform: platformName(),
      permission: input.local.permission,
      servicesEnabled: input.local.servicesEnabled,
      lastHeartbeatAt: new Date().toISOString(),
      lastSyncAt: input.lastSyncAt,
    },
    expectedUserId,
  );
}

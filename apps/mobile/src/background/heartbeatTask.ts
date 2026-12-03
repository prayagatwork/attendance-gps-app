import * as TaskManager from "expo-task-manager";

import { HEARTBEAT_TASK_NAME } from "../config";
import { isSessionEndedError } from "../lib/api";
import { getAuthSession } from "../lib/storage";
import { syncQueuedEvents } from "../services/eventQueue";
import {
  getGeofenceRuntime,
  resolveDueBoundaryCandidates,
} from "../services/geofenceRuntime";
import {
  inspectTrackability,
  sendTrackabilityHeartbeat,
  stopGeofencing,
} from "../services/monitoring";

TaskManager.defineTask(HEARTBEAT_TASK_NAME, async ({ error }) => {
  if (error) return;

  try {
    // Native location delivery is only a wake-up signal; no coordinates are uploaded here.
    const runtime = await getGeofenceRuntime();
    if (!runtime) {
      await stopGeofencing();
      return;
    }

    const session = await getAuthSession();
    if (!session || session.userId !== runtime.userId) {
      await stopGeofencing({ discardQueuedEvents: true });
      return;
    }

    await resolveDueBoundaryCandidates(runtime.userId);
    let lastSyncAt: string | null = null;
    try {
      await syncQueuedEvents(runtime.userId);
      lastSyncAt = new Date().toISOString();
    } catch (syncError) {
      if (isSessionEndedError(syncError)) {
        await stopGeofencing({ discardQueuedEvents: true });
        return;
      }
      // Queued attendance events remain durable while the device is offline.
    }

    const local = await inspectTrackability(runtime.locationIds.length);
    await sendTrackabilityHeartbeat({ local, lastSyncAt }, runtime.userId);
  } catch (taskError) {
    if (isSessionEndedError(taskError)) {
      await stopGeofencing({ discardQueuedEvents: true });
    }
    // A later native location update retries transient service or network errors.
  }
});

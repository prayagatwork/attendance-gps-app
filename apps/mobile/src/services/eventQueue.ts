import AsyncStorage from "@react-native-async-storage/async-storage";
import type {
  GeofenceEventInput,
  GeofenceEventResult,
} from "@fieldmark/shared";

import { sendGeofenceBatch } from "../lib/api";
import { getAuthSession } from "../lib/storage";
import { showAttendanceConfirmation } from "./notifications";

const QUEUE_KEY = "fieldmark.geofence-event-queue.v1";

export interface QueuedGeofenceEvent {
  ownerUserId: string;
  event: GeofenceEventInput;
  queuedAt: string;
  attempts: number;
  lastAttemptAt: string | null;
}

let mutation = Promise.resolve();
const syncPromises = new Map<string, Promise<GeofenceEventResult[]>>();

async function readQueue(): Promise<QueuedGeofenceEvent[]> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as QueuedGeofenceEvent[]) : [];
  } catch {
    await AsyncStorage.removeItem(QUEUE_KEY);
    return [];
  }
}

async function writeQueue(queue: QueuedGeofenceEvent[]): Promise<void> {
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

async function mutateQueue(
  update: (queue: QueuedGeofenceEvent[]) => QueuedGeofenceEvent[],
): Promise<void> {
  mutation = mutation
    .catch(() => undefined)
    .then(async () => {
      const queue = await readQueue();
      await writeQueue(update(queue));
    });
  await mutation;
}

export async function queueGeofenceEvent(
  ownerUserId: string,
  event: GeofenceEventInput,
): Promise<void> {
  await mutateQueue((queue) => {
    if (
      queue.some((item) => item.event.idempotencyKey === event.idempotencyKey)
    ) {
      return queue;
    }
    return [
      ...queue,
      {
        ownerUserId,
        event,
        queuedAt: new Date().toISOString(),
        attempts: 0,
        lastAttemptAt: null,
      },
    ];
  });
}

export async function getQueuedEventCount(
  ownerUserId: string,
): Promise<number> {
  await mutation;
  return (await readQueue()).filter((item) => item.ownerUserId === ownerUserId)
    .length;
}

export async function clearQueuedEvents(ownerUserId: string): Promise<void> {
  await mutateQueue((queue) =>
    queue.filter((item) => item.ownerUserId !== ownerUserId),
  );
}

export async function syncQueuedEvents(
  ownerUserId: string,
): Promise<GeofenceEventResult[]> {
  const existing = syncPromises.get(ownerUserId);
  if (existing) return existing;
  const promise = (async () => {
    await mutation;
    const session = await getAuthSession();
    if (!session || session.userId !== ownerUserId) return [];

    const queue = await readQueue();
    const pending = queue
      .filter((item) => item.ownerUserId === ownerUserId)
      .slice(0, 50);
    if (pending.length === 0) return [];

    const attemptTime = new Date().toISOString();
    await mutateQueue((current) =>
      current.map((item) =>
        pending.some(
          (entry) => entry.event.idempotencyKey === item.event.idempotencyKey,
        )
          ? { ...item, attempts: item.attempts + 1, lastAttemptAt: attemptTime }
          : item,
      ),
    );

    const results = await sendGeofenceBatch(
      pending.map((item) => item.event),
      ownerUserId,
    );
    const completedKeys = new Set(
      results.map((result) => result.idempotencyKey),
    );
    await mutateQueue((current) =>
      current.filter((item) => !completedKeys.has(item.event.idempotencyKey)),
    );

    await Promise.allSettled(results.map(showAttendanceConfirmation));
    return results;
  })().finally(() => {
    if (syncPromises.get(ownerUserId) === promise) {
      syncPromises.delete(ownerUserId);
    }
  });
  syncPromises.set(ownerUserId, promise);
  return promise;
}

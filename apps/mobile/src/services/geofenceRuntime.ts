import AsyncStorage from "@react-native-async-storage/async-storage";
import type { GeofenceEventInput, GeofenceTransition } from "@fieldmark/shared";
import * as Location from "expo-location";

import { isSessionEndedError } from "../lib/api";
import { getAuthSession } from "../lib/storage";
import {
  clearQueuedEvents,
  queueGeofenceEvent,
  syncQueuedEvents,
} from "./eventQueue";
import { stopNativeMonitoring } from "./nativeMonitoring";

const RUNTIME_KEY = "fieldmark.geofence-runtime.v1";
const CANDIDATES_KEY = "fieldmark.geofence-candidates.v1";
let candidateMutation = Promise.resolve();

export interface GeofenceRuntimeConfig {
  userId: string;
  dwellSeconds: number;
  locationIds: string[];
  regionSignature: string;
  heartbeatIntervalMs: number;
}

interface BoundaryCandidate {
  id: string;
  ownerUserId: string;
  locationId: string;
  transition: GeofenceTransition;
  deviceTimestamp: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  dwellSeconds: number;
}

export async function saveGeofenceRuntime(
  config: GeofenceRuntimeConfig,
): Promise<void> {
  await AsyncStorage.setItem(RUNTIME_KEY, JSON.stringify(config));
}

export async function getGeofenceRuntime(): Promise<GeofenceRuntimeConfig | null> {
  const raw = await AsyncStorage.getItem(RUNTIME_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as GeofenceRuntimeConfig;
  } catch {
    await AsyncStorage.removeItem(RUNTIME_KEY);
    return null;
  }
}

export async function clearGeofenceRuntime(): Promise<void> {
  await Promise.all([
    AsyncStorage.removeItem(RUNTIME_KEY),
    AsyncStorage.removeItem(CANDIDATES_KEY),
  ]);
}

async function stopEndedSessionMonitoring(ownerUserId: string): Promise<void> {
  const runtime = await getGeofenceRuntime();
  if (runtime && runtime.userId !== ownerUserId) return;
  await stopNativeMonitoring();
  await Promise.all([clearGeofenceRuntime(), clearQueuedEvents(ownerUserId)]);
}

async function readCandidates(): Promise<BoundaryCandidate[]> {
  const raw = await AsyncStorage.getItem(CANDIDATES_KEY);
  if (!raw) return [];
  try {
    const value = JSON.parse(raw) as unknown;
    return Array.isArray(value) ? (value as BoundaryCandidate[]) : [];
  } catch {
    await AsyncStorage.removeItem(CANDIDATES_KEY);
    return [];
  }
}

async function saveCandidates(candidates: BoundaryCandidate[]): Promise<void> {
  await AsyncStorage.setItem(CANDIDATES_KEY, JSON.stringify(candidates));
}

async function mutateCandidates(
  update: (candidates: BoundaryCandidate[]) => BoundaryCandidate[],
): Promise<void> {
  candidateMutation = candidateMutation
    .catch(() => undefined)
    .then(async () => {
      await saveCandidates(update(await readCandidates()));
    });
  await candidateMutation;
}

function radians(value: number): number {
  return (value * Math.PI) / 180;
}

function distanceMeters(
  first: { latitude: number; longitude: number },
  second: { latitude: number; longitude: number },
): number {
  const earthRadiusM = 6_371_000;
  const latDelta = radians(second.latitude - first.latitude);
  const lonDelta = radians(second.longitude - first.longitude);
  const a =
    Math.sin(latDelta / 2) ** 2 +
    Math.cos(radians(first.latitude)) *
      Math.cos(radians(second.latitude)) *
      Math.sin(lonDelta / 2) ** 2;
  return earthRadiusM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function makeEvent(
  candidate: BoundaryCandidate,
  fix: Location.LocationObject,
): GeofenceEventInput {
  return {
    idempotencyKey: candidate.id,
    locationId: candidate.locationId,
    transition: candidate.transition,
    deviceTimestamp: candidate.deviceTimestamp,
    latitude: fix.coords.latitude,
    longitude: fix.coords.longitude,
    accuracyM: Math.max(0, fix.coords.accuracy ?? candidate.radiusM),
    dwellSeconds: Math.max(
      candidate.dwellSeconds,
      Math.floor(
        (Date.now() - new Date(candidate.deviceTimestamp).getTime()) / 1000,
      ),
    ),
  };
}

async function confirmCandidate(candidateId: string): Promise<boolean> {
  await candidateMutation;
  const candidates = await readCandidates();
  const candidate = candidates.find((item) => item.id === candidateId);
  if (!candidate) return false;
  const elapsed = Date.now() - new Date(candidate.deviceTimestamp).getTime();
  if (elapsed < candidate.dwellSeconds * 1000) return false;

  const current = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.Balanced,
  });
  const distance = distanceMeters(candidate, current.coords);
  const stillMatches =
    candidate.transition === "enter"
      ? distance <= candidate.radiusM
      : distance > candidate.radiusM;

  let wasCurrent = false;
  await mutateCandidates((current) => {
    wasCurrent = current.some((item) => item.id === candidate.id);
    return current.filter((item) => item.id !== candidate.id);
  });
  if (!wasCurrent) return false;
  if (!stillMatches) return false;

  await queueGeofenceEvent(
    candidate.ownerUserId,
    makeEvent(candidate, current),
  );
  try {
    await syncQueuedEvents(candidate.ownerUserId);
  } catch (error) {
    if (isSessionEndedError(error)) {
      await stopEndedSessionMonitoring(candidate.ownerUserId);
      return false;
    }
    // The durable queue owns retries when connectivity returns.
  }
  return true;
}

export async function recordBoundaryCandidate(input: {
  locationId: string;
  transition: GeofenceTransition;
  latitude: number;
  longitude: number;
  radiusM: number;
}): Promise<void> {
  const runtime = await getGeofenceRuntime();
  if (!runtime || !runtime.locationIds.includes(input.locationId)) return;
  const session = await getAuthSession();
  if (!session || session.userId !== runtime.userId) {
    await stopEndedSessionMonitoring(runtime.userId);
    return;
  }

  const now = new Date().toISOString();
  const candidate: BoundaryCandidate = {
    id: `${input.locationId}:${input.transition}:${now}`,
    ownerUserId: runtime.userId,
    locationId: input.locationId,
    transition: input.transition,
    deviceTimestamp: now,
    latitude: input.latitude,
    longitude: input.longitude,
    radiusM: input.radiusM,
    dwellSeconds: Math.max(0, runtime.dwellSeconds),
  };
  await mutateCandidates((current) => [
    ...current.filter((item) => item.locationId !== input.locationId),
    candidate,
  ]);

  await new Promise((resolve) =>
    setTimeout(resolve, candidate.dwellSeconds * 1000),
  );
  await confirmCandidate(candidate.id);
}

export async function resolveDueBoundaryCandidates(
  ownerUserId: string,
): Promise<void> {
  const candidates = (await readCandidates()).filter(
    (item) =>
      item.ownerUserId === ownerUserId &&
      Date.now() - new Date(item.deviceTimestamp).getTime() >=
        item.dwellSeconds * 1000,
  );
  for (const candidate of candidates) {
    try {
      await confirmCandidate(candidate.id);
    } catch {
      // A later foreground activation can retry an unavailable location fix.
    }
  }
}

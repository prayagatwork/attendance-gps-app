import type {
  AttendanceSession,
  AuthResponse,
  CorrectionRequest,
  DeviceTrackability,
  GeofenceEventInput,
  GeofenceEventResult,
  LeaveRequest,
  MobileRelease,
  SalarySummary,
  MobileBootstrap,
  Paginated,
  TrackabilityState,
} from "@fieldmark/shared";

import { API_CONFIGURATION_ERROR, API_URL } from "../config";
import {
  type AuthSession,
  clearAuthSession,
  getAuthSession,
  replaceAuthTokens,
} from "./storage";

type RequestOptions = RequestInit & {
  authenticated?: boolean;
  expectedUserId?: string;
  timeoutMs?: number;
};

interface RefreshResponse {
  token: string;
  refreshToken: string;
}

const SESSION_ENDED_CODE = "session_ended";
const SESSION_CHANGED_CODE = "session_changed";
const sessionEndedListeners = new Set<(error: ApiError) => void>();
let refreshFlight: {
  refreshToken: string | null;
  promise: Promise<string>;
} | null = null;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function parseErrorMessage(value: unknown, fallback: string): string {
  if (
    value &&
    typeof value === "object" &&
    "error" in value &&
    value.error &&
    typeof value.error === "object" &&
    "message" in value.error &&
    typeof value.error.message === "string"
  ) {
    return value.error.message;
  }
  return fallback;
}

function parseErrorCode(value: unknown): string {
  if (
    value &&
    typeof value === "object" &&
    "error" in value &&
    value.error &&
    typeof value.error === "object" &&
    "code" in value.error &&
    typeof value.error.code === "string"
  ) {
    return value.error.code;
  }
  return "request_failed";
}

function sessionEndedError(): ApiError {
  return new ApiError(
    "Your session has ended. Sign in again.",
    401,
    SESSION_ENDED_CODE,
  );
}

function sessionChangedError(): ApiError {
  return new ApiError(
    "The signed-in account changed while this request was running.",
    0,
    SESSION_CHANGED_CODE,
  );
}

function notifySessionEnded(error: ApiError): void {
  for (const listener of sessionEndedListeners) {
    try {
      listener(error);
    } catch {
      // Session cleanup must continue even if a UI listener fails.
    }
  }
}

export function isSessionEndedError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.code === SESSION_ENDED_CODE;
}

export function subscribeToSessionEnded(
  listener: (error: ApiError) => void,
): () => void {
  sessionEndedListeners.add(listener);
  return () => sessionEndedListeners.delete(listener);
}

function isRefreshResponse(value: unknown): value is RefreshResponse {
  return (
    value !== null &&
    typeof value === "object" &&
    "token" in value &&
    typeof value.token === "string" &&
    Boolean(value.token) &&
    "refreshToken" in value &&
    typeof value.refreshToken === "string" &&
    Boolean(value.refreshToken)
  );
}

function isAuthResponse(value: unknown): value is AuthResponse {
  return (
    isRefreshResponse(value) &&
    "user" in value &&
    value.user !== null &&
    typeof value.user === "object" &&
    "id" in value.user &&
    typeof value.user.id === "string" &&
    Boolean(value.user.id) &&
    "role" in value.user &&
    typeof value.user.role === "string"
  );
}

async function requestOnce<T>(
  path: string,
  options: RequestOptions,
  accessToken: string | null,
): Promise<T> {
  if (API_CONFIGURATION_ERROR) {
    throw new ApiError(API_CONFIGURATION_ERROR, 0, "api_not_configured");
  }

  const {
    authenticated: _authenticated,
    expectedUserId: _expectedUserId,
    timeoutMs = 15_000,
    ...requestInit
  } = options;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  if (options.body) headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);

  try {
    const response = await fetch(`${API_URL}${path}`, {
      ...requestInit,
      headers,
      signal: controller.signal,
    });
    const raw = await response.text();
    let body: unknown = null;
    if (raw) {
      try {
        body = JSON.parse(raw) as unknown;
      } catch {
        if (!response.ok) {
          throw new ApiError(
            "The server returned an invalid response.",
            response.status,
            "invalid_json",
          );
        }
      }
    }
    if (!response.ok) {
      throw new ApiError(
        parseErrorMessage(body, `Request failed (${response.status}).`),
        response.status,
        parseErrorCode(body),
      );
    }
    return body as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new ApiError("The server took too long to respond.", 0, "timeout");
    }
    throw new ApiError(
      "Fieldmark could not reach the server. Check your connection and try again.",
      0,
      "network_error",
    );
  } finally {
    clearTimeout(timeout);
  }
}

async function endSession(expected: AuthSession): Promise<never> {
  const cleared = await clearAuthSession(expected);
  if (!cleared) throw sessionChangedError();
  const error = sessionEndedError();
  notifySessionEnded(error);
  throw error;
}

async function performRefresh(session: AuthSession): Promise<string> {
  if (!session.refreshToken) return endSession(session);

  let response: RefreshResponse;
  try {
    const value = await requestOnce<unknown>(
      "/auth/refresh",
      {
        method: "POST",
        authenticated: false,
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      },
      null,
    );
    if (!isRefreshResponse(value)) {
      throw new ApiError(
        "The server returned an invalid session response.",
        0,
        "invalid_refresh_response",
      );
    }
    response = value;
  } catch (error) {
    if (
      error instanceof ApiError &&
      (error.status === 400 || error.status === 401 || error.status === 403)
    ) {
      return endSession(session);
    }
    throw error;
  }

  const updated = await replaceAuthTokens(session, {
    accessToken: response.token,
    refreshToken: response.refreshToken,
  });
  if (!updated) throw sessionChangedError();
  return updated.accessToken;
}

function refreshAccessToken(session: AuthSession): Promise<string> {
  if (refreshFlight) {
    if (refreshFlight.refreshToken !== session.refreshToken) {
      return Promise.reject(sessionChangedError());
    }
    return refreshFlight.promise;
  }

  const promise = performRefresh(session).finally(() => {
    if (refreshFlight?.promise === promise) refreshFlight = null;
  });
  refreshFlight = { refreshToken: session.refreshToken, promise };
  return promise;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  if (options.authenticated === false) {
    return requestOnce<T>(path, options, null);
  }

  const session = await getAuthSession();
  if (!session) throw sessionEndedError();
  if (options.expectedUserId && session.userId !== options.expectedUserId) {
    throw sessionChangedError();
  }

  try {
    return await requestOnce<T>(path, options, session.accessToken);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;

    const current = await getAuthSession();
    if (
      !current ||
      current.userId !== session.userId ||
      (options.expectedUserId && current.userId !== options.expectedUserId)
    ) {
      throw sessionChangedError();
    }

    const retryToken =
      current.accessToken !== session.accessToken
        ? current.accessToken
        : await refreshAccessToken(current);
    return requestOnce<T>(path, options, retryToken);
  }
}

export async function login(
  email: string,
  password: string,
): Promise<AuthResponse> {
  const response = await apiRequest<unknown>("/auth/login", {
    method: "POST",
    authenticated: false,
    body: JSON.stringify({ email, password }),
  });
  if (!isAuthResponse(response)) {
    throw new ApiError(
      "The server returned an invalid sign-in response.",
      0,
      "invalid_auth_response",
    );
  }
  return response;
}

export async function logout(): Promise<void> {
  const session = await getAuthSession();
  try {
    if (session?.refreshToken) {
      await requestOnce(
        "/auth/logout",
        {
          method: "POST",
          authenticated: false,
          timeoutMs: 5_000,
          body: JSON.stringify({ refreshToken: session.refreshToken }),
        },
        null,
      );
    }
  } catch {
    // Revocation is best-effort; local credentials are always removed.
  } finally {
    await clearAuthSession();
  }
}

export function getMobileRelease(): Promise<MobileRelease | null> {
  return apiRequest<MobileRelease | null>("/mobile-release", {
    authenticated: false,
    timeoutMs: 8_000,
  });
}

export function getMobileBootstrap(): Promise<MobileBootstrap> {
  return apiRequest<MobileBootstrap>("/mobile/bootstrap");
}

export function getAttendance(params: {
  from: string;
  to: string;
  page?: number;
  pageSize?: number;
}): Promise<Paginated<AttendanceSession>> {
  const query = new URLSearchParams({
    from: params.from,
    to: params.to,
    page: `${params.page ?? 1}`,
    pageSize: `${params.pageSize ?? 100}`,
  });
  return apiRequest<Paginated<AttendanceSession>>(
    `/me/attendance?${query.toString()}`,
  );
}

export function getMyCorrections(): Promise<CorrectionRequest[]> {
  return apiRequest<CorrectionRequest[]>("/me/corrections");
}

export async function createCorrection(input: {
  sessionId: string | null;
  locationId: string;
  reason: string;
  requestedInTime: string;
  requestedOutTime: string;
}): Promise<CorrectionRequest> {
  const response = await apiRequest<{ correction: CorrectionRequest }>(
    "/corrections",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return response.correction;
}

export function getMyLeaves(): Promise<LeaveRequest[]> {
  return apiRequest<LeaveRequest[]>("/me/leaves");
}

export function getMySalary(): Promise<SalarySummary> {
  return apiRequest<SalarySummary>("/me/salary");
}

export async function createLeave(input: {
  leaveType: "planned" | "same_day";
  leaveDate: string;
  duration: "full_day" | "half_day";
  reason: string;
  sameDayAcknowledged: boolean;
}): Promise<LeaveRequest> {
  const response = await apiRequest<{ leave: LeaveRequest }>("/leaves", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return response.leave;
}

export async function updateTrackability(
  input: {
    state: TrackabilityState;
    platform: "ios" | "android" | "unknown";
    permission: string;
    servicesEnabled: boolean;
    lastHeartbeatAt: string;
    lastSyncAt: string | null;
  },
  expectedUserId?: string,
): Promise<{
  trackability: DeviceTrackability;
  sessionAutoClosed: boolean;
  autoClosedSessionId: string | null;
}> {
  return apiRequest<{
    trackability: DeviceTrackability;
    sessionAutoClosed: boolean;
    autoClosedSessionId: string | null;
  }>("/mobile/trackability", {
    method: "PUT",
    expectedUserId,
    body: JSON.stringify(input),
  });
}

export async function sendGeofenceBatch(
  events: GeofenceEventInput[],
  ownerUserId: string,
): Promise<GeofenceEventResult[]> {
  const response = await apiRequest<{ results: GeofenceEventResult[] }>(
    "/mobile/geofence-events/batch",
    {
      method: "POST",
      expectedUserId: ownerUserId,
      body: JSON.stringify({ events }),
    },
  );
  return response.results;
}

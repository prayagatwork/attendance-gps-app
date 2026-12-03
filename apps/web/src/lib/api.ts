import type {
  AttendancePolicy,
  AttendanceSession,
  AuditEntry,
  AuthResponse,
  CorrectionRequest,
  DashboardSummary,
  GeofenceLocation,
  LeaveRequest,
  NotificationSchedule,
  Paginated,
  ReportSummary,
  SalarySummary,
  UserSummary,
} from "@fieldmark/shared";
import { demoApi } from "./demo";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "/api";
const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "true";
const TOKEN_KEY = "fieldmark.accessToken";
const REFRESH_TOKEN_KEY = "fieldmark.refreshToken";
const USER_KEY = "fieldmark.user";
const UNAUTHORIZED_EVENT = "fieldmark:unauthorized";
const REFRESH_LOCK_NAME = "fieldmark:refresh-session";
const REFRESH_TIMEOUT_MS = 15_000;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

interface StoredSession {
  token: string | null;
  refreshToken: string | null;
  storage: Storage;
}

interface RefreshResponse {
  token: string;
  refreshToken: string;
}

type SessionSnapshot = Pick<StoredSession, "token" | "refreshToken">;
type RefreshOutcome =
  | { kind: "recovered" }
  | { kind: "terminal" }
  | { kind: "transient"; error: ApiError };

let refreshPromise: Promise<RefreshOutcome> | null = null;
let unauthorizedDispatched = false;

function readSessionFrom(storage: Storage): StoredSession {
  return {
    token: storage.getItem(TOKEN_KEY),
    refreshToken: storage.getItem(REFRESH_TOKEN_KEY),
    storage,
  };
}

function getStoredSession(): StoredSession | null {
  const local = readSessionFrom(localStorage);
  const current = readSessionFrom(sessionStorage);

  if (local.token && local.refreshToken) return local;
  if (current.token && current.refreshToken) return current;
  if (local.refreshToken) return local;
  if (current.refreshToken) return current;
  if (local.token) return local;
  if (current.token) return current;
  return null;
}

function clearStoredSession() {
  for (const storage of [localStorage, sessionStorage]) {
    storage.removeItem(TOKEN_KEY);
    storage.removeItem(REFRESH_TOKEN_KEY);
    storage.removeItem(USER_KEY);
  }
}

function writeSession(
  storage: Storage,
  { token, refreshToken }: RefreshResponse,
) {
  const otherStorage = storage === localStorage ? sessionStorage : localStorage;
  otherStorage.removeItem(TOKEN_KEY);
  otherStorage.removeItem(REFRESH_TOKEN_KEY);
  otherStorage.removeItem(USER_KEY);
  storage.setItem(TOKEN_KEY, token);
  storage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  unauthorizedDispatched = false;
}

function persistSession(result: AuthResponse, remember: boolean) {
  clearStoredSession();
  const storage = remember ? localStorage : sessionStorage;
  writeSession(storage, result);
  storage.setItem(USER_KEY, JSON.stringify(result.user));
}

function isUserSummary(value: unknown): value is UserSummary {
  if (!value || typeof value !== "object") return false;
  const user = value as Partial<UserSummary>;
  return (
    typeof user.id === "string" &&
    typeof user.name === "string" &&
    typeof user.email === "string" &&
    (user.role === "admin" || user.role === "employee") &&
    (user.status === "active" ||
      user.status === "inactive" ||
      user.status === "invited") &&
    Array.isArray(user.locationIds)
  );
}

function getCachedUser(): UserSummary | null {
  const session = getStoredSession();
  if (!session) return null;
  const raw = session.storage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return isUserSummary(value) ? value : null;
  } catch {
    return null;
  }
}

function cacheUser(user: UserSummary): void {
  const session = getStoredSession();
  if (session) session.storage.setItem(USER_KEY, JSON.stringify(user));
}

function getToken() {
  return getStoredSession()?.token ?? null;
}

function dispatchUnauthorized() {
  if (unauthorizedDispatched) return;
  unauthorizedDispatched = true;
  window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
}

function isRefreshResponse(value: unknown): value is RefreshResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as Partial<RefreshResponse>;
  return (
    typeof response.token === "string" &&
    response.token.length > 0 &&
    typeof response.refreshToken === "string" &&
    response.refreshToken.length > 0
  );
}

async function performRefresh(
  expected: SessionSnapshot,
): Promise<RefreshOutcome> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS);
  try {
    // This read must happen after acquiring the cross-tab lock.
    const session = getStoredSession();
    if (
      session?.token !== expected.token ||
      session?.refreshToken !== expected.refreshToken
    ) {
      return session?.token ? { kind: "recovered" } : { kind: "terminal" };
    }
    if (!session.refreshToken) return { kind: "terminal" };

    const response = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refreshToken: session.refreshToken }),
      signal: controller.signal,
    });
    if ([400, 401, 403].includes(response.status)) return { kind: "terminal" };
    if (!response.ok) {
      return { kind: "transient", error: await responseError(response) };
    }

    let result: unknown;
    try {
      result = await response.json();
    } catch {
      return {
        kind: "transient",
        error: new ApiError(
          "The server returned an invalid session response.",
          response.status,
          "invalid_refresh_response",
        ),
      };
    }
    if (!isRefreshResponse(result)) {
      return {
        kind: "transient",
        error: new ApiError(
          "The server returned an invalid session response.",
          response.status,
          "invalid_refresh_response",
        ),
      };
    }

    const currentSession = getStoredSession();
    if (currentSession?.refreshToken !== session.refreshToken) {
      return currentSession?.token
        ? { kind: "recovered" }
        : { kind: "terminal" };
    }

    writeSession(session.storage, result);
    return { kind: "recovered" };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return {
        kind: "transient",
        error: new ApiError(
          "The server took too long to refresh your session.",
          0,
          "refresh_timeout",
        ),
      };
    }
    return {
      kind: "transient",
      error: new ApiError(
        "Fieldmark could not reach the server to refresh your session.",
        0,
        "refresh_network_error",
      ),
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function refreshAcrossTabs(
  expected: SessionSnapshot,
): Promise<RefreshOutcome> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    try {
      return await navigator.locks.request(REFRESH_LOCK_NAME, () =>
        performRefresh(expected),
      );
    } catch {
      // Fall through to the per-tab refresh path when Web Locks is unavailable.
    }
  }
  return performRefresh(expected);
}

function refreshSession(expected: SessionSnapshot): Promise<RefreshOutcome> {
  if (!refreshPromise) {
    refreshPromise = refreshAcrossTabs(expected).finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

function toQuery(params: Record<string, string | number | undefined>) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== "") search.set(key, String(value));
  });
  const result = search.toString();
  return result ? `?${result}` : "";
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetchWithAuth(path, options);
  if (!response.ok) throw await responseError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

async function fetchWithAuth(
  path: string,
  options: RequestInit = {},
  retryAfterRefresh = true,
): Promise<Response> {
  const sessionAtRequest = getStoredSession();
  const token = sessionAtRequest?.token ?? null;
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  headers.set("Accept", "application/json");

  const response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (response.status !== 401 || path === "/auth/login") return response;

  if (retryAfterRefresh) {
    const currentSession = getStoredSession();
    const sessionChanged = Boolean(
      currentSession?.token &&
      (currentSession.token !== sessionAtRequest?.token ||
        currentSession.refreshToken !== sessionAtRequest?.refreshToken),
    );
    if (sessionChanged) return fetchWithAuth(path, options, false);

    const refresh = await refreshSession({
      token: sessionAtRequest?.token ?? null,
      refreshToken: sessionAtRequest?.refreshToken ?? null,
    });
    if (refresh.kind === "recovered") {
      return fetchWithAuth(path, options, false);
    }
    if (refresh.kind === "transient") throw refresh.error;
  }

  dispatchUnauthorized();
  return response;
}

async function responseError(response: Response): Promise<ApiError> {
  let message = `Request failed with status ${response.status}.`;
  let code: string | undefined;
  try {
    const body = (await response.json()) as {
      error?: { message?: string; code?: string };
      message?: string;
    };
    message = body.error?.message ?? body.message ?? message;
    code = body.error?.code;
  } catch {
    // Keep the status-based message for non-JSON errors.
  }
  return new ApiError(message, response.status, code);
}

function normalizePage<T>(value: Paginated<T> | T[]): Paginated<T> {
  return Array.isArray(value)
    ? { items: value, total: value.length, page: 1, pageSize: value.length }
    : value;
}

async function requestAllPages<T>(path: string): Promise<T[]> {
  const separator = path.includes("?") ? "&" : "?";
  const first = await request<Paginated<T>>(
    `${path}${separator}page=1&pageSize=100`,
  );
  const pageCount = Math.ceil(first.total / first.pageSize);
  if (pageCount <= 1) return first.items;
  const remaining = await Promise.all(
    Array.from({ length: pageCount - 1 }, (_, index) =>
      request<Paginated<T>>(
        `${path}${separator}page=${index + 2}&pageSize=100`,
      ),
    ),
  );
  return [...first.items, ...remaining.flatMap((page) => page.items)];
}

function normalizeAttendanceFilters(
  filters: Record<string, string | undefined>,
) {
  const { employeeId, ...rest } = filters;
  return { ...rest, userId: employeeId };
}

export type LocationInput = Omit<
  GeofenceLocation,
  "id" | "employeeCount" | "createdAt" | "updatedAt"
>;
export type PersonInput = Pick<
  UserSummary,
  | "name"
  | "email"
  | "phone"
  | "locationIds"
  | "monthlySalary"
  | "salaryCurrency"
>;
export interface EmployeeCredentialResult {
  employee: UserSummary;
  temporaryPassword: string;
}

export const api = {
  tokenKey: TOKEN_KEY,
  refreshTokenKey: REFRESH_TOKEN_KEY,
  unauthorizedEvent: UNAUTHORIZED_EVENT,
  isDemo: DEMO_MODE,
  auth: {
    login: async (email: string, password: string): Promise<AuthResponse> => {
      if (DEMO_MODE) return demoApi.login(email, password);
      return request<AuthResponse>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
    },
    me: () => (DEMO_MODE ? demoApi.me() : request<UserSummary>("/auth/me")),
    persistSession,
    cachedUser: getCachedUser,
    cacheUser,
    clearSession: clearStoredSession,
    hasSession: () => {
      const session = getStoredSession();
      return Boolean(session?.token || session?.refreshToken);
    },
    logout: async () => {
      const refreshToken = getStoredSession()?.refreshToken;
      try {
        if (!DEMO_MODE && refreshToken) {
          await fetch(`${API_BASE}/auth/logout`, {
            method: "POST",
            headers: {
              Accept: "application/json",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ refreshToken }),
          });
        }
      } catch {
        // Revocation is best effort; local credentials must still be removed.
      } finally {
        clearStoredSession();
      }
    },
  },
  dashboard: () =>
    DEMO_MODE
      ? demoApi.dashboard()
      : request<DashboardSummary>("/admin/dashboard"),
  locations: {
    list: async () => {
      if (DEMO_MODE) return demoApi.listLocations();
      const result = await request<
        GeofenceLocation[] | Paginated<GeofenceLocation>
      >("/admin/locations");
      return Array.isArray(result) ? result : result.items;
    },
    create: (input: LocationInput) =>
      DEMO_MODE
        ? demoApi.createLocation(input)
        : request<GeofenceLocation>("/admin/locations", {
            method: "POST",
            body: JSON.stringify(input),
          }),
    update: (id: string, input: Partial<LocationInput>) =>
      DEMO_MODE
        ? demoApi.updateLocation(id, input)
        : request<GeofenceLocation>(`/admin/locations/${id}`, {
            method: "PATCH",
            body: JSON.stringify(input),
          }),
    remove: (id: string) =>
      DEMO_MODE
        ? demoApi.deleteLocation(id)
        : request<void>(`/admin/locations/${id}`, { method: "DELETE" }),
    assign: (id: string, employeeIds: string[]) =>
      DEMO_MODE
        ? Promise.resolve({ locationId: id, employeeIds })
        : request<{ locationId: string; userIds: string[] }>(
            `/admin/locations/${id}/assignments`,
            { method: "PUT", body: JSON.stringify({ userIds: employeeIds }) },
          ),
  },
  people: {
    list: async () => {
      if (DEMO_MODE) return demoApi.listPeople();
      return requestAllPages<UserSummary>("/admin/employees");
    },
    create: async (input: PersonInput) => {
      if (DEMO_MODE)
        return {
          employee: await demoApi.createPerson(input),
          temporaryPassword: "Fieldmark-4821",
        };
      return request<EmployeeCredentialResult>("/admin/employees", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    update: (id: string, input: Partial<UserSummary>) =>
      DEMO_MODE
        ? demoApi.updatePerson(id, input)
        : request<UserSummary>(`/admin/employees/${id}`, {
            method: "PATCH",
            body: JSON.stringify(input),
          }),
    assign: (id: string, locationIds: string[]) =>
      DEMO_MODE
        ? demoApi.updatePerson(id, { locationIds })
        : request<UserSummary>(`/admin/employees/${id}/assignments`, {
            method: "PUT",
            body: JSON.stringify({ locationIds }),
          }),
    resetCredentials: async (id: string) => {
      if (DEMO_MODE) return demoApi.reset();
      return request<{ temporaryPassword: string }>(
        `/admin/employees/${id}/reset-credentials`,
        { method: "POST" },
      );
    },
    salary: (id: string) =>
      DEMO_MODE
        ? demoApi.salary(id)
        : request<SalarySummary>(`/admin/employees/${id}/salary`),
  },
  attendance: {
    list: async (filters: Record<string, string | undefined>) => {
      if (DEMO_MODE) return demoApi.listAttendance(filters);
      const result = await request<
        Paginated<AttendanceSession> | AttendanceSession[]
      >(`/admin/attendance${toQuery(normalizeAttendanceFilters(filters))}`);
      return normalizePage(result);
    },
  },
  corrections: {
    list: async (status?: string) => {
      if (DEMO_MODE) return demoApi.listCorrections(status);
      const items = await requestAllPages<CorrectionRequest>(
        `/admin/corrections${toQuery({ status: status === "all" ? undefined : status })}`,
      );
      return normalizePage(items);
    },
    review: (
      id: string,
      input: { status: "approved" | "rejected"; reviewNote: string },
    ) =>
      DEMO_MODE
        ? demoApi.reviewCorrection(id, input)
        : request<CorrectionRequest>(`/admin/corrections/${id}`, {
            method: "PATCH",
            body: JSON.stringify({
              decision: input.status,
              reviewNote: input.reviewNote || undefined,
            }),
          }),
  },
  leaves: {
    list: async (status?: string) => {
      if (DEMO_MODE) return demoApi.listLeaves(status);
      const items = await requestAllPages<LeaveRequest>(
        `/admin/leaves${toQuery({ status: status === "all" ? undefined : status })}`,
      );
      return normalizePage(items);
    },
    review: (
      id: string,
      input: { status: "approved" | "rejected"; reviewNote: string },
    ) =>
      DEMO_MODE
        ? demoApi.reviewLeave(id, input)
        : request<LeaveRequest>(`/admin/leaves/${id}`, {
            method: "PATCH",
            body: JSON.stringify({
              decision: input.status,
              reviewNote: input.reviewNote || undefined,
            }),
          }),
  },
  settings: {
    get: () =>
      DEMO_MODE
        ? demoApi.getPolicy()
        : request<AttendancePolicy>("/admin/settings"),
    update: (input: Partial<AttendancePolicy>) =>
      DEMO_MODE
        ? demoApi.updatePolicy(input)
        : request<AttendancePolicy>("/admin/settings", {
            method: "PATCH",
            body: JSON.stringify(input),
          }),
  },
  notificationSchedules: {
    list: () =>
      DEMO_MODE
        ? Promise.resolve<NotificationSchedule[]>([
            {
              id: "40000000-0000-4000-8000-000000000001",
              time: "09:00",
              message:
                "The office day is about to begin. Don't forget to open Fieldmark.",
              isActive: true,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ])
        : request<NotificationSchedule[]>("/admin/notification-schedules"),
    create: (input: { time: string; message: string; isActive: boolean }) =>
      DEMO_MODE
        ? Promise.resolve<NotificationSchedule>({
            id: crypto.randomUUID(),
            ...input,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })
        : request<NotificationSchedule>("/admin/notification-schedules", {
            method: "POST",
            body: JSON.stringify(input),
          }),
    update: (id: string, input: Partial<NotificationSchedule>) =>
      DEMO_MODE
        ? Promise.resolve<NotificationSchedule>({
            id,
            time: input.time ?? "09:00",
            message: input.message ?? "Fieldmark reminder",
            isActive: input.isActive ?? true,
            createdAt: input.createdAt ?? new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })
        : request<NotificationSchedule>(`/admin/notification-schedules/${id}`, {
            method: "PATCH",
            body: JSON.stringify(input),
          }),
    remove: (id: string) =>
      DEMO_MODE
        ? Promise.resolve()
        : request<void>(`/admin/notification-schedules/${id}`, {
            method: "DELETE",
          }),
  },
  audit: async (params: Record<string, string | undefined>) => {
    if (DEMO_MODE) return demoApi.audit();
    const result = await request<Paginated<AuditEntry> | AuditEntry[]>(
      `/admin/audit${toQuery(params)}`,
    );
    return normalizePage(result);
  },
  reports: {
    summary: (filters: Record<string, string | undefined> = {}) =>
      DEMO_MODE
        ? demoApi.reportSummary()
        : request<ReportSummary>(
            `/admin/reports/summary${toQuery(normalizeAttendanceFilters(filters))}`,
          ),
    export: async (
      format: "csv" | "pdf",
      filters: Record<string, string | undefined>,
    ) => {
      if (DEMO_MODE) {
        const content =
          format === "csv"
            ? "Employee,Date,Location,Duration,Efficiency\nAarav Mehta,Today,Indiranagar HQ,8h 15m,91%"
            : "Fieldmark attendance report (demo export)";
        return new Blob([content], {
          type: format === "csv" ? "text/csv" : "application/pdf",
        });
      }
      const response = await fetchWithAuth(
        `/admin/reports/export${toQuery({ format, ...normalizeAttendanceFilters(filters) })}`,
      );
      if (!response.ok) throw await responseError(response);
      return response.blob();
    },
  },
};

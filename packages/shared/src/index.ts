export type Role = "admin" | "employee";
export type AccountStatus = "active" | "inactive" | "invited";
export type SessionStatus =
  "open" | "closed" | "auto_closed" | "corrected" | "disputed";
export type SessionSource = "auto" | "manual" | "admin_override";
export type CloseReason =
  "exit" | "transfer" | "cutoff" | "correction" | "tracking_lost" | null;
export type CorrectionStatus = "pending" | "approved" | "rejected";
export type LeaveType = "planned" | "same_day";
export type LeaveStatus = "pending" | "approved" | "rejected";
export type LeaveDuration = "full_day" | "half_day";
export type GeofenceTransition = "enter" | "exit";
export type TrackabilityState =
  | "trackable"
  | "foreground_only"
  | "permission_denied"
  | "services_disabled"
  | "stale"
  | "unknown";

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  status: AccountStatus;
  locationIds: string[];
  createdAt: string;
  monthlySalary: number;
  salaryCurrency: string;
}

export interface GeofenceLocation {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  isActive: boolean;
  breakStart: string | null;
  breakEnd: string | null;
  employeeCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AttendancePolicy {
  companyName: string;
  timezone: string;
  shiftStart: string;
  shiftEnd: string;
  breakStart: string;
  breakEnd: string;
  dwellSeconds: number;
  autoCloseMode: "shift_end" | "midnight";
  defaultRadiusM: number;
  minRadiusM: number;
  overtimeCapPercent: number | null;
  workDays: number[];
  holidayDates: string[];
  trackabilityStaleMinutes: number;
}

export interface AttendanceSession {
  id: string;
  userId: string;
  employeeName: string;
  employeeEmail: string;
  locationId: string;
  locationName: string;
  inTime: string;
  outTime: string | null;
  status: SessionStatus;
  source: SessionSource;
  closeReason: CloseReason;
  efficientSeconds: number;
  excludedSeconds: number;
  scheduledShiftSeconds: number;
  efficiencyPercent: number;
  timezone: string;
  transferredToSessionId: string | null;
  needsReview: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LiveAttendance {
  sessionId: string;
  userId: string;
  employeeName: string;
  employeeEmail: string;
  locationId: string;
  locationName: string;
  since: string;
  elapsedSeconds: number;
  trackability: TrackabilityState;
  lastSyncAt: string | null;
}

export interface DeviceTrackability {
  userId: string;
  employeeName: string;
  state: TrackabilityState;
  platform: "ios" | "android" | "unknown";
  permission: string;
  servicesEnabled: boolean;
  lastHeartbeatAt: string | null;
  lastSyncAt: string | null;
}

export interface MobileRelease {
  version: string;
  buildNumber: number;
  downloadUrl: string | null;
  required: boolean;
  releaseNotes: string;
  updatedAt: string;
}

export interface NotificationSchedule {
  id: string;
  time: string;
  message: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CorrectionRequest {
  id: string;
  sessionId: string | null;
  userId: string;
  employeeName: string;
  locationId: string;
  locationName: string;
  reason: string;
  requestedInTime: string;
  requestedOutTime: string;
  originalInTime: string | null;
  originalOutTime: string | null;
  status: CorrectionStatus;
  reviewNote: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface LeaveRequest {
  id: string;
  userId: string;
  employeeName: string;
  employeeEmail: string;
  leaveDate: string;
  leaveType: LeaveType;
  duration: LeaveDuration;
  reason: string;
  sameDayAcknowledged: boolean;
  status: LeaveStatus;
  reviewNote: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SalarySummary {
  userId: string;
  month: string;
  currency: string;
  monthlySalary: number;
  calendarDays: number;
  workingDays: number;
  weeklyOffDays: number;
  publicHolidays: number;
  completedWorkingDays: number;
  payableDayEquivalent: number;
  approvedFullDayLeaves: number;
  approvedHalfDayLeaves: number;
  dailyRate: number;
  projectedPayable: number;
  projectedDeduction: number;
  pendingLeavePotentialDeduction: number;
}

export interface AuditEntry {
  id: string;
  actorId: string | null;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface DashboardSummary {
  onSiteNow: number;
  expectedToday: number;
  attendancePercent: number;
  averageEfficiencyPercent: number;
  pendingCorrections: number;
  notTrackable: number;
  autoClosedNeedsReview: number;
  live: LiveAttendance[];
  exceptions: Array<{
    id: string;
    kind: "correction" | "trackability" | "auto_closed";
    title: string;
    detail: string;
    createdAt: string;
  }>;
  dailyTrend: Array<{
    date: string;
    attendancePercent: number;
    efficiencyPercent: number;
  }>;
  locationPresence: Array<{
    locationId: string;
    locationName: string;
    count: number;
  }>;
}

export interface ReportSummary {
  totalSessions: number;
  totalEmployees: number;
  totalDurationSeconds: number;
  totalEfficientSeconds: number;
  averageEfficiencyPercent: number;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AuthResponse {
  token: string;
  refreshToken: string;
  user: UserSummary;
}

export interface MobileBootstrap {
  user: UserSummary;
  policy: AttendancePolicy;
  locations: GeofenceLocation[];
  currentSession: AttendanceSession | null;
  trackability: DeviceTrackability | null;
  notificationSchedules: NotificationSchedule[];
}

export interface GeofenceEventInput {
  idempotencyKey: string;
  locationId: string;
  transition: GeofenceTransition;
  deviceTimestamp: string;
  latitude: number;
  longitude: number;
  accuracyM: number;
  dwellSeconds: number;
}

export interface GeofenceEventResult {
  idempotencyKey: string;
  outcome: "opened" | "closed" | "transferred" | "duplicate" | "ignored";
  message: string;
  session: AttendanceSession | null;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export const MIN_GEOFENCE_RADIUS_M = 50;
export const IOS_MAX_GEOFENCES = 20;

export function secondsToDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  return `${hours}h ${minutes.toString().padStart(2, "0")}m`;
}

export function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

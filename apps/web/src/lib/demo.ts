import type {
  AttendancePolicy,
  AttendanceSession,
  AuditEntry,
  AuthResponse,
  CorrectionRequest,
  DashboardSummary,
  GeofenceLocation,
  LeaveRequest,
  Paginated,
  ReportSummary,
  SalarySummary,
  UserSummary,
} from "@fieldmark/shared";

const now = new Date();
const at = (dayOffset: number, hour: number, minute = 0) => {
  const date = new Date(now);
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
};

const locationsSeed: GeofenceLocation[] = [
  {
    id: "loc-hq",
    name: "Indiranagar HQ",
    address: "100 Feet Road, Indiranagar, Bengaluru",
    latitude: 12.9719,
    longitude: 77.6412,
    radiusM: 120,
    isActive: true,
    breakStart: "13:00",
    breakEnd: "14:00",
    employeeCount: 18,
    createdAt: at(-180, 10),
    updatedAt: at(-2, 11),
  },
  {
    id: "loc-east",
    name: "Whitefield Site",
    address: "EPIP Zone, Whitefield, Bengaluru",
    latitude: 12.9855,
    longitude: 77.7274,
    radiusM: 160,
    isActive: true,
    breakStart: "13:00",
    breakEnd: "13:45",
    employeeCount: 11,
    createdAt: at(-120, 10),
    updatedAt: at(-4, 14),
  },
  {
    id: "loc-north",
    name: "Hebbal Warehouse",
    address: "Bellary Road, Hebbal, Bengaluru",
    latitude: 13.0358,
    longitude: 77.597,
    radiusM: 100,
    isActive: true,
    breakStart: "12:30",
    breakEnd: "13:15",
    employeeCount: 8,
    createdAt: at(-80, 10),
    updatedAt: at(-7, 9),
  },
  {
    id: "loc-south",
    name: "Electronic City Unit",
    address: "Phase 1, Electronic City, Bengaluru",
    latitude: 12.8399,
    longitude: 77.677,
    radiusM: 140,
    isActive: false,
    breakStart: "13:00",
    breakEnd: "14:00",
    employeeCount: 0,
    createdAt: at(-64, 10),
    updatedAt: at(-1, 16),
  },
];

const peopleSeed: UserSummary[] = [
  [
    "usr-1",
    "Aarav Mehta",
    "aarav.mehta@fieldmark.demo",
    "+91 98765 40112",
    ["loc-hq", "loc-east"],
  ],
  [
    "usr-2",
    "Nisha Rao",
    "nisha.rao@fieldmark.demo",
    "+91 98765 40113",
    ["loc-hq"],
  ],
  [
    "usr-3",
    "Kabir Shah",
    "kabir.shah@fieldmark.demo",
    "+91 98765 40114",
    ["loc-east"],
  ],
  [
    "usr-4",
    "Meera Iyer",
    "meera.iyer@fieldmark.demo",
    "+91 98765 40115",
    ["loc-north"],
  ],
  [
    "usr-5",
    "Rohan Das",
    "rohan.das@fieldmark.demo",
    "+91 98765 40116",
    ["loc-hq", "loc-north"],
  ],
  [
    "usr-6",
    "Sana Khan",
    "sana.khan@fieldmark.demo",
    "+91 98765 40117",
    ["loc-east"],
  ],
  [
    "usr-7",
    "Dev Patel",
    "dev.patel@fieldmark.demo",
    "+91 98765 40118",
    ["loc-hq"],
  ],
  [
    "usr-8",
    "Ishita Sen",
    "ishita.sen@fieldmark.demo",
    "+91 98765 40119",
    ["loc-north"],
  ],
].map(([id, name, email, phone, locationIds]) => ({
  id: id as string,
  name: name as string,
  email: email as string,
  phone: phone as string,
  role: "employee" as const,
  status: id === "usr-8" ? "invited" : "active",
  locationIds: locationIds as string[],
  createdAt: at(-90, 10),
  monthlySalary: 45000,
  salaryCurrency: "INR",
}));

const admin: UserSummary = {
  id: "admin-1",
  name: "Priya Menon",
  email: "admin@fieldmark.demo",
  phone: null,
  role: "admin",
  status: "active",
  locationIds: [],
  createdAt: at(-200, 9),
  monthlySalary: 0,
  salaryCurrency: "INR",
};

function makeSession(
  id: string,
  userIndex: number,
  locationIndex: number,
  day: number,
  startHour: number,
  endHour: number | null,
  status: AttendanceSession["status"] = "closed",
): AttendanceSession {
  const user = peopleSeed[userIndex]!;
  const location = locationsSeed[locationIndex]!;
  const duration =
    endHour === null
      ? Math.max(
          0,
          (now.getTime() - new Date(at(day, startHour, 10)).getTime()) / 1000,
        )
      : (endHour - startHour) * 3600;
  const efficient = Math.max(0, duration - (duration > 5 * 3600 ? 2700 : 0));
  return {
    id,
    userId: user.id,
    employeeName: user.name,
    employeeEmail: user.email,
    locationId: location.id,
    locationName: location.name,
    inTime: at(day, startHour, 10),
    outTime: endHour === null ? null : at(day, endHour, 5),
    status,
    source: status === "corrected" ? "admin_override" : "auto",
    closeReason:
      endHour === null ? null : status === "auto_closed" ? "cutoff" : "exit",
    efficientSeconds: Math.round(efficient),
    excludedSeconds: duration > 5 * 3600 ? 2700 : 0,
    scheduledShiftSeconds: 8 * 3600,
    efficiencyPercent: Math.min(
      100,
      Math.round((efficient / (8 * 3600)) * 100),
    ),
    timezone: "Asia/Kolkata",
    transferredToSessionId: null,
    needsReview: status === "auto_closed" || status === "disputed",
    createdAt: at(day, startHour, 10),
    updatedAt:
      endHour === null
        ? at(0, now.getHours(), now.getMinutes())
        : at(day, endHour, 5),
  };
}

const sessionsSeed: AttendanceSession[] = [
  makeSession("sess-open-1", 0, 0, 0, 9, null, "open"),
  makeSession("sess-open-2", 1, 0, 0, 9, null, "open"),
  makeSession("sess-open-3", 2, 1, 0, 8, null, "open"),
  makeSession("sess-open-4", 3, 2, 0, 9, null, "open"),
  makeSession("sess-5", 4, 0, -1, 9, 18),
  makeSession("sess-6", 5, 1, -1, 8, 17, "corrected"),
  makeSession("sess-7", 6, 0, -2, 9, 23, "auto_closed"),
  makeSession("sess-8", 0, 1, -2, 10, 18),
  makeSession("sess-9", 1, 0, -3, 9, 17),
  makeSession("sess-10", 3, 2, -3, 8, 17, "disputed"),
  makeSession("sess-11", 2, 1, -4, 9, 18),
  makeSession("sess-12", 4, 2, -5, 8, 16),
];

const correctionsSeed: CorrectionRequest[] = [
  {
    id: "corr-1",
    sessionId: "sess-7",
    userId: "usr-7",
    employeeName: "Dev Patel",
    locationId: "loc-hq",
    locationName: "Indiranagar HQ",
    reason: "Phone battery died before I left the office.",
    requestedInTime: at(-2, 9, 5),
    requestedOutTime: at(-2, 18, 10),
    originalInTime: at(-2, 9, 10),
    originalOutTime: at(-2, 23, 0),
    status: "pending",
    reviewNote: null,
    reviewedByName: null,
    reviewedAt: null,
    createdAt: at(-1, 9),
  },
  {
    id: "corr-2",
    sessionId: null,
    userId: "usr-6",
    employeeName: "Sana Khan",
    locationId: "loc-east",
    locationName: "Whitefield Site",
    reason: "Location permission was disabled after an OS update.",
    requestedInTime: at(-1, 8, 45),
    requestedOutTime: at(-1, 17, 20),
    originalInTime: null,
    originalOutTime: null,
    status: "pending",
    reviewNote: null,
    reviewedByName: null,
    reviewedAt: null,
    createdAt: at(-1, 18),
  },
  {
    id: "corr-3",
    sessionId: "sess-6",
    userId: "usr-6",
    employeeName: "Sana Khan",
    locationId: "loc-east",
    locationName: "Whitefield Site",
    reason: "Approved client-site departure time.",
    requestedInTime: at(-4, 8, 55),
    requestedOutTime: at(-4, 17, 35),
    originalInTime: at(-4, 9, 8),
    originalOutTime: at(-4, 16, 50),
    status: "approved",
    reviewNote: "Confirmed with site lead.",
    reviewedByName: "Priya Menon",
    reviewedAt: at(-3, 11),
    createdAt: at(-4, 18),
  },
];

const policySeed: AttendancePolicy = {
  companyName: "Fieldmark Industries",
  timezone: "Asia/Kolkata",
  shiftStart: "09:00",
  shiftEnd: "18:00",
  breakStart: "13:00",
  breakEnd: "14:00",
  dwellSeconds: 75,
  autoCloseMode: "shift_end",
  defaultRadiusM: 120,
  minRadiusM: 50,
  overtimeCapPercent: 110,
  workDays: [1, 2, 3, 4, 5],
  holidayDates: [],
  trackabilityStaleMinutes: 30,
};

let locations = structuredClone(locationsSeed);
let people = structuredClone(peopleSeed);
let corrections = structuredClone(correctionsSeed);
let leaves: LeaveRequest[] = [
  {
    id: "leave-1",
    userId: "usr-3",
    employeeName: "Kabir Shah",
    employeeEmail: "kabir.shah@fieldmark.demo",
    leaveDate: at(0, 12).slice(0, 10),
    leaveType: "same_day",
    duration: "half_day",
    reason: "Urgent family appointment requiring immediate attention.",
    sameDayAcknowledged: true,
    status: "pending",
    reviewNote: null,
    reviewedByName: null,
    reviewedAt: null,
    createdAt: at(0, 8, 30),
    updatedAt: at(0, 8, 30),
  },
  {
    id: "leave-2",
    userId: "usr-5",
    employeeName: "Rohan Das",
    employeeEmail: "rohan.das@fieldmark.demo",
    leaveDate: at(3, 12).slice(0, 10),
    leaveType: "planned",
    duration: "full_day",
    reason: "Scheduled personal appointment outside the city.",
    sameDayAcknowledged: false,
    status: "pending",
    reviewNote: null,
    reviewedByName: null,
    reviewedAt: null,
    createdAt: at(-1, 15),
    updatedAt: at(-1, 15),
  },
];
let policy = structuredClone(policySeed);

const wait = async <T>(value: T): Promise<T> => {
  await new Promise((resolve) => setTimeout(resolve, 220));
  return structuredClone(value);
};

function liveRows() {
  return sessionsSeed
    .filter((session) => session.status === "open")
    .map((session, index) => ({
      sessionId: session.id,
      userId: session.userId,
      employeeName: session.employeeName,
      employeeEmail: session.employeeEmail,
      locationId: session.locationId,
      locationName: session.locationName,
      since: session.inTime,
      elapsedSeconds: Math.max(
        0,
        Math.round((now.getTime() - new Date(session.inTime).getTime()) / 1000),
      ),
      trackability: index === 2 ? ("stale" as const) : ("trackable" as const),
      lastSyncAt:
        index === 2
          ? at(0, 9, 20)
          : at(0, now.getHours(), Math.max(0, now.getMinutes() - 2)),
    }));
}

export const demoApi = {
  async login(email: string, password: string): Promise<AuthResponse> {
    if (!email || !password) throw new Error("Enter your email and password.");
    return wait({
      token: "fieldmark-demo-token",
      refreshToken: "fieldmark-demo-refresh-token",
      user: admin,
    });
  },
  me: () => wait(admin),
  dashboard: (): Promise<DashboardSummary> => {
    const trend = Array.from({ length: 7 }, (_, index) => ({
      date: at(index - 6, 12).slice(0, 10),
      attendancePercent: [88, 91, 87, 94, 92, 90, 93][index]!,
      efficiencyPercent: [79, 84, 81, 88, 86, 83, 87][index]!,
    }));
    return wait({
      onSiteNow: 24,
      expectedToday: 31,
      attendancePercent: 93,
      averageEfficiencyPercent: 87,
      pendingCorrections: corrections.filter(
        (item) => item.status === "pending",
      ).length,
      notTrackable: 2,
      autoClosedNeedsReview: 1,
      live: liveRows(),
      exceptions: [
        {
          id: "exc-1",
          kind: "trackability",
          title: "Kabir Shah is not reporting",
          detail: "Last device sync was 2h 18m ago",
          createdAt: at(0, 10, 25),
        },
        {
          id: "exc-2",
          kind: "auto_closed",
          title: "Dev Patel was auto-closed",
          detail: "Session exceeded the configured shift end",
          createdAt: at(-1, 18),
        },
        {
          id: "exc-3",
          kind: "correction",
          title: "New correction from Sana Khan",
          detail: "Missing full-day attendance at Whitefield Site",
          createdAt: at(-1, 17, 50),
        },
      ],
      dailyTrend: trend,
      locationPresence: [
        { locationId: "loc-hq", locationName: "Indiranagar HQ", count: 12 },
        { locationId: "loc-east", locationName: "Whitefield Site", count: 8 },
        { locationId: "loc-north", locationName: "Hebbal Warehouse", count: 4 },
      ],
    });
  },
  listLocations: () => wait(locations),
  createLocation: (
    input: Omit<
      GeofenceLocation,
      "id" | "employeeCount" | "createdAt" | "updatedAt"
    >,
  ) => {
    const created: GeofenceLocation = {
      ...input,
      id: `loc-${Date.now()}`,
      employeeCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    locations = [...locations, created];
    return wait(created);
  },
  updateLocation: (id: string, input: Partial<GeofenceLocation>) => {
    const current = locations.find((item) => item.id === id);
    if (!current) throw new Error("Location not found.");
    const updated = {
      ...current,
      ...input,
      id,
      updatedAt: new Date().toISOString(),
    };
    locations = locations.map((item) => (item.id === id ? updated : item));
    return wait(updated);
  },
  deleteLocation: async (id: string) => {
    locations = locations.filter((item) => item.id !== id);
    return wait(undefined);
  },
  listPeople: () => wait(people),
  createPerson: (
    input: Pick<
      UserSummary,
      | "name"
      | "email"
      | "phone"
      | "locationIds"
      | "monthlySalary"
      | "salaryCurrency"
    >,
  ) => {
    const created: UserSummary = {
      ...input,
      id: `usr-${Date.now()}`,
      role: "employee",
      status: "active",
      createdAt: new Date().toISOString(),
    };
    people = [...people, created];
    return wait(created);
  },
  updatePerson: (id: string, input: Partial<UserSummary>) => {
    const current = people.find((item) => item.id === id);
    if (!current) throw new Error("Employee not found.");
    const updated = { ...current, ...input, id };
    people = people.map((item) => (item.id === id ? updated : item));
    return wait(updated);
  },
  listAttendance: (
    filters: Record<string, string | undefined>,
  ): Promise<Paginated<AttendanceSession>> => {
    let rows = [...sessionsSeed];
    if (filters.employeeId)
      rows = rows.filter((item) => item.userId === filters.employeeId);
    if (filters.locationId)
      rows = rows.filter((item) => item.locationId === filters.locationId);
    if (filters.status)
      rows = rows.filter((item) => item.status === filters.status);
    if (filters.from)
      rows = rows.filter((item) => item.inTime.slice(0, 10) >= filters.from!);
    if (filters.to)
      rows = rows.filter((item) => item.inTime.slice(0, 10) <= filters.to!);
    return wait({ items: rows, total: rows.length, page: 1, pageSize: 50 });
  },
  listCorrections: (status?: string): Promise<Paginated<CorrectionRequest>> => {
    const rows =
      status && status !== "all"
        ? corrections.filter((item) => item.status === status)
        : corrections;
    return wait({ items: rows, total: rows.length, page: 1, pageSize: 50 });
  },
  reviewCorrection: (
    id: string,
    input: { status: "approved" | "rejected"; reviewNote: string },
  ) => {
    const current = corrections.find((item) => item.id === id);
    if (!current) throw new Error("Correction request not found.");
    const updated: CorrectionRequest = {
      ...current,
      ...input,
      reviewedAt: new Date().toISOString(),
      reviewedByName: admin.name,
    };
    corrections = corrections.map((item) => (item.id === id ? updated : item));
    return wait(updated);
  },
  listLeaves: (status?: string): Promise<Paginated<LeaveRequest>> => {
    const rows =
      status && status !== "all"
        ? leaves.filter((item) => item.status === status)
        : leaves;
    return wait({ items: rows, total: rows.length, page: 1, pageSize: 50 });
  },
  reviewLeave: (
    id: string,
    input: { status: "approved" | "rejected"; reviewNote: string },
  ) => {
    const current = leaves.find((item) => item.id === id);
    if (!current) throw new Error("Leave request not found.");
    const updated: LeaveRequest = {
      ...current,
      status: input.status,
      reviewNote: input.reviewNote || null,
      reviewedAt: new Date().toISOString(),
      reviewedByName: admin.name,
      updatedAt: new Date().toISOString(),
    };
    leaves = leaves.map((item) => (item.id === id ? updated : item));
    return wait(updated);
  },
  salary: (id: string): Promise<SalarySummary> => {
    const person = people.find((item) => item.id === id);
    if (!person) throw new Error("Employee not found.");
    const dailyRate = person.monthlySalary / 22;
    return wait({
      userId: id,
      month: at(0, 12).slice(0, 7),
      currency: person.salaryCurrency,
      monthlySalary: person.monthlySalary,
      calendarDays: 31,
      workingDays: 22,
      weeklyOffDays: 8,
      publicHolidays: 1,
      completedWorkingDays: 12,
      payableDayEquivalent: 20.5,
      approvedFullDayLeaves: 1,
      approvedHalfDayLeaves: 1,
      dailyRate,
      projectedPayable: dailyRate * 20.5,
      projectedDeduction: dailyRate * 1.5,
      pendingLeavePotentialDeduction: dailyRate * 0.5,
    });
  },
  getPolicy: () => wait(policy),
  updatePolicy: (input: Partial<AttendancePolicy>) => {
    policy = { ...policy, ...input };
    return wait(policy);
  },
  audit: (): Promise<Paginated<AuditEntry>> =>
    wait({
      items: [
        {
          id: "audit-1",
          actorId: "admin-1",
          actorName: "Priya Menon",
          action: "correction.approved",
          targetType: "CorrectionRequest",
          targetId: "corr-3",
          metadata: { note: "Confirmed with site lead" },
          createdAt: at(-3, 11),
        },
        {
          id: "audit-2",
          actorId: "admin-1",
          actorName: "Priya Menon",
          action: "location.updated",
          targetType: "Location",
          targetId: "loc-east",
          metadata: { radiusM: { from: 140, to: 160 } },
          createdAt: at(-4, 14),
        },
        {
          id: "audit-3",
          actorId: "admin-1",
          actorName: "Priya Menon",
          action: "employee.invited",
          targetType: "User",
          targetId: "usr-8",
          metadata: { email: "ishita.sen@fieldmark.demo" },
          createdAt: at(-8, 10),
        },
        {
          id: "audit-4",
          actorId: null,
          actorName: "System",
          action: "session.auto_closed",
          targetType: "AttendanceSession",
          targetId: "sess-7",
          metadata: { reason: "shift_end" },
          createdAt: at(-2, 18),
        },
        {
          id: "audit-5",
          actorId: "admin-1",
          actorName: "Priya Menon",
          action: "employee.assignment.updated",
          targetType: "User",
          targetId: "usr-1",
          metadata: { added: "Whitefield Site" },
          createdAt: at(-12, 12),
        },
      ],
      total: 5,
      page: 1,
      pageSize: 50,
    }),
  reportSummary: (): Promise<ReportSummary> =>
    wait({
      totalSessions: 186,
      totalEmployees: 31,
      totalDurationSeconds: 1_488 * 3600,
      totalEfficientSeconds: 1_294 * 3600,
      averageEfficiencyPercent: 87,
    }),
  reset: () => wait({ temporaryPassword: "Fieldmark-4821" }),
};

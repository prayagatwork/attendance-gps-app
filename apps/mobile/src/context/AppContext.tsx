import NetInfo from "@react-native-community/netinfo";
import type {
  AttendanceSession,
  CorrectionRequest,
  LeaveRequest,
  SalarySummary,
  MobileBootstrap,
} from "@fieldmark/shared";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState, type AppStateStatus } from "react-native";

import {
  createCorrection,
  createLeave,
  getAttendance,
  getMobileBootstrap,
  getMyCorrections,
  getMyLeaves,
  getMySalary,
  isSessionEndedError,
  login,
  logout,
  subscribeToSessionEnded,
} from "../lib/api";
import { endOfLocalDay, startOfLocalDay } from "../lib/format";
import {
  acceptLocationConsent,
  cacheBootstrap,
  getAuthSession,
  getCachedBootstrap,
  hasLocationConsent,
  setAuthSession,
} from "../lib/storage";
import { getQueuedEventCount, syncQueuedEvents } from "../services/eventQueue";
import { resolveDueBoundaryCandidates } from "../services/geofenceRuntime";
import {
  configureGeofencing,
  inspectTrackability,
  type LocalTrackability,
  requestLocationPermissions,
  sendTrackabilityHeartbeat,
  stopGeofencing,
} from "../services/monitoring";
import { heartbeatIntervalMs } from "../services/nativeMonitoring";
import {
  requestNotificationPermission,
  syncScheduledReminders,
} from "../services/notifications";

type AuthPhase = "booting" | "signed_out" | "signed_in";

interface CorrectionInput {
  sessionId: string | null;
  locationId: string;
  reason: string;
  requestedInTime: string;
  requestedOutTime: string;
}

interface AppContextValue {
  phase: AuthPhase;
  bootstrap: MobileBootstrap | null;
  sessions: AttendanceSession[];
  corrections: CorrectionRequest[];
  leaves: LeaveRequest[];
  salary: SalarySummary | null;
  consentRequired: boolean;
  localTrackability: LocalTrackability | null;
  loadingData: boolean;
  refreshing: boolean;
  dataError: string | null;
  isOnline: boolean;
  queuedEventCount: number;
  historyDays: number;
  login: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  completeConsent: () => Promise<void>;
  refresh: () => Promise<void>;
  loadHistory: (days: number) => Promise<void>;
  requestPermissions: () => Promise<void>;
  submitCorrection: (input: CorrectionInput) => Promise<CorrectionRequest>;
  submitLeave: (input: {
    leaveType: "planned" | "same_day";
    leaveDate: string;
    duration: "full_day" | "half_day";
    reason: string;
    sameDayAcknowledged: boolean;
  }) => Promise<LeaveRequest>;
}

const AppContext = createContext<AppContextValue | null>(null);

function readableError(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Try again.";
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<AuthPhase>("booting");
  const [bootstrap, setBootstrap] = useState<MobileBootstrap | null>(null);
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [corrections, setCorrections] = useState<CorrectionRequest[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [salary, setSalary] = useState<SalarySummary | null>(null);
  const [consentRequired, setConsentRequired] = useState(false);
  const [localTrackability, setLocalTrackability] =
    useState<LocalTrackability | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [queuedEventCount, setQueuedEventCount] = useState(0);
  const [historyDays, setHistoryDays] = useState(30);
  const bootstrapRef = useRef<MobileBootstrap | null>(null);
  const lastSyncAtRef = useRef<string | null>(null);
  const isOnlineRef = useRef(true);
  const refreshRef = useRef<() => Promise<void>>(async () => undefined);
  const recoverSessionRef = useRef<() => Promise<void>>(async () => undefined);
  const recoveryInFlightRef = useRef(false);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  useEffect(() => {
    bootstrapRef.current = bootstrap;
  }, [bootstrap]);

  const resetSignedOutState = useCallback((message: string | null) => {
    setBootstrap(null);
    setSessions([]);
    setCorrections([]);
    setLeaves([]);
    setSalary(null);
    setLocalTrackability(null);
    setConsentRequired(false);
    setQueuedEventCount(0);
    setLoadingData(false);
    setRefreshing(false);
    setDataError(message);
    setPhase("signed_out");
  }, []);

  const endLocalSession = useCallback(
    async (message: string) => {
      await stopGeofencing({ discardQueuedEvents: true }).catch(
        () => undefined,
      );
      resetSignedOutState(message);
    },
    [resetSignedOutState],
  );

  useEffect(
    () =>
      subscribeToSessionEnded((error) => {
        void endLocalSession(error.message);
      }),
    [endLocalSession],
  );

  const loadAttendance = useCallback(async (days: number) => {
    const from = startOfLocalDay(new Date());
    from.setDate(from.getDate() - Math.max(1, days - 1));
    const query = {
      from: from.toISOString(),
      to: endOfLocalDay().toISOString(),
      pageSize: 100,
    };
    const firstPage = await getAttendance({ ...query, page: 1 });
    const items = [...firstPage.items];
    let page = 2;
    while (items.length < firstPage.total) {
      const response = await getAttendance({ ...query, page });
      if (response.items.length === 0) break;
      items.push(...response.items);
      page += 1;
    }
    setSessions(items);
  }, []);

  const loadCorrections = useCallback(async () => {
    setCorrections(await getMyCorrections());
  }, []);

  const loadLeaves = useCallback(async () => {
    setLeaves(await getMyLeaves());
  }, []);

  const loadSalary = useCallback(async () => {
    setSalary(await getMySalary());
  }, []);

  const updateMonitoring = useCallback(
    async (current: MobileBootstrap) => {
      const activeCount = current.locations.filter(
        (location) => location.isActive,
      ).length;
      let local: LocalTrackability;
      try {
        local = await configureGeofencing({
          userId: current.user.id,
          dwellSeconds: current.policy.dwellSeconds,
          trackabilityStaleMinutes: current.policy.trackabilityStaleMinutes,
          locations: current.locations,
        });
      } catch {
        local = await inspectTrackability(activeCount);
        local = {
          ...local,
          state: local.state === "trackable" ? "unknown" : local.state,
          monitoringActive: false,
          message:
            "Workplace monitoring could not start. Reopen Fieldmark or review permissions.",
        };
      }
      setLocalTrackability(local);

      await resolveDueBoundaryCandidates(current.user.id);
      if (isOnlineRef.current) {
        try {
          await syncQueuedEvents(current.user.id);
          lastSyncAtRef.current = new Date().toISOString();
        } catch {
          // Pending events remain in durable storage.
        }
      }
      setQueuedEventCount(await getQueuedEventCount(current.user.id));
      try {
        const remote = await sendTrackabilityHeartbeat(
          {
            local,
            lastSyncAt: lastSyncAtRef.current,
          },
          current.user.id,
        );
        setBootstrap((value) =>
          value
            ? {
                ...value,
                trackability: remote.trackability,
                currentSession: remote.sessionAutoClosed
                  ? null
                  : value.currentSession,
              }
            : value,
        );
        if (remote.sessionAutoClosed) await loadAttendance(historyDays);
      } catch {
        // The next app activation sends a fresh heartbeat.
      }
    },
    [historyDays, loadAttendance],
  );

  const hydrateAuthenticatedApp = useCallback(
    async (current: MobileBootstrap, fromCache = false) => {
      setBootstrap(current);
      lastSyncAtRef.current = current.trackability?.lastSyncAt ?? null;
      const consented = await hasLocationConsent(current.user.id);
      setConsentRequired(!consented);
      setPhase("signed_in");
      if (!fromCache) await cacheBootstrap(current);

      if (consented) {
        void updateMonitoring(current);
      }
      void syncScheduledReminders(current.notificationSchedules ?? []);
      setLoadingData(true);
      try {
        await Promise.all([
          loadAttendance(historyDays),
          loadCorrections(),
          loadLeaves(),
          loadSalary(),
        ]);
        if (fromCache)
          setDataError(
            "Showing saved account details. Attendance needs a connection.",
          );
      } catch (error) {
        setDataError(readableError(error));
      } finally {
        setLoadingData(false);
      }
    },
    [
      historyDays,
      loadAttendance,
      loadCorrections,
      loadLeaves,
      loadSalary,
      updateMonitoring,
    ],
  );

  const recoverStoredSession = useCallback(async () => {
    if (recoveryInFlightRef.current) return;
    recoveryInFlightRef.current = true;
    try {
      const session = await getAuthSession();
      if (!session) {
        await stopGeofencing({ discardQueuedEvents: true }).catch(
          () => undefined,
        );
        setPhase("signed_out");
        return;
      }
      try {
        const current = await getMobileBootstrap();
        setDataError(null);
        await hydrateAuthenticatedApp(current);
      } catch (error) {
        if (isSessionEndedError(error)) {
          await endLocalSession(error.message);
          return;
        }
        const cached = session.userId
          ? await getCachedBootstrap(session.userId)
          : null;
        if (cached) {
          setDataError(
            "Fieldmark is offline. Some information may be out of date.",
          );
          await hydrateAuthenticatedApp(cached, true);
        } else {
          setDataError(readableError(error));
          setPhase("booting");
        }
      }
    } finally {
      recoveryInFlightRef.current = false;
    }
  }, [endLocalSession, hydrateAuthenticatedApp]);
  recoverSessionRef.current = recoverStoredSession;

  useEffect(() => {
    void recoverSessionRef.current();
  }, []);

  const handleLogin = useCallback(
    async (email: string, password: string) => {
      const auth = await login(email.trim().toLowerCase(), password);
      if (auth.user.role !== "employee") {
        throw new Error("Use the admin dashboard for this account.");
      }
      await setAuthSession({
        accessToken: auth.token,
        refreshToken: auth.refreshToken,
        userId: auth.user.id,
      });
      setPhase("booting");
      await recoverStoredSession();
    },
    [recoverStoredSession],
  );

  const signOut = useCallback(async () => {
    const current = bootstrapRef.current;
    if (current && isOnlineRef.current) {
      try {
        await syncQueuedEvents(current.user.id);
      } catch {
        // User-scoped events remain isolated on this device.
      }
    }
    await stopGeofencing().catch(() => undefined);
    await syncScheduledReminders([]).catch(() => undefined);
    await logout();
    resetSignedOutState(null);
  }, [resetSignedOutState]);

  const completeConsent = useCallback(async () => {
    const current = bootstrapRef.current;
    if (!current) return;
    await acceptLocationConsent(current.user.id);
    await requestLocationPermissions();
    await requestNotificationPermission().catch(() => false);
    await syncScheduledReminders(current.notificationSchedules ?? []).catch(
      () => undefined,
    );
    setConsentRequired(false);
    await updateMonitoring(current);
  }, [updateMonitoring]);

  const requestPermissionsAgain = useCallback(async () => {
    const current = bootstrapRef.current;
    if (!current) return;
    await requestLocationPermissions();
    await requestNotificationPermission().catch(() => false);
    await syncScheduledReminders(current.notificationSchedules ?? []).catch(
      () => undefined,
    );
    await updateMonitoring(current);
  }, [updateMonitoring]);

  const refresh = useCallback(async () => {
    const currentValue = bootstrapRef.current;
    if (!currentValue) return;
    setRefreshing(true);
    try {
      const current = await getMobileBootstrap();
      await cacheBootstrap(current);
      setBootstrap(current);
      await Promise.all([
        loadAttendance(historyDays),
        loadCorrections(),
        loadLeaves(),
        loadSalary(),
        updateMonitoring(current),
        syncScheduledReminders(current.notificationSchedules ?? []),
      ]);
      setDataError(null);
    } catch (error) {
      if (isSessionEndedError(error)) {
        await endLocalSession(error.message);
      } else {
        setDataError(readableError(error));
      }
    } finally {
      setRefreshing(false);
    }
  }, [
    endLocalSession,
    historyDays,
    loadAttendance,
    loadCorrections,
    loadLeaves,
    loadSalary,
    updateMonitoring,
  ]);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  const loadHistory = useCallback(
    async (days: number) => {
      setHistoryDays(days);
      setLoadingData(true);
      try {
        await loadAttendance(days);
        setDataError(null);
      } catch (error) {
        setDataError(readableError(error));
      } finally {
        setLoadingData(false);
      }
    },
    [loadAttendance],
  );

  const submitCorrection = useCallback(
    async (input: CorrectionInput) => {
      const correction = await createCorrection(input);
      setCorrections((current) => [
        correction,
        ...current.filter((item) => item.id !== correction.id),
      ]);
      try {
        await loadAttendance(historyDays);
      } catch (error) {
        setDataError(readableError(error));
      }
      return correction;
    },
    [historyDays, loadAttendance],
  );

  const submitLeave = useCallback(
    async (input: {
      leaveType: "planned" | "same_day";
      leaveDate: string;
      duration: "full_day" | "half_day";
      reason: string;
      sameDayAcknowledged: boolean;
    }) => {
      const leave = await createLeave(input);
      setLeaves((current) => [
        leave,
        ...current.filter((item) => item.id !== leave.id),
      ]);
      await loadSalary();
      return leave;
    },
    [loadSalary],
  );

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((network) => {
      const connected =
        network.isConnected === true && network.isInternetReachable !== false;
      isOnlineRef.current = connected;
      setIsOnline(connected);
      const current = bootstrapRef.current;
      if (connected && current && !consentRequired) {
        void refreshRef.current();
      } else if (connected && phase === "booting") {
        void recoverSessionRef.current();
      }
    });
    return unsubscribe;
  }, [consentRequired, phase]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      const becameActive =
        appStateRef.current !== "active" && next === "active";
      appStateRef.current = next;
      const current = bootstrapRef.current;
      if (becameActive && current && !consentRequired) {
        void refresh();
      } else if (becameActive && phase === "booting") {
        void recoverSessionRef.current();
      }
    });
    return () => subscription.remove();
  }, [consentRequired, phase, refresh]);

  useEffect(() => {
    if (phase !== "booting") return;
    const interval = setInterval(() => {
      if (isOnlineRef.current) void recoverSessionRef.current();
    }, 15_000);
    return () => clearInterval(interval);
  }, [phase]);

  useEffect(() => {
    if (phase !== "signed_in" || consentRequired || !bootstrap) return;
    const intervalMs = heartbeatIntervalMs(
      bootstrap.policy.trackabilityStaleMinutes,
    );
    const interval = setInterval(() => {
      const current = bootstrapRef.current;
      if (current) void updateMonitoring(current);
    }, intervalMs);
    return () => clearInterval(interval);
  }, [bootstrap, consentRequired, phase, updateMonitoring]);

  const value = useMemo<AppContextValue>(
    () => ({
      phase,
      bootstrap,
      sessions,
      corrections,
      leaves,
      salary,
      consentRequired,
      localTrackability,
      loadingData,
      refreshing,
      dataError,
      isOnline,
      queuedEventCount,
      historyDays,
      login: handleLogin,
      signOut,
      completeConsent,
      refresh,
      loadHistory,
      requestPermissions: requestPermissionsAgain,
      submitCorrection,
      submitLeave,
    }),
    [
      bootstrap,
      completeConsent,
      consentRequired,
      corrections,
      leaves,
      salary,
      dataError,
      handleLogin,
      historyDays,
      isOnline,
      loadHistory,
      loadingData,
      localTrackability,
      phase,
      queuedEventCount,
      refresh,
      refreshing,
      requestPermissionsAgain,
      sessions,
      signOut,
      submitCorrection,
      submitLeave,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) throw new Error("useApp must be used inside AppProvider");
  return context;
}

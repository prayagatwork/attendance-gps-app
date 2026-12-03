import type { AttendanceSession } from "@fieldmark/shared";
import { secondsToDuration } from "@fieldmark/shared";
import { useEffect, useMemo, useState } from "react";
import {
  RefreshControl,
  ScrollView,
  Linking,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  Cloud,
  FilePenLine,
  MapPin,
  RefreshCw,
  WifiOff,
} from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { CorrectionModal } from "../components/CorrectionModal";
import { SessionRow } from "../components/SessionRow";
import {
  BrandMark,
  Button,
  EmptyState,
  IconButton,
  InlineNotice,
  SectionHeading,
  StatusPill,
} from "../components/ui";
import { useApp } from "../context/AppContext";
import {
  formatDate,
  formatRelative,
  formatTime,
  isToday,
  sessionDurationSeconds,
} from "../lib/format";
import { colors, fonts, spacing } from "../theme";

export function TodayScreen() {
  const {
    bootstrap,
    sessions,
    localTrackability,
    refreshing,
    refresh,
    dataError,
    isOnline,
    queuedEventCount,
  } = useApp();
  const [correctionSession, setCorrectionSession] =
    useState<AttendanceSession | null>(null);
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, []);

  const todaySessions = useMemo(
    () =>
      sessions.filter((session) => isToday(session.inTime, session.timezone)),
    [sessions],
  );
  const activeSession =
    todaySessions.find((session) => session.status === "open") ??
    bootstrap?.currentSession ??
    null;
  const totalSeconds = todaySessions.reduce(
    (total, session) => total + sessionDurationSeconds(session, now),
    0,
  );
  const efficientSeconds = todaySessions.reduce(
    (total, session) => total + session.efficientSeconds,
    0,
  );

  if (!bootstrap) return null;

  const openCorrection = (session: AttendanceSession | null) => {
    setCorrectionSession(session);
    setCorrectionOpen(true);
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.green}
          />
        }
      >
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <BrandMark compact />
            <Text style={styles.date}>
              {formatDate(new Date(), bootstrap.policy.timezone)}
            </Text>
          </View>
          <IconButton
            label="Refresh today"
            onPress={() => void refresh()}
            icon={RefreshCw}
          />
        </View>

        {!isOnline ? (
          <InlineNotice
            tone="warning"
            title="Offline"
            body={
              queuedEventCount > 0
                ? `${queuedEventCount} attendance event${queuedEventCount === 1 ? "" : "s"} will sync when the connection returns.`
                : "Attendance updates will resume when the connection returns."
            }
          />
        ) : null}
        {localTrackability && localTrackability.state !== "trackable" ? (
          <InlineNotice
            tone={
              localTrackability.state === "permission_denied"
                ? "danger"
                : "warning"
            }
            title="Automatic attendance is limited"
            body={localTrackability.message}
            action={
              <Button
                label="Open settings"
                variant="secondary"
                onPress={() => void Linking.openSettings()}
              />
            }
          />
        ) : null}
        {dataError && isOnline ? (
          <InlineNotice
            tone="warning"
            title="Some details may be out of date"
            body={dataError}
          />
        ) : null}

        <View
          style={[
            styles.statusBand,
            activeSession ? styles.statusActive : styles.statusAway,
          ]}
        >
          <View style={styles.statusTop}>
            <Text style={styles.statusKicker}>CURRENT STATUS</Text>
            <StatusPill
              label={activeSession ? "ON SITE" : "OFF SITE"}
              tone={activeSession ? "positive" : "neutral"}
            />
          </View>
          <Text style={styles.statusTitle}>
            {activeSession ? "Checked in" : "Not checked in"}
          </Text>
          {activeSession ? (
            <>
              <View style={styles.locationRow}>
                <MapPin color={colors.green} size={18} />
                <Text style={styles.locationName}>
                  {activeSession.locationName}
                </Text>
              </View>
              <View style={styles.currentStats}>
                <Metric
                  label="Started"
                  value={formatTime(
                    activeSession.inTime,
                    activeSession.timezone,
                  )}
                />
                <Metric
                  label="Elapsed"
                  value={secondsToDuration(
                    sessionDurationSeconds(activeSession, now),
                  )}
                />
              </View>
            </>
          ) : (
            <Text style={styles.statusBody}>
              Fieldmark will start a session after you remain inside an assigned
              workplace for
              {` ${bootstrap.policy.dwellSeconds} seconds`}.
            </Text>
          )}
        </View>

        <View style={styles.metricsBand}>
          <Metric label="Recorded" value={secondsToDuration(totalSeconds)} />
          <Metric
            label="Efficient"
            value={secondsToDuration(efficientSeconds)}
          />
          <Metric label="Sessions" value={`${todaySessions.length}`} />
        </View>

        <View style={styles.section}>
          <SectionHeading
            title="Today's timeline"
            detail={`${bootstrap.locations.filter((location) => location.isActive).length} assigned workplace${bootstrap.locations.filter((location) => location.isActive).length === 1 ? "" : "s"}`}
            action={
              <Button
                label="Correct"
                icon={FilePenLine}
                variant="text"
                onPress={() => openCorrection(activeSession)}
              />
            }
          />
          {todaySessions.length > 0 ? (
            <View style={styles.timeline}>
              {todaySessions.map((session) => (
                <SessionRow
                  key={session.id}
                  session={session}
                  onPress={openCorrection}
                />
              ))}
            </View>
          ) : (
            <EmptyState
              title="No attendance yet"
              body="Today's accepted workplace entries and exits will appear here."
            />
          )}
        </View>

        <View style={styles.monitoringRow}>
          {isOnline ? (
            <Cloud size={18} color={colors.inkMuted} />
          ) : (
            <WifiOff size={18} color={colors.amber} />
          )}
          <View style={styles.monitoringCopy}>
            <Text style={styles.monitoringLabel}>Last server sync</Text>
            <Text style={styles.monitoringValue}>
              {formatRelative(bootstrap.trackability?.lastSyncAt ?? null)}
            </Text>
          </View>
          {queuedEventCount > 0 ? (
            <StatusPill label={`${queuedEventCount} queued`} tone="warning" />
          ) : null}
        </View>
      </ScrollView>

      <CorrectionModal
        visible={correctionOpen}
        session={correctionSession}
        locations={bootstrap.locations}
        onClose={() => setCorrectionOpen(false)}
      />
    </SafeAreaView>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text
        style={styles.metricValue}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.78}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  scroll: { paddingBottom: 112 },
  header: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerCopy: { gap: spacing.sm },
  date: { color: colors.inkMuted, fontSize: 13, lineHeight: 18 },
  statusBand: {
    marginTop: spacing.lg,
    padding: spacing.xl,
    borderLeftWidth: 6,
    gap: spacing.md,
  },
  statusActive: {
    backgroundColor: colors.surface,
    borderLeftColor: colors.green,
  },
  statusAway: {
    backgroundColor: colors.disabled,
    borderLeftColor: colors.lineStrong,
  },
  statusTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  statusKicker: {
    fontFamily: fonts.mono,
    color: colors.inkMuted,
    fontSize: 11,
    fontWeight: "700",
  },
  statusTitle: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: "700",
    letterSpacing: 0,
  },
  statusBody: {
    color: colors.inkMuted,
    fontSize: 14,
    lineHeight: 21,
    maxWidth: 350,
  },
  locationRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  locationName: {
    color: colors.ink,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "700",
  },
  currentStats: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: 16,
  },
  metricsBand: {
    flexDirection: "row",
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    backgroundColor: colors.ink,
    gap: spacing.md,
  },
  metric: { flex: 1, minWidth: 0, gap: 2 },
  metricLabel: {
    color: colors.lineStrong,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: "700",
  },
  metricValue: {
    fontFamily: fonts.mono,
    color: colors.white,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "700",
  },
  section: { padding: spacing.xl, gap: spacing.lg },
  timeline: { gap: spacing.lg },
  monitoringRow: {
    marginHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  monitoringCopy: { flex: 1 },
  monitoringLabel: { color: colors.inkMuted, fontSize: 11, lineHeight: 16 },
  monitoringValue: {
    color: colors.ink,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "700",
  },
});

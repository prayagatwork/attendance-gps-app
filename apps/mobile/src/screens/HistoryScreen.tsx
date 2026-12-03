import type { AttendanceSession, CorrectionRequest } from "@fieldmark/shared";
import { secondsToDuration } from "@fieldmark/shared";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  CalendarRange,
  Clock3,
  MapPin,
  MessageSquareText,
  RefreshCw,
} from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { CorrectionModal } from "../components/CorrectionModal";
import { SessionRow } from "../components/SessionRow";
import {
  EmptyState,
  ErrorState,
  IconButton,
  InlineNotice,
  LoadingState,
  SectionHeading,
  StatusPill,
} from "../components/ui";
import { useApp } from "../context/AppContext";
import {
  formatDate,
  formatTime,
  localDateKey,
  sessionDurationSeconds,
} from "../lib/format";
import { colors, fonts, spacing } from "../theme";

const ranges = [7, 30, 90] as const;
type HistoryView = "attendance" | "requests";

export function HistoryScreen() {
  const {
    bootstrap,
    sessions,
    corrections,
    loadingData,
    dataError,
    historyDays,
    loadHistory,
    refresh,
  } = useApp();
  const [correctionSession, setCorrectionSession] =
    useState<AttendanceSession | null>(null);
  const [view, setView] = useState<HistoryView>("attendance");

  const grouped = useMemo(() => {
    const groups = new Map<string, AttendanceSession[]>();
    for (const session of sessions) {
      const key = localDateKey(session.inTime, session.timezone);
      groups.set(key, [...(groups.get(key) ?? []), session]);
    }
    return [...groups.entries()].sort(([first], [second]) =>
      second.localeCompare(first),
    );
  }, [sessions]);

  const totals = useMemo(() => {
    const recorded = sessions.reduce(
      (sum, session) => sum + sessionDurationSeconds(session),
      0,
    );
    const efficient = sessions.reduce(
      (sum, session) => sum + session.efficientSeconds,
      0,
    );
    const efficiency = sessions.length
      ? sessions.reduce((sum, session) => sum + session.efficiencyPercent, 0) /
        sessions.length
      : 0;
    return { recorded, efficient, efficiency };
  }, [sessions]);

  if (!bootstrap) return null;

  return (
    <SafeAreaView edges={["top"]} style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text style={styles.kicker}>MY ATTENDANCE</Text>
            <Text style={styles.title}>History</Text>
          </View>
          <IconButton
            label="Refresh history"
            onPress={() => void refresh()}
            icon={RefreshCw}
          />
        </View>

        <View style={styles.viewSwitch} accessibilityRole="tablist">
          <ViewTab
            label="Attendance"
            selected={view === "attendance"}
            onPress={() => setView("attendance")}
          />
          <ViewTab
            label={`Requests${corrections.filter((item) => item.status === "pending").length ? ` (${corrections.filter((item) => item.status === "pending").length})` : ""}`}
            selected={view === "requests"}
            onPress={() => setView("requests")}
          />
        </View>

        {dataError && (sessions.length > 0 || corrections.length > 0) ? (
          <View style={styles.inlineError}>
            <InlineNotice
              tone="warning"
              title="Some history may be out of date"
              body={dataError}
            />
          </View>
        ) : null}

        {view === "attendance" ? (
          <>
            <View style={styles.rangeWrap} accessibilityRole="tablist">
              {ranges.map((days) => {
                const active = historyDays === days;
                return (
                  <Pressable
                    key={days}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => void loadHistory(days)}
                    style={({ pressed }) => [
                      styles.range,
                      active && styles.rangeActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.rangeText,
                        active && styles.rangeTextActive,
                      ]}
                    >
                      {days} days
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.summary}>
              <SummaryMetric
                label="Recorded"
                value={secondsToDuration(totals.recorded)}
              />
              <SummaryMetric
                label="Efficient"
                value={secondsToDuration(totals.efficient)}
              />
              <SummaryMetric
                label="Average"
                value={`${Math.round(totals.efficiency)}%`}
              />
            </View>

            {loadingData ? (
              <LoadingState label="Loading attendance" />
            ) : dataError && sessions.length === 0 ? (
              <ErrorState
                message={dataError}
                onRetry={() => void loadHistory(historyDays)}
              />
            ) : grouped.length === 0 ? (
              <EmptyState
                title="No sessions in this range"
                body="Choose a longer date range or pull new records from the server."
              />
            ) : (
              <View style={styles.groups}>
                {grouped.map(([key, daySessions]) => {
                  const dayRecorded = daySessions.reduce(
                    (sum, session) => sum + sessionDurationSeconds(session),
                    0,
                  );
                  return (
                    <View key={key} style={styles.dayGroup}>
                      <SectionHeading
                        title={formatDate(
                          daySessions[0]?.inTime ?? `${key}T12:00:00`,
                          daySessions[0]?.timezone,
                        )}
                        detail={`${secondsToDuration(dayRecorded)} recorded`}
                      />
                      <View style={styles.daySessions}>
                        {daySessions.map((session) => (
                          <SessionRow
                            key={session.id}
                            session={session}
                            onPress={setCorrectionSession}
                          />
                        ))}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            <View style={styles.formula}>
              <CalendarRange size={20} color={colors.blue} />
              <View style={styles.formulaCopy}>
                <Text style={styles.formulaTitle}>
                  How efficiency is calculated
                </Text>
                <Text style={styles.formulaBody}>
                  Time inside assigned workplaces during{" "}
                  {bootstrap.policy.shiftStart}-{bootstrap.policy.shiftEnd},
                  minus the {bootstrap.policy.breakStart}-
                  {bootstrap.policy.breakEnd} unpaid break and excluded
                  segments.
                </Text>
              </View>
            </View>
          </>
        ) : loadingData ? (
          <LoadingState label="Loading requests" />
        ) : dataError && corrections.length === 0 ? (
          <ErrorState message={dataError} onRetry={() => void refresh()} />
        ) : corrections.length === 0 ? (
          <EmptyState
            title="No correction requests"
            body="Requests you submit from an attendance session will appear here."
          />
        ) : (
          <View style={styles.requests}>
            <SectionHeading title="Correction requests" detail="Newest first" />
            {corrections.map((correction) => (
              <CorrectionRequestRow
                key={correction.id}
                correction={correction}
                timeZone={bootstrap.policy.timezone}
              />
            ))}
          </View>
        )}
      </ScrollView>

      <CorrectionModal
        visible={Boolean(correctionSession)}
        session={correctionSession}
        locations={bootstrap.locations}
        onClose={() => setCorrectionSession(null)}
      />
    </SafeAreaView>
  );
}

function ViewTab({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.viewTab,
        selected && styles.viewTabSelected,
        pressed && styles.pressed,
      ]}
    >
      <Text
        style={[styles.viewTabText, selected && styles.viewTabTextSelected]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function CorrectionRequestRow({
  correction,
  timeZone,
}: {
  correction: CorrectionRequest;
  timeZone: string;
}) {
  const status =
    correction.status === "approved"
      ? { label: "Approved", tone: "positive" as const }
      : correction.status === "rejected"
        ? { label: "Rejected", tone: "danger" as const }
        : { label: "Pending review", tone: "warning" as const };

  return (
    <View style={styles.requestCard} accessible>
      <View style={styles.requestHeader}>
        <View style={styles.requestTitleWrap}>
          <Text style={styles.requestTitle}>{correction.locationName}</Text>
          <Text style={styles.requestDate}>
            Sent {formatDate(correction.createdAt, timeZone)}
          </Text>
        </View>
        <StatusPill label={status.label} tone={status.tone} />
      </View>
      <View style={styles.requestMeta}>
        <Clock3 size={16} color={colors.inkMuted} />
        <Text style={styles.requestMetaText}>
          {formatDate(correction.requestedInTime, timeZone)},{" "}
          {formatTime(correction.requestedInTime, timeZone)}-
          {formatTime(correction.requestedOutTime, timeZone)}
        </Text>
      </View>
      <View style={styles.requestMeta}>
        <MapPin size={16} color={colors.inkMuted} />
        <Text style={styles.requestMetaText}>{correction.locationName}</Text>
      </View>
      <View style={styles.reasonRow}>
        <MessageSquareText size={17} color={colors.blue} />
        <Text style={styles.reasonText}>{correction.reason}</Text>
      </View>
      {correction.reviewNote ? (
        <View style={styles.reviewNote}>
          <Text style={styles.reviewNoteLabel}>ADMIN NOTE</Text>
          <Text style={styles.reviewNoteText}>{correction.reviewNote}</Text>
          {correction.reviewedByName ? (
            <Text style={styles.reviewedBy}>
              {correction.reviewedByName}
              {correction.reviewedAt
                ? ` | ${formatDate(correction.reviewedAt, timeZone)}`
                : ""}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function SummaryMetric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryMetric}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text
        style={styles.summaryValue}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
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
    padding: spacing.xl,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerCopy: { gap: 2 },
  kicker: {
    fontFamily: fonts.mono,
    color: colors.green,
    fontSize: 11,
    fontWeight: "700",
  },
  title: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 30,
    lineHeight: 37,
    fontWeight: "700",
    letterSpacing: 0,
  },
  viewSwitch: {
    marginHorizontal: spacing.xl,
    marginBottom: spacing.lg,
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: colors.lineStrong,
  },
  viewTab: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 3,
    borderBottomColor: "transparent",
  },
  viewTabSelected: { borderBottomColor: colors.green },
  viewTabText: { color: colors.inkMuted, fontSize: 13, fontWeight: "700" },
  viewTabTextSelected: { color: colors.green, fontWeight: "800" },
  inlineError: { marginBottom: spacing.lg },
  rangeWrap: {
    marginHorizontal: spacing.xl,
    flexDirection: "row",
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: 6,
    overflow: "hidden",
  },
  range: {
    flex: 1,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  rangeActive: { backgroundColor: colors.ink },
  rangeText: { color: colors.inkMuted, fontSize: 13, fontWeight: "700" },
  rangeTextActive: { color: colors.white },
  pressed: { opacity: 0.68 },
  summary: {
    marginTop: spacing.xl,
    flexDirection: "row",
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    backgroundColor: colors.blueSoft,
    gap: spacing.md,
  },
  summaryMetric: { flex: 1, minWidth: 0, gap: 2 },
  summaryLabel: {
    color: colors.blue,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: "700",
  },
  summaryValue: {
    fontFamily: fonts.mono,
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "700",
  },
  groups: { padding: spacing.xl, gap: spacing.xxl },
  dayGroup: { gap: spacing.lg },
  daySessions: { gap: spacing.lg },
  requests: { padding: spacing.xl, paddingTop: spacing.sm, gap: spacing.lg },
  requestCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 6,
    padding: spacing.lg,
    gap: spacing.md,
  },
  requestHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  requestTitleWrap: { flex: 1, gap: 2 },
  requestTitle: {
    color: colors.ink,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "800",
  },
  requestDate: { color: colors.inkMuted, fontSize: 11, lineHeight: 16 },
  requestMeta: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  requestMetaText: {
    flex: 1,
    color: colors.inkMuted,
    fontSize: 12,
    lineHeight: 18,
  },
  reasonRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: spacing.md,
  },
  reasonText: { flex: 1, color: colors.ink, fontSize: 13, lineHeight: 19 },
  reviewNote: {
    backgroundColor: colors.blueSoft,
    borderLeftWidth: 3,
    borderLeftColor: colors.blue,
    padding: spacing.md,
    gap: 3,
  },
  reviewNoteLabel: {
    color: colors.blue,
    fontFamily: fonts.mono,
    fontSize: 10,
    fontWeight: "700",
  },
  reviewNoteText: { color: colors.ink, fontSize: 13, lineHeight: 19 },
  reviewedBy: { color: colors.inkMuted, fontSize: 11, lineHeight: 16 },
  formula: {
    marginHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    flexDirection: "row",
    gap: spacing.md,
  },
  formulaCopy: { flex: 1, gap: 3 },
  formulaTitle: {
    color: colors.ink,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "800",
  },
  formulaBody: { color: colors.inkMuted, fontSize: 12, lineHeight: 18 },
});

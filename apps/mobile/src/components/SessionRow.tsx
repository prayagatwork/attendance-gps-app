import type { AttendanceSession } from "@fieldmark/shared";
import { secondsToDuration } from "@fieldmark/shared";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronRight, Clock3, MapPin } from "lucide-react-native";

import { formatTime, sessionDurationSeconds } from "../lib/format";
import { colors, fonts, spacing } from "../theme";
import { StatusPill } from "./ui";

function statusDetails(session: AttendanceSession): {
  label: string;
  tone: "positive" | "warning" | "danger" | "info" | "neutral";
} {
  if (session.status === "open") return { label: "On site", tone: "positive" };
  if (session.status === "auto_closed")
    return { label: "Needs review", tone: "warning" };
  if (session.status === "corrected")
    return { label: "Corrected", tone: "info" };
  if (session.status === "disputed")
    return { label: "Correction pending", tone: "warning" };
  return { label: "Complete", tone: "neutral" };
}

export function SessionRow({
  session,
  onPress,
}: {
  session: AttendanceSession;
  onPress?: (session: AttendanceSession) => void;
}) {
  const status = statusDetails(session);
  const content = (
    <View style={styles.row}>
      <View style={styles.timelineRail}>
        <View
          style={[
            styles.timelineMark,
            session.status === "open" && styles.timelineMarkOpen,
          ]}
        />
        <View style={styles.timelineLine} />
      </View>
      <View style={styles.content}>
        <View style={styles.topRow}>
          <View style={styles.titleWrap}>
            <Text style={styles.title} numberOfLines={1}>
              {session.locationName}
            </Text>
            <StatusPill label={status.label} tone={status.tone} />
          </View>
          {onPress ? <ChevronRight size={19} color={colors.inkMuted} /> : null}
        </View>
        <View style={styles.metaRow}>
          <Clock3 size={15} color={colors.inkMuted} />
          <Text style={styles.meta}>
            {formatTime(session.inTime, session.timezone)}-
            {session.outTime
              ? formatTime(session.outTime, session.timezone)
              : "now"}
          </Text>
          <Text style={styles.duration}>
            {secondsToDuration(sessionDurationSeconds(session))}
          </Text>
        </View>
        {session.needsReview ? (
          <View style={styles.metaRow}>
            <MapPin size={15} color={colors.amber} />
            <Text style={styles.review}>This session needs your attention</Text>
          </View>
        ) : null}
      </View>
    </View>
  );

  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Request a correction for ${session.locationName} from ${formatTime(session.inTime, session.timezone)}`}
      onPress={() => onPress(session)}
      style={({ pressed }) => pressed && styles.pressed}
    >
      {content}
    </Pressable>
  ) : (
    content
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", minHeight: 104 },
  pressed: { opacity: 0.68 },
  timelineRail: { width: 24, alignItems: "center" },
  timelineMark: {
    width: 10,
    height: 10,
    backgroundColor: colors.lineStrong,
    marginTop: 7,
  },
  timelineMarkOpen: { backgroundColor: colors.green },
  timelineLine: {
    width: 1,
    backgroundColor: colors.line,
    flex: 1,
    marginTop: 4,
  },
  content: {
    flex: 1,
    paddingBottom: spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    gap: spacing.sm,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  titleWrap: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  title: {
    maxWidth: "70%",
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "800",
    color: colors.ink,
  },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  meta: { color: colors.inkMuted, fontSize: 13, lineHeight: 18 },
  duration: {
    color: colors.ink,
    fontFamily: fonts.mono,
    fontSize: 12,
    lineHeight: 18,
    marginLeft: "auto",
  },
  review: {
    color: colors.amber,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "700",
  },
});

import DateTimePicker, {
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import type { LeaveRequest, LeaveType } from "@fieldmark/shared";
import { useMemo, useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarClock,
  Check,
  Clock3,
  FileText,
  ShieldAlert,
} from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  Button,
  EmptyState,
  Field,
  InlineNotice,
  SectionHeading,
  StatusPill,
} from "../components/ui";
import { useApp } from "../context/AppContext";
import { formatDate } from "../lib/format";
import { colors, fonts, spacing } from "../theme";

function dateKeyInZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((value) => value.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function initialPlannedDate(): Date {
  const date = new Date();
  date.setDate(date.getDate() + 2);
  date.setHours(12, 0, 0, 0);
  return date;
}

function leaveStatus(leave: LeaveRequest): {
  label: string;
  tone: "positive" | "danger" | "warning";
} {
  if (leave.status === "approved")
    return { label: "Approved", tone: "positive" };
  if (leave.status === "rejected") return { label: "Rejected", tone: "danger" };
  return { label: "Pending approval", tone: "warning" };
}

export function LeaveScreen() {
  const { bootstrap, leaves, salary, isOnline, submitLeave } = useApp();
  const [leaveType, setLeaveType] = useState<LeaveType>("planned");
  const [plannedDate, setPlannedDate] = useState(initialPlannedDate);
  const [duration, setDuration] = useState<"full_day" | "half_day">("full_day");
  const [showDatePicker, setShowDatePicker] = useState(Platform.OS === "ios");
  const [reason, setReason] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const timezone = bootstrap?.policy.timezone ?? "UTC";
  const leaveDate =
    leaveType === "same_day"
      ? dateKeyInZone(new Date(), timezone)
      : dateKeyInZone(plannedDate, timezone);
  const sortedLeaves = useMemo(
    () =>
      [...leaves].sort((first, second) =>
        second.createdAt.localeCompare(first.createdAt),
      ),
    [leaves],
  );

  if (!bootstrap) return null;

  const chooseType = (next: LeaveType) => {
    setLeaveType(next);
    setError(null);
    if (next === "same_day") {
      setAcknowledged(false);
      Alert.alert(
        "Same-day leave is an exception",
        "This request is not automatically granted. Your absence remains unapproved until an administrator explicitly approves it.",
        [{ text: "I understand" }],
      );
    }
  };

  const handleDateChange = (event: DateTimePickerEvent, date?: Date) => {
    if (Platform.OS !== "ios") setShowDatePicker(false);
    if (event.type === "set" && date) {
      setPlannedDate(date);
      setError(null);
    }
  };

  const performSubmit = async () => {
    if (reason.trim().length < 10) {
      setError("Give a reason of at least 10 characters.");
      return;
    }
    if (leaveType === "same_day" && !acknowledged) {
      setError("Confirm the same-day leave warning before continuing.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await submitLeave({
        leaveType,
        leaveDate,
        duration,
        reason: reason.trim(),
        sameDayAcknowledged: leaveType === "same_day" && acknowledged,
      });
      setReason("");
      setAcknowledged(false);
      setLeaveType("planned");
      setPlannedDate(initialPlannedDate());
      setDuration("full_day");
      Alert.alert(
        "Request sent for approval",
        "Your leave is pending. Do not treat it as approved until the status changes to Approved.",
      );
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Leave request could not be sent.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const submit = () => {
    if (leaveType === "same_day") {
      Alert.alert(
        "Send urgent same-day request?",
        "Submitting does not grant leave. An administrator must review it, and may reject it.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Send for approval",
            style: "destructive",
            onPress: () => void performSubmit(),
          },
        ],
      );
      return;
    }
    void performSubmit();
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <Text style={styles.kicker}>TIME AWAY</Text>
          <Text style={styles.title}>Apply for leave</Text>
          <Text style={styles.subtitle}>
            Every request needs administrator approval before it is granted.
          </Text>
        </View>

        <View style={styles.formCard}>
          {salary ? (
            <View style={styles.salaryCard}>
              <View style={styles.salaryHead}>
                <View>
                  <Text style={styles.salaryLabel}>ESTIMATED THIS MONTH</Text>
                  <Text style={styles.salaryValue}>
                    {formatMoney(salary.projectedPayable, salary.currency)}
                  </Text>
                </View>
                <View style={styles.salaryRight}>
                  <Text style={styles.salaryBase}>
                    of {formatMoney(salary.monthlySalary, salary.currency)}
                  </Text>
                  <Text style={styles.salaryDeduction}>
                    -{formatMoney(salary.projectedDeduction, salary.currency)}{" "}
                    projected
                  </Text>
                </View>
              </View>
              <Text style={styles.salaryDetail}>
                Based on attendance and approved leave. Daily rate:{" "}
                {formatMoney(salary.dailyRate, salary.currency)}.
              </Text>
              {salary.pendingLeavePotentialDeduction > 0 ? (
                <Text style={styles.salaryPending}>
                  Pending leave could reduce this by up to{" "}
                  {formatMoney(
                    salary.pendingLeavePotentialDeduction,
                    salary.currency,
                  )}{" "}
                  if approved.
                </Text>
              ) : null}
            </View>
          ) : null}
          <SectionHeading
            title="Choose request type"
            detail="Notice timing is checked using the company timezone."
          />
          <View style={styles.typeGrid}>
            <TypeCard
              selected={leaveType === "planned"}
              icon={CalendarClock}
              title="Planned leave"
              detail="Submit at least 24 hours before the leave date."
              onPress={() => chooseType("planned")}
            />
            <TypeCard
              selected={leaveType === "same_day"}
              urgent
              icon={ShieldAlert}
              title="Same-day leave"
              detail="Urgent exception for today. Approval is still required."
              onPress={() => chooseType("same_day")}
            />
          </View>

          {leaveType === "same_day" ? (
            <InlineNotice
              tone="danger"
              title="Strict approval required"
              body="This does not notify the system that you are automatically absent. Until an admin approves it, the request remains pending and attendance rules continue to apply."
            />
          ) : (
            <InlineNotice
              tone="info"
              title="24-hour notice"
              body="The selected date must begin at least 24 hours after you submit. If it is too close, choose a later date."
            />
          )}

          <View style={styles.dateSection}>
            <Text style={styles.fieldLabel}>Leave date</Text>
            {leaveType === "same_day" ? (
              <View style={[styles.dateButton, styles.dateButtonLocked]}>
                <CalendarCheck2 size={19} color={colors.red} />
                <Text style={styles.dateText}>{leaveDate} · Today</Text>
              </View>
            ) : (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Choose leave date, currently ${leaveDate}`}
                  onPress={() => setShowDatePicker(true)}
                  style={({ pressed }) => [
                    styles.dateButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <CalendarCheck2 size={19} color={colors.green} />
                  <Text style={styles.dateText}>{leaveDate}</Text>
                </Pressable>
                {showDatePicker ? (
                  <DateTimePicker
                    value={plannedDate}
                    mode="date"
                    display={Platform.OS === "ios" ? "inline" : "default"}
                    minimumDate={new Date()}
                    onChange={handleDateChange}
                    accentColor={colors.green}
                  />
                ) : null}
              </>
            )}
          </View>

          <View style={styles.durationSection}>
            <Text style={styles.fieldLabel}>Leave duration</Text>
            <View style={styles.durationToggle} accessibilityRole="radiogroup">
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: duration === "full_day" }}
                onPress={() => setDuration("full_day")}
                style={[
                  styles.durationOption,
                  duration === "full_day" && styles.durationOptionActive,
                ]}
              >
                <Text
                  style={[
                    styles.durationOptionText,
                    duration === "full_day" && styles.durationOptionTextActive,
                  ]}
                >
                  Full day · 100% daily pay cut
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: duration === "half_day" }}
                onPress={() => setDuration("half_day")}
                style={[
                  styles.durationOption,
                  duration === "half_day" && styles.durationOptionActive,
                ]}
              >
                <Text
                  style={[
                    styles.durationOptionText,
                    duration === "half_day" && styles.durationOptionTextActive,
                  ]}
                >
                  Half day · 50% daily pay cut
                </Text>
              </Pressable>
            </View>
          </View>

          <Field
            label="Reason"
            value={reason}
            onChangeText={(value) => {
              setReason(value);
              setError(null);
            }}
            placeholder="Explain why you need leave"
            multiline
            maxLength={1000}
            error={error}
          />

          {leaveType === "same_day" ? (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: acknowledged }}
              onPress={() => {
                setAcknowledged((value) => !value);
                setError(null);
              }}
              style={({ pressed }) => [
                styles.acknowledgement,
                acknowledged && styles.acknowledgementChecked,
                pressed && styles.pressed,
              ]}
            >
              <View
                style={[
                  styles.checkbox,
                  acknowledged && styles.checkboxChecked,
                ]}
              >
                {acknowledged ? <Check size={14} color={colors.white} /> : null}
              </View>
              <Text style={styles.acknowledgementText}>
                I understand this is an urgent exception, is not yet granted,
                and requires explicit admin approval.
              </Text>
            </Pressable>
          ) : null}

          <Button
            label={
              leaveType === "same_day"
                ? "Request same-day exception"
                : "Send for approval"
            }
            icon={leaveType === "same_day" ? AlertTriangle : FileText}
            variant={leaveType === "same_day" ? "danger" : "primary"}
            disabled={!isOnline}
            loading={submitting}
            onPress={submit}
          />
          {!isOnline ? (
            <Text style={styles.offlineText}>
              Connect to the internet to submit a leave request.
            </Text>
          ) : null}
        </View>

        <View style={styles.historySection}>
          <SectionHeading
            title="My leave requests"
            detail="Approval status and admin decisions"
          />
          {sortedLeaves.length ? (
            <View style={styles.requestList}>
              {sortedLeaves.map((leave) => (
                <LeaveCard key={leave.id} leave={leave} timeZone={timezone} />
              ))}
            </View>
          ) : (
            <EmptyState
              title="No leave requests"
              body="Requests you submit will appear here with their approval status."
            />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function TypeCard({
  selected,
  urgent = false,
  icon: Icon,
  title,
  detail,
  onPress,
}: {
  selected: boolean;
  urgent?: boolean;
  icon: typeof CalendarClock;
  title: string;
  detail: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.typeCard,
        selected && (urgent ? styles.typeCardUrgent : styles.typeCardSelected),
        pressed && styles.pressed,
      ]}
    >
      <Icon size={22} color={urgent ? colors.red : colors.green} />
      <Text style={styles.typeTitle}>{title}</Text>
      <Text style={styles.typeDetail}>{detail}</Text>
    </Pressable>
  );
}

function LeaveCard({
  leave,
  timeZone,
}: {
  leave: LeaveRequest;
  timeZone: string;
}) {
  const status = leaveStatus(leave);
  return (
    <View
      style={[
        styles.requestCard,
        leave.leaveType === "same_day" && styles.requestCardUrgent,
      ]}
    >
      <View style={styles.requestHead}>
        <View style={styles.requestTitleRow}>
          {leave.leaveType === "same_day" ? (
            <ShieldAlert size={18} color={colors.red} />
          ) : (
            <CalendarClock size={18} color={colors.green} />
          )}
          <View>
            <Text style={styles.requestTitle}>
              {leave.leaveType === "same_day"
                ? "Same-day leave"
                : "Planned leave"}
            </Text>
            <Text style={styles.requestDate}>{leave.leaveDate}</Text>
          </View>
        </View>
        <StatusPill label={status.label} tone={status.tone} />
      </View>
      <Text style={styles.requestReason}>{leave.reason}</Text>
      <Text style={styles.durationMeta}>
        {leave.duration === "half_day"
          ? "Half day · 50% daily pay"
          : "Full day · No daily pay"}
      </Text>
      {leave.reviewNote ? (
        <View style={styles.reviewNote}>
          <Text style={styles.reviewLabel}>ADMIN NOTE</Text>
          <Text style={styles.reviewText}>{leave.reviewNote}</Text>
          <Text style={styles.reviewMeta}>
            {leave.reviewedByName ?? "Administrator"}
            {leave.reviewedAt
              ? ` · ${formatDate(leave.reviewedAt, timeZone)}`
              : ""}
          </Text>
        </View>
      ) : (
        <View style={styles.pendingLine}>
          <Clock3 size={14} color={colors.inkMuted} />
          <Text style={styles.pendingText}>
            Waiting for administrator decision
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  scroll: { paddingBottom: 112 },
  header: { padding: spacing.xl, paddingBottom: spacing.lg, gap: 4 },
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
  },
  subtitle: {
    color: colors.inkMuted,
    fontSize: 14,
    lineHeight: 20,
    maxWidth: 340,
  },
  formCard: {
    marginHorizontal: spacing.lg,
    padding: spacing.lg,
    gap: spacing.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 8,
  },
  salaryCard: {
    marginHorizontal: -spacing.lg,
    marginTop: -spacing.lg,
    padding: spacing.lg,
    gap: spacing.sm,
    backgroundColor: colors.ink,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  salaryHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    gap: spacing.md,
  },
  salaryLabel: {
    fontFamily: fonts.mono,
    color: colors.lineStrong,
    fontSize: 10,
    fontWeight: "700",
  },
  salaryValue: {
    color: colors.white,
    fontFamily: fonts.display,
    fontSize: 27,
    fontWeight: "800",
    marginTop: 3,
  },
  salaryRight: { alignItems: "flex-end", gap: 2 },
  salaryBase: { color: colors.lineStrong, fontSize: 11 },
  salaryDeduction: { color: "#F0A29D", fontSize: 11, fontWeight: "700" },
  salaryDetail: { color: colors.lineStrong, fontSize: 12, lineHeight: 17 },
  salaryPending: {
    color: "#F3C477",
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "600",
  },
  typeGrid: { flexDirection: "row", gap: spacing.sm },
  typeCard: {
    flex: 1,
    minHeight: 142,
    padding: spacing.md,
    gap: 7,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: 7,
    backgroundColor: colors.paper,
  },
  typeCardSelected: {
    borderColor: colors.green,
    backgroundColor: colors.greenSoft,
    borderWidth: 2,
  },
  typeCardUrgent: {
    borderColor: colors.red,
    backgroundColor: colors.redSoft,
    borderWidth: 2,
  },
  typeTitle: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "800",
  },
  typeDetail: { color: colors.inkMuted, fontSize: 12, lineHeight: 17 },
  dateSection: { gap: 7 },
  durationSection: { gap: 7 },
  durationToggle: { gap: spacing.sm },
  durationOption: {
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.paper,
    borderRadius: 6,
  },
  durationOptionActive: {
    borderColor: colors.green,
    backgroundColor: colors.greenSoft,
  },
  durationOptionText: {
    color: colors.inkMuted,
    fontSize: 13,
    fontWeight: "600",
  },
  durationOptionTextActive: { color: colors.green, fontWeight: "800" },
  fieldLabel: {
    color: colors.ink,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "700",
  },
  dateButton: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: 6,
    backgroundColor: colors.surface,
  },
  dateButtonLocked: {
    backgroundColor: colors.redSoft,
    borderColor: colors.red,
  },
  dateText: {
    color: colors.ink,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "600",
  },
  acknowledgement: {
    flexDirection: "row",
    gap: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.red,
    borderRadius: 6,
    backgroundColor: colors.redSoft,
  },
  acknowledgementChecked: { backgroundColor: "#F4D7D4" },
  checkbox: {
    width: 22,
    height: 22,
    borderWidth: 2,
    borderColor: colors.red,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  checkboxChecked: { backgroundColor: colors.red },
  acknowledgementText: {
    flex: 1,
    color: colors.ink,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "600",
  },
  offlineText: { textAlign: "center", color: colors.red, fontSize: 12 },
  historySection: { padding: spacing.xl, gap: spacing.md },
  requestList: { gap: spacing.md },
  requestCard: {
    padding: spacing.lg,
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderLeftWidth: 4,
    borderLeftColor: colors.green,
  },
  requestCardUrgent: { borderLeftColor: colors.red },
  requestHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  requestTitleRow: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "center",
    flex: 1,
  },
  requestTitle: { color: colors.ink, fontSize: 14, fontWeight: "800" },
  requestDate: { color: colors.inkMuted, fontSize: 12, marginTop: 2 },
  requestReason: { color: colors.ink, fontSize: 14, lineHeight: 20 },
  durationMeta: { color: colors.inkMuted, fontSize: 12, fontWeight: "600" },
  reviewNote: {
    padding: spacing.md,
    gap: 3,
    backgroundColor: colors.paper,
    borderLeftWidth: 3,
    borderLeftColor: colors.blue,
  },
  reviewLabel: {
    fontFamily: fonts.mono,
    color: colors.blue,
    fontSize: 10,
    fontWeight: "700",
  },
  reviewText: { color: colors.ink, fontSize: 13, lineHeight: 19 },
  reviewMeta: { color: colors.inkMuted, fontSize: 11, marginTop: 3 },
  pendingLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  pendingText: { color: colors.inkMuted, fontSize: 12 },
  pressed: { opacity: 0.68 },
});

function formatMoney(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${currency} ${Math.round(value).toLocaleString("en-IN")}`;
  }
}

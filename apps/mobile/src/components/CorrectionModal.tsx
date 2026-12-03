import DateTimePicker, {
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import type { AttendanceSession, GeofenceLocation } from "@fieldmark/shared";
import { useEffect, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  CalendarDays,
  Check,
  Circle,
  Clock3,
  Send,
  X,
} from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useApp } from "../context/AppContext";
import { formatDateTime } from "../lib/format";
import { colors, fonts, spacing } from "../theme";
import {
  Button,
  Field,
  IconButton,
  InlineNotice,
  SectionHeading,
  StatusPill,
} from "./ui";

type PickerTarget = "startDate" | "startTime" | "endDate" | "endTime";

export function CorrectionModal({
  visible,
  session,
  locations,
  onClose,
}: {
  visible: boolean;
  session: AttendanceSession | null;
  locations: GeofenceLocation[];
  onClose: () => void;
}) {
  const { submitCorrection } = useApp();
  const [locationId, setLocationId] = useState("");
  const [start, setStart] = useState(new Date());
  const [end, setEnd] = useState(new Date());
  const [reason, setReason] = useState("");
  const [picker, setPicker] = useState<PickerTarget | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    const now = new Date();
    const defaultStart = new Date(now.getTime() - 8 * 60 * 60 * 1000);
    setLocationId(
      session?.locationId ??
        locations.find((location) => location.isActive)?.id ??
        "",
    );
    setStart(session ? new Date(session.inTime) : defaultStart);
    setEnd(session?.outTime ? new Date(session.outTime) : now);
    setReason("");
    setPicker(null);
    setError(null);
  }, [locations, session, visible]);

  const updateDateTime = (event: DateTimePickerEvent, value?: Date) => {
    if (Platform.OS === "android") setPicker(null);
    if (event.type === "dismissed" || !value || !picker) return;
    const changingStart = picker.startsWith("start");
    const current = changingStart ? start : end;
    const next = new Date(current);
    if (picker.endsWith("Date")) {
      next.setFullYear(value.getFullYear(), value.getMonth(), value.getDate());
    } else {
      next.setHours(value.getHours(), value.getMinutes(), 0, 0);
    }
    if (changingStart) setStart(next);
    else setEnd(next);
  };

  const submit = async () => {
    if (!locationId) {
      setError("Choose the workplace for this correction.");
      return;
    }
    if (end.getTime() <= start.getTime()) {
      setError("End time must be after start time.");
      return;
    }
    if (reason.trim().length < 10) {
      setError("Add at least 10 characters explaining what happened.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await submitCorrection({
        sessionId: session?.id ?? null,
        locationId,
        reason: reason.trim(),
        requestedInTime: start.toISOString(),
        requestedOutTime: end.toISOString(),
      });
      onClose();
      Alert.alert("Correction sent", "An admin will review your request.");
    } catch (value) {
      setError(
        value instanceof Error
          ? value.message
          : "The correction could not be sent.",
      );
    } finally {
      setLoading(false);
    }
  };

  const pickerValue = picker?.startsWith("start") ? start : end;
  const pickerMode = picker?.endsWith("Date") ? "date" : "time";
  const availableLocations = locations.filter(
    (location) => location.isActive || location.id === session?.locationId,
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.safe}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.header}>
            <View>
              <Text style={styles.kicker}>ATTENDANCE</Text>
              <Text style={styles.title}>Request a correction</Text>
            </View>
            <IconButton label="Close correction" onPress={onClose} icon={X} />
          </View>
          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.intro}>
              Submit the times that should appear on your record. Your original
              record remains unchanged until an admin approves the request.
            </Text>

            {error ? (
              <InlineNotice
                tone="danger"
                title="Check the request"
                body={error}
              />
            ) : null}

            <View style={styles.section}>
              <SectionHeading title="Workplace" />
              <View style={styles.locationList}>
                {availableLocations.length === 0 ? (
                  <InlineNotice
                    tone="warning"
                    title="No active workplace"
                    body="Contact an admin before submitting a correction."
                  />
                ) : (
                  availableLocations.map((location) => {
                    const selected = location.id === locationId;
                    return (
                      <Pressable
                        key={location.id}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        onPress={() => setLocationId(location.id)}
                        style={({ pressed }) => [
                          styles.locationRow,
                          pressed && styles.pressed,
                        ]}
                      >
                        {selected ? (
                          <View style={styles.radioSelected}>
                            <Check
                              size={14}
                              color={colors.white}
                              strokeWidth={3}
                            />
                          </View>
                        ) : (
                          <Circle size={22} color={colors.lineStrong} />
                        )}
                        <View style={styles.locationCopy}>
                          <View style={styles.locationNameRow}>
                            <Text style={styles.locationName}>
                              {location.name}
                            </Text>
                            {!location.isActive ? (
                              <StatusPill label="Inactive" tone="neutral" />
                            ) : null}
                          </View>
                          <Text
                            style={styles.locationAddress}
                            numberOfLines={2}
                          >
                            {location.address}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })
                )}
              </View>
            </View>

            <View style={styles.section}>
              <SectionHeading title="Requested time" />
              <TimeControl
                label="Start"
                value={start}
                onDate={() => setPicker("startDate")}
                onTime={() => setPicker("startTime")}
              />
              <TimeControl
                label="End"
                value={end}
                onDate={() => setPicker("endDate")}
                onTime={() => setPicker("endTime")}
              />
              {picker ? (
                <View style={styles.pickerWrap}>
                  <DateTimePicker
                    value={pickerValue}
                    mode={pickerMode}
                    display={Platform.OS === "ios" ? "spinner" : "default"}
                    onChange={updateDateTime}
                    {...(pickerMode === "date"
                      ? { maximumDate: new Date() }
                      : {})}
                  />
                  {Platform.OS === "ios" ? (
                    <Button
                      label="Done"
                      variant="text"
                      onPress={() => setPicker(null)}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>

            <Field
              label="Reason"
              value={reason}
              onChangeText={setReason}
              placeholder="Example: GPS did not detect my departure after the evening shift."
              multiline
              maxLength={500}
            />
            <Text style={styles.characterCount}>{reason.length}/500</Text>

            <Button
              label="Send correction"
              icon={Send}
              loading={loading}
              onPress={() => void submit()}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function TimeControl({
  label,
  value,
  onDate,
  onTime,
}: {
  label: string;
  value: Date;
  onDate: () => void;
  onTime: () => void;
}) {
  return (
    <View style={styles.timeControl}>
      <View style={styles.timeHeading}>
        <Text style={styles.timeLabel}>{label}</Text>
        <Text style={styles.timeValue}>{formatDateTime(value)}</Text>
      </View>
      <View style={styles.timeActions}>
        <Button
          label={`${label} date`}
          icon={CalendarDays}
          variant="secondary"
          onPress={onDate}
        />
        <Button
          label={`${label} time`}
          icon={Clock3}
          variant="secondary"
          onPress={onTime}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  flex: { flex: 1 },
  header: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  kicker: {
    fontFamily: fonts.mono,
    fontSize: 11,
    color: colors.green,
    fontWeight: "700",
  },
  title: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 22,
    fontWeight: "700",
  },
  scroll: { padding: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.xl },
  intro: { color: colors.inkMuted, fontSize: 14, lineHeight: 21 },
  section: { gap: spacing.md },
  locationList: { borderTopWidth: 1, borderTopColor: colors.line },
  locationRow: {
    minHeight: 66,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    paddingVertical: spacing.md,
  },
  pressed: { opacity: 0.65 },
  radioSelected: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.green,
    alignItems: "center",
    justifyContent: "center",
  },
  locationCopy: { flex: 1, gap: 2 },
  locationNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  locationName: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "800",
  },
  locationAddress: { color: colors.inkMuted, fontSize: 12, lineHeight: 17 },
  timeControl: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 6,
    padding: spacing.lg,
    gap: spacing.md,
  },
  timeHeading: { gap: 3 },
  timeLabel: {
    color: colors.inkMuted,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "700",
  },
  timeValue: {
    color: colors.ink,
    fontFamily: fonts.mono,
    fontSize: 14,
    lineHeight: 20,
  },
  timeActions: { flexDirection: "row", gap: spacing.sm },
  pickerWrap: {
    backgroundColor: colors.surface,
    borderRadius: 6,
    overflow: "hidden",
  },
  characterCount: {
    color: colors.inkMuted,
    fontSize: 11,
    textAlign: "right",
    marginTop: -18,
  },
});

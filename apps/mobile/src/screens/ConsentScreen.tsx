import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  Bell,
  Check,
  LocateFixed,
  MapPin,
  ShieldCheck,
} from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { BrandMark, Button, InlineNotice } from "../components/ui";
import { useApp } from "../context/AppContext";
import { colors, fonts, spacing } from "../theme";

export function ConsentScreen() {
  const { bootstrap, completeConsent } = useApp();
  const [accepted, setAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!bootstrap) return null;

  const continueSetup = async () => {
    if (!accepted) return;
    setLoading(true);
    setError(null);
    try {
      await completeConsent();
    } catch (value) {
      setError(
        value instanceof Error
          ? value.message
          : "Permissions could not be requested.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <BrandMark compact />
        <View style={styles.heading}>
          <Text style={styles.step}>SETUP 1 OF 1</Text>
          <Text style={styles.title}>Location, with clear limits.</Text>
          <Text style={styles.subtitle}>
            {bootstrap.policy.companyName} uses Fieldmark to record arrival and
            departure at your assigned workplaces.
          </Text>
        </View>

        <View style={styles.facts}>
          <Fact
            icon={LocateFixed}
            title="Boundary events only"
            body="Fieldmark stores a location fix when an assigned geofence is entered or exited."
          />
          <Fact
            icon={ShieldCheck}
            title="No continuous trail"
            body="The app does not store a route or a history of your movement."
          />
          <Fact
            icon={MapPin}
            title="Background access"
            body="Always-on permission lets the phone detect workplace boundaries while the app is closed."
          />
          <Fact
            icon={Bell}
            title="Immediate confirmation"
            body="A local notification confirms each accepted check-in or check-out."
          />
        </View>

        {error ? (
          <InlineNotice
            tone="danger"
            title="Setup did not finish"
            body={error}
          />
        ) : null}

        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: accepted }}
          onPress={() => setAccepted((value) => !value)}
          style={({ pressed }) => [
            styles.consentRow,
            pressed && styles.pressed,
          ]}
        >
          <View style={[styles.checkbox, accepted && styles.checkboxChecked]}>
            {accepted ? (
              <Check size={16} color={colors.white} strokeWidth={3} />
            ) : null}
          </View>
          <Text style={styles.consentText}>
            I understand how Fieldmark uses location for attendance and consent
            to boundary monitoring at assigned workplaces.
          </Text>
        </Pressable>

        <Button
          label="Allow and continue"
          disabled={!accepted}
          loading={loading}
          onPress={() => void continueSetup()}
        />
        <Text style={styles.permissionNote}>
          Your phone will ask for foreground location, background location, and
          notification permission separately. You can change them later in
          system settings.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Fact({
  icon: Icon,
  title,
  body,
}: {
  icon: typeof LocateFixed;
  title: string;
  body: string;
}) {
  return (
    <View style={styles.fact}>
      <View style={styles.factIcon}>
        <Icon color={colors.green} size={21} strokeWidth={2} />
      </View>
      <View style={styles.factCopy}>
        <Text style={styles.factTitle}>{title}</Text>
        <Text style={styles.factBody}>{body}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  scroll: { padding: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.xl },
  heading: { gap: spacing.sm, marginTop: spacing.lg },
  step: {
    fontFamily: fonts.mono,
    color: colors.green,
    fontSize: 12,
    fontWeight: "700",
  },
  title: {
    color: colors.ink,
    fontFamily: fonts.display,
    fontSize: 32,
    lineHeight: 39,
    fontWeight: "700",
    letterSpacing: 0,
  },
  subtitle: { color: colors.inkMuted, fontSize: 15, lineHeight: 22 },
  facts: { borderTopWidth: 1, borderTopColor: colors.line },
  fact: {
    flexDirection: "row",
    gap: spacing.md,
    paddingVertical: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  factIcon: { width: 32, paddingTop: 1 },
  factCopy: { flex: 1, gap: 3 },
  factTitle: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "800",
  },
  factBody: { color: colors.inkMuted, fontSize: 13, lineHeight: 19 },
  consentRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    padding: spacing.lg,
    borderRadius: 6,
  },
  pressed: { opacity: 0.72 },
  checkbox: {
    width: 24,
    height: 24,
    borderWidth: 2,
    borderColor: colors.lineStrong,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxChecked: { backgroundColor: colors.green, borderColor: colors.green },
  consentText: { flex: 1, color: colors.ink, fontSize: 14, lineHeight: 20 },
  permissionNote: {
    color: colors.inkMuted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
  },
});

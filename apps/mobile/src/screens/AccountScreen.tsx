import * as Notifications from "expo-notifications";
import { useEffect, useState } from "react";
import {
  Alert,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  Bell,
  Building2,
  Clock3,
  ExternalLink,
  LocateFixed,
  LogOut,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  Button,
  EmptyState,
  InlineNotice,
  SectionHeading,
  StatusPill,
} from "../components/ui";
import { useApp } from "../context/AppContext";
import { formatRelative } from "../lib/format";
import { colors, fonts, spacing } from "../theme";
import { notificationsAllowed } from "../services/notifications";

export function AccountScreen() {
  const {
    bootstrap,
    localTrackability,
    queuedEventCount,
    requestPermissions,
    signOut,
    refreshing,
    refresh,
  } = useApp();
  const [notificationsGranted, setNotificationsGranted] = useState<
    boolean | null
  >(null);
  const [permissionLoading, setPermissionLoading] = useState(false);

  useEffect(() => {
    void Notifications.getPermissionsAsync().then((value) =>
      setNotificationsGranted(notificationsAllowed(value)),
    );
  }, []);

  if (!bootstrap) return null;

  const reviewPermissions = async () => {
    setPermissionLoading(true);
    try {
      await requestPermissions();
      const notifications = await Notifications.getPermissionsAsync();
      setNotificationsGranted(notificationsAllowed(notifications));
    } finally {
      setPermissionLoading(false);
    }
  };

  const confirmSignOut = () => {
    const message =
      queuedEventCount > 0
        ? `${queuedEventCount} attendance event${queuedEventCount === 1 ? " is" : "s are"} still stored for this account. It will remain isolated on this phone until this account signs in and reconnects.`
        : "Background workplace monitoring will stop on this phone.";
    Alert.alert("Sign out of Fieldmark?", message, [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => void signOut() },
    ]);
  };

  const permissionOk = localTrackability?.state === "trackable";

  return (
    <SafeAreaView edges={["top"]} style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <View>
            <Text style={styles.kicker}>EMPLOYEE ACCOUNT</Text>
            <Text style={styles.title}>Account</Text>
          </View>
          <StatusPill
            label={bootstrap.user.status.toUpperCase()}
            tone="positive"
          />
        </View>

        <View style={styles.identity}>
          <View style={styles.initial}>
            <Text style={styles.initialText}>
              {bootstrap.user.name.trim().charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={styles.identityCopy}>
            <Text style={styles.name}>{bootstrap.user.name}</Text>
            <Text style={styles.email}>{bootstrap.user.email}</Text>
            {bootstrap.user.phone ? (
              <Text style={styles.email}>{bootstrap.user.phone}</Text>
            ) : null}
          </View>
        </View>

        {localTrackability && !permissionOk ? (
          <InlineNotice
            tone={
              localTrackability.state === "permission_denied"
                ? "danger"
                : "warning"
            }
            title="Attendance monitoring needs attention"
            body={localTrackability.message}
          />
        ) : null}

        <View style={styles.section}>
          <SectionHeading
            title="Phone status"
            detail={`Last heartbeat ${formatRelative(bootstrap.trackability?.lastHeartbeatAt ?? null)}`}
          />
          <View style={styles.rows}>
            <InfoRow
              icon={LocateFixed}
              label="Background location"
              value={
                localTrackability?.backgroundGranted ? "Allowed" : "Not allowed"
              }
              ok={localTrackability?.backgroundGranted === true}
            />
            <InfoRow
              icon={Smartphone}
              label="Location services"
              value={localTrackability?.servicesEnabled ? "On" : "Off"}
              ok={localTrackability?.servicesEnabled === true}
            />
            <InfoRow
              icon={Bell}
              label="Confirmations"
              value={
                notificationsGranted === null
                  ? "Checking"
                  : notificationsGranted
                    ? "Allowed"
                    : "Not allowed"
              }
              ok={notificationsGranted === true}
            />
            <InfoRow
              icon={RefreshCw}
              label="Pending sync"
              value={
                queuedEventCount === 0
                  ? "Up to date"
                  : `${queuedEventCount} queued`
              }
              ok={queuedEventCount === 0}
            />
          </View>
          <View style={styles.actionRow}>
            <Button
              label="Review permissions"
              variant="secondary"
              icon={ExternalLink}
              loading={permissionLoading}
              onPress={() => void reviewPermissions()}
            />
            <Button
              label="System settings"
              variant="text"
              onPress={() => void Linking.openSettings()}
            />
          </View>
        </View>

        <View style={styles.privacyBand}>
          <ShieldCheck size={24} color={colors.green} />
          <View style={styles.privacyCopy}>
            <Text style={styles.privacyTitle}>Your location privacy</Text>
            <Text style={styles.privacyBody}>
              Fieldmark stores entry and exit events at assigned workplaces. It
              does not store a continuous route or movement history.
            </Text>
          </View>
        </View>

        <View style={styles.section}>
          <SectionHeading
            title="Assigned workplaces"
            detail={`${bootstrap.locations.filter((location) => location.isActive).length} active`}
          />
          <View style={styles.locations}>
            {bootstrap.locations.length === 0 ? (
              <EmptyState
                title="No workplaces assigned"
                body="An admin must assign a workplace before automatic attendance can start."
              />
            ) : (
              bootstrap.locations.map((location) => (
                <View key={location.id} style={styles.locationCard}>
                  <MapPin
                    size={19}
                    color={location.isActive ? colors.green : colors.inkMuted}
                  />
                  <View style={styles.locationCopy}>
                    <View style={styles.locationTitleRow}>
                      <Text style={styles.locationName}>{location.name}</Text>
                      <StatusPill
                        label={location.isActive ? "Active" : "Inactive"}
                        tone={location.isActive ? "positive" : "neutral"}
                      />
                    </View>
                    <Text style={styles.locationAddress}>
                      {location.address}
                    </Text>
                    <Text style={styles.locationRadius}>
                      {location.radiusM} m boundary
                    </Text>
                  </View>
                </View>
              ))
            )}
          </View>
        </View>

        <View style={styles.section}>
          <SectionHeading
            title="Work policy"
            detail={bootstrap.policy.timezone}
          />
          <View style={styles.rows}>
            <InfoRow
              icon={Building2}
              label="Company"
              value={bootstrap.policy.companyName}
              ok
              showTone={false}
            />
            <InfoRow
              icon={Clock3}
              label="Scheduled shift"
              value={`${bootstrap.policy.shiftStart}-${bootstrap.policy.shiftEnd}`}
              ok
              showTone={false}
            />
            <InfoRow
              icon={Clock3}
              label="Unpaid break"
              value={`${bootstrap.policy.breakStart}-${bootstrap.policy.breakEnd}`}
              ok
              showTone={false}
            />
          </View>
        </View>

        <View style={styles.footerActions}>
          <Button
            label="Refresh account"
            icon={RefreshCw}
            variant="secondary"
            loading={refreshing}
            onPress={() => void refresh()}
          />
          <Button
            label="Sign out"
            icon={LogOut}
            variant="danger"
            onPress={confirmSignOut}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function InfoRow({
  icon: Icon,
  label,
  value,
  ok,
  showTone = true,
}: {
  icon: typeof Bell;
  label: string;
  value: string;
  ok: boolean;
  showTone?: boolean;
}) {
  return (
    <View style={styles.infoRow}>
      <Icon size={19} color={colors.inkMuted} />
      <Text style={styles.infoLabel}>{label}</Text>
      {showTone ? (
        <StatusPill label={value} tone={ok ? "positive" : "warning"} />
      ) : (
        <Text style={styles.infoValue} numberOfLines={2}>
          {value}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  scroll: { paddingBottom: 120 },
  header: {
    padding: spacing.xl,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  kicker: {
    fontFamily: fonts.mono,
    color: colors.green,
    fontSize: 11,
    fontWeight: "700",
  },
  title: {
    color: colors.ink,
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 37,
    fontWeight: "700",
    letterSpacing: 0,
  },
  identity: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
  },
  initial: {
    width: 58,
    height: 58,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
  },
  initialText: {
    color: colors.white,
    fontFamily: fonts.display,
    fontSize: 24,
    fontWeight: "700",
  },
  identityCopy: { flex: 1, gap: 2 },
  name: { color: colors.ink, fontSize: 18, lineHeight: 24, fontWeight: "800" },
  email: { color: colors.inkMuted, fontSize: 13, lineHeight: 18 },
  section: { padding: spacing.xl, gap: spacing.lg },
  rows: { borderTopWidth: 1, borderTopColor: colors.line },
  infoRow: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    paddingVertical: spacing.sm,
  },
  infoLabel: {
    flex: 1,
    color: colors.ink,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "700",
  },
  infoValue: {
    maxWidth: "50%",
    color: colors.inkMuted,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "right",
  },
  actionRow: { gap: spacing.sm },
  privacyBand: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    backgroundColor: colors.greenSoft,
    borderLeftWidth: 6,
    borderLeftColor: colors.green,
    flexDirection: "row",
    gap: spacing.md,
  },
  privacyCopy: { flex: 1, gap: 3 },
  privacyTitle: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "800",
  },
  privacyBody: { color: colors.inkMuted, fontSize: 13, lineHeight: 19 },
  locations: { gap: spacing.md },
  locationCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 6,
    padding: spacing.lg,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  locationCopy: { flex: 1, gap: 4 },
  locationTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  locationName: {
    flex: 1,
    color: colors.ink,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "800",
  },
  locationAddress: { color: colors.inkMuted, fontSize: 12, lineHeight: 18 },
  locationRadius: {
    color: colors.blue,
    fontFamily: fonts.mono,
    fontSize: 11,
    lineHeight: 16,
  },
  footerActions: { padding: spacing.xl, gap: spacing.md },
});

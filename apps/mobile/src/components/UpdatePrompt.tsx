import * as Application from "expo-application";
import * as Updates from "expo-updates";
import { Download, RefreshCw } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, Modal, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { getMobileRelease } from "../lib/api";
import { colors, fonts, spacing } from "../theme";
import { BrandMark, Button, InlineNotice } from "./ui";

type AvailableUpdate =
  | {
      kind: "binary";
      version: string;
      buildNumber: number;
      downloadUrl: string;
      required: boolean;
      releaseNotes: string;
    }
  | { kind: "ota" };

function currentBuildNumber(): number {
  const value = Number(Application.nativeBuildVersion ?? 0);
  return Number.isFinite(value) ? value : 0;
}

export function UpdatePrompt() {
  const [available, setAvailable] = useState<AvailableUpdate | null>(null);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checkingRef = useRef(false);
  const dismissedBuildRef = useRef<number | null>(null);
  const dismissedOtaRef = useRef(false);

  const checkForUpdates = useCallback(async () => {
    if (checkingRef.current || updating) return;
    checkingRef.current = true;
    try {
      const [releaseResult, otaResult] = await Promise.allSettled([
        getMobileRelease(),
        Updates.isEnabled && !__DEV__
          ? Updates.checkForUpdateAsync()
          : Promise.resolve({ isAvailable: false } as const),
      ]);
      const release =
        releaseResult.status === "fulfilled" ? releaseResult.value : null;
      if (
        release?.downloadUrl &&
        release.buildNumber > currentBuildNumber() &&
        dismissedBuildRef.current !== release.buildNumber
      ) {
        setAvailable({
          kind: "binary",
          version: release.version,
          buildNumber: release.buildNumber,
          downloadUrl: release.downloadUrl,
          required: true,
          releaseNotes: release.releaseNotes,
        });
        setError(null);
        return;
      }
      if (
        otaResult.status === "fulfilled" &&
        otaResult.value.isAvailable &&
        !dismissedOtaRef.current
      ) {
        setAvailable({ kind: "ota" });
        setError(null);
      }
    } finally {
      checkingRef.current = false;
    }
  }, [updating]);

  useEffect(() => {
    void checkForUpdates();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void checkForUpdates();
    });
    return () => subscription.remove();
  }, [checkForUpdates]);

  const install = async () => {
    if (!available) return;
    setUpdating(true);
    setError(null);
    try {
      if (available.kind === "binary") {
        const supported = await Linking.canOpenURL(available.downloadUrl);
        if (!supported) throw new Error("The APK download link is not valid.");
        await Linking.openURL(available.downloadUrl);
        return;
      }
      await Updates.fetchUpdateAsync();
      await Updates.reloadAsync();
    } catch (value) {
      setError(
        value instanceof Error
          ? value.message
          : "The update could not be installed. Try again.",
      );
    } finally {
      setUpdating(false);
    }
  };

  const dismiss = () => {
    if (!available) return;
    if (available.kind === "binary") {
      if (available.required) return;
      dismissedBuildRef.current = available.buildNumber;
    } else {
      dismissedOtaRef.current = true;
    }
    setAvailable(null);
    setError(null);
  };

  if (!available) return null;
  const binary = available.kind === "binary" ? available : null;
  return (
    <Modal
      visible
      animationType="fade"
      transparent
      statusBarTranslucent
      onRequestClose={binary?.required ? undefined : dismiss}
    >
      <SafeAreaView style={styles.overlay}>
        <View style={styles.card}>
          <BrandMark compact />
          <View style={styles.iconWrap}>
            {binary ? (
              <Download size={27} color={colors.green} />
            ) : (
              <RefreshCw size={27} color={colors.green} />
            )}
          </View>
          <Text style={styles.title}>Update available</Text>
          <Text style={styles.body}>
            {binary
              ? `Fieldmark ${binary.version} is ready. Update now to continue with the latest attendance features.`
              : "A new Fieldmark update is ready. It will download securely and restart the app."}
          </Text>
          {binary?.releaseNotes ? (
            <View style={styles.notes}>
              <Text style={styles.notesLabel}>WHAT’S NEW</Text>
              <Text style={styles.notesText}>{binary.releaseNotes}</Text>
            </View>
          ) : null}
          {error ? (
            <InlineNotice tone="danger" title="Update failed" body={error} />
          ) : null}
          <View style={styles.actions}>
            <Button
              label={binary ? "Download update" : "Update and restart"}
              loading={updating}
              onPress={() => void install()}
            />
            {!binary?.required ? (
              <Button label="Later" variant="text" onPress={dismiss} />
            ) : null}
          </View>
          {binary ? (
            <Text style={styles.footnote}>
              Android will ask you to confirm installation. Your Fieldmark data
              and login will remain on this phone.
            </Text>
          ) : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "center",
    padding: spacing.lg,
    backgroundColor: "rgba(16, 31, 26, 0.72)",
  },
  card: {
    borderRadius: 22,
    padding: spacing.xl,
    gap: spacing.md,
    backgroundColor: colors.paper,
  },
  iconWrap: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.greenSoft,
    marginTop: spacing.sm,
  },
  title: { color: colors.ink, fontFamily: fonts.display, fontSize: 25 },
  body: { color: colors.inkMuted, fontSize: 15, lineHeight: 22 },
  notes: {
    borderRadius: 14,
    padding: spacing.md,
    gap: spacing.xs,
    backgroundColor: colors.surface,
  },
  notesLabel: {
    color: colors.green,
    fontFamily: fonts.display,
    fontSize: 10,
    letterSpacing: 1.1,
  },
  notesText: { color: colors.ink, fontSize: 14, lineHeight: 20 },
  actions: { gap: spacing.xs, marginTop: spacing.sm },
  footnote: {
    color: colors.inkMuted,
    fontSize: 11,
    lineHeight: 16,
    textAlign: "center",
  },
});

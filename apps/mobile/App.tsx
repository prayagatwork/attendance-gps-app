import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { BrandMark } from "./src/components/ui";
import { UpdatePrompt } from "./src/components/UpdatePrompt";
import { AppProvider, useApp } from "./src/context/AppContext";
import { MainTabs } from "./src/navigation/MainTabs";
import { ConsentScreen } from "./src/screens/ConsentScreen";
import { LoginScreen } from "./src/screens/LoginScreen";
import { colors, spacing } from "./src/theme";

function AppContent() {
  const { phase, consentRequired, dataError, isOnline } = useApp();

  if (phase === "booting") {
    return (
      <View
        style={styles.loading}
        accessibilityRole="progressbar"
        accessibilityLabel="Opening Fieldmark"
      >
        <BrandMark />
        <ActivityIndicator color={colors.green} />
        <Text style={styles.loadingText}>
          {!isOnline
            ? "Waiting for a connection"
            : dataError
              ? "Restoring your signed-in session"
              : "Opening your attendance record"}
        </Text>
      </View>
    );
  }
  if (phase === "signed_out") return <LoginScreen />;
  if (consentRequired) return <ConsentScreen />;
  return <MainTabs />;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <AppProvider>
        <AppContent />
        <UpdatePrompt />
      </AppProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    backgroundColor: colors.paper,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.lg,
    padding: spacing.xl,
  },
  loadingText: { color: colors.inkMuted, fontSize: 13, lineHeight: 18 },
});

import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { LogIn } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { API_CONFIGURATION_ERROR } from "../config";
import { useApp } from "../context/AppContext";
import { colors, fonts, spacing } from "../theme";
import { BrandMark, Button, Field, InlineNotice } from "../components/ui";

export function LoginScreen() {
  const { login, dataError } = useApp();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(dataError);

  const submit = async () => {
    if (!email.trim() || !password) {
      setError("Enter your company email and password.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await login(email, password);
    } catch (value) {
      setError(
        value instanceof Error ? value.message : "Sign-in failed. Try again.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          bounces={false}
        >
          <BrandMark />
          <View style={styles.headingWrap}>
            <View style={styles.rule} />
            <Text style={styles.kicker}>EMPLOYEE ACCESS</Text>
            <Text style={styles.title}>Start with your company account.</Text>
            <Text style={styles.subtitle}>
              Sign in to view today's attendance and workplace status.
            </Text>
          </View>

          <View style={styles.form}>
            {API_CONFIGURATION_ERROR ? (
              <InlineNotice
                tone="danger"
                title="App is not configured"
                body="Set EXPO_PUBLIC_API_URL and rebuild the development client."
              />
            ) : null}
            {error ? (
              <InlineNotice tone="danger" title="Sign-in failed" body={error} />
            ) : null}
            <Field
              label="Company email"
              value={email}
              onChangeText={setEmail}
              placeholder="name@company.com"
              keyboardType="email-address"
              textContentType="username"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
              editable={!loading}
            />
            <Field
              label="Password"
              value={password}
              onChangeText={setPassword}
              placeholder="Enter password"
              secureTextEntry
              textContentType="password"
              autoCapitalize="none"
              returnKeyType="go"
              onSubmitEditing={() => void submit()}
              editable={!loading}
            />
            <Button
              label="Sign in"
              icon={LogIn}
              loading={loading}
              disabled={Boolean(API_CONFIGURATION_ERROR)}
              onPress={() => void submit()}
            />
          </View>

          <Text style={styles.footer}>Fieldmark | Workforce attendance</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  flex: { flex: 1 },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xl,
  },
  headingWrap: { marginTop: 76, gap: spacing.md },
  rule: { width: 42, height: 5, backgroundColor: colors.green },
  kicker: {
    fontFamily: fonts.mono,
    color: colors.green,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "700",
    letterSpacing: 0,
  },
  title: {
    maxWidth: 370,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 34,
    lineHeight: 41,
    fontWeight: "700",
    letterSpacing: 0,
  },
  subtitle: {
    color: colors.inkMuted,
    fontSize: 15,
    lineHeight: 22,
    maxWidth: 340,
  },
  form: { marginTop: spacing.xxl, gap: spacing.lg },
  footer: {
    marginTop: "auto",
    paddingTop: spacing.xxxl,
    color: colors.inkMuted,
    fontSize: 12,
    lineHeight: 17,
  },
});

import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from "react-native";
import type { LucideIcon } from "lucide-react-native";
import {
  AlertCircle,
  CheckCircle2,
  Inbox,
  RefreshCw,
} from "lucide-react-native";

import { colors, fonts, spacing } from "../theme";

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <View style={styles.brandRow} accessibilityLabel="Fieldmark">
      <View style={[styles.brandGlyph, compact && styles.brandGlyphCompact]}>
        <View style={styles.brandGlyphFill} />
      </View>
      <Text style={[styles.brandText, compact && styles.brandTextCompact]}>
        FIELDMARK
      </Text>
    </View>
  );
}

export function Button({
  label,
  onPress,
  icon: Icon,
  variant = "primary",
  disabled = false,
  loading = false,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  icon?: LucideIcon;
  variant?: "primary" | "secondary" | "danger" | "text";
  disabled?: boolean;
  loading?: boolean;
  accessibilityHint?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        styles[`button_${variant}`],
        (disabled || loading) && styles.buttonDisabled,
        pressed && styles.buttonPressed,
      ]}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={
            variant === "primary" || variant === "danger"
              ? colors.white
              : colors.ink
          }
        />
      ) : Icon ? (
        <Icon
          size={18}
          strokeWidth={2.2}
          color={
            variant === "primary" || variant === "danger"
              ? colors.white
              : colors.ink
          }
        />
      ) : null}
      <Text
        style={[
          styles.buttonLabel,
          (variant === "primary" || variant === "danger") &&
            styles.buttonLabelInverse,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function IconButton({
  label,
  onPress,
  icon: Icon,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  icon: LucideIcon;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [
        styles.iconButton,
        pressed && styles.iconButtonPressed,
        disabled && styles.buttonDisabled,
      ]}
    >
      <Icon color={colors.ink} size={21} strokeWidth={2} />
    </Pressable>
  );
}

export function Field({
  label,
  error,
  ...props
}: TextInputProps & { label: string; error?: string | null }) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        {...props}
        accessibilityLabel={label}
        placeholderTextColor={colors.inkMuted}
        selectionColor={colors.green}
        style={[
          styles.field,
          props.multiline && styles.fieldMultiline,
          error && styles.fieldError,
        ]}
      />
      {error ? <Text style={styles.fieldErrorText}>{error}</Text> : null}
    </View>
  );
}

export function SectionHeading({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <View style={styles.sectionHeading}>
      <View style={styles.sectionHeadingCopy}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {detail ? <Text style={styles.sectionDetail}>{detail}</Text> : null}
      </View>
      {action}
    </View>
  );
}

export function StatusPill({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "positive" | "warning" | "danger" | "info" | "neutral";
}) {
  return (
    <View style={[styles.pill, styles[`pill_${tone}`]]}>
      <Text style={[styles.pillText, styles[`pillText_${tone}`]]}>{label}</Text>
    </View>
  );
}

export function InlineNotice({
  title,
  body,
  tone = "warning",
  action,
}: {
  title: string;
  body: string;
  tone?: "warning" | "danger" | "info" | "positive";
  action?: ReactNode;
}) {
  const Icon = tone === "positive" ? CheckCircle2 : AlertCircle;
  return (
    <View
      accessible
      accessibilityRole="alert"
      style={[styles.notice, styles[`notice_${tone}`]]}
    >
      <Icon
        size={20}
        color={
          tone === "danger"
            ? colors.red
            : tone === "warning"
              ? colors.amber
              : colors.blue
        }
      />
      <View style={styles.noticeCopy}>
        <Text style={styles.noticeTitle}>{title}</Text>
        <Text style={styles.noticeBody}>{body}</Text>
        {action ? <View style={styles.noticeAction}>{action}</View> : null}
      </View>
    </View>
  );
}

export function LoadingState({ label = "Loading" }: { label?: string }) {
  return (
    <View
      style={styles.stateWrap}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
    >
      <ActivityIndicator color={colors.green} />
      <Text style={styles.stateTitle}>{label}</Text>
    </View>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <View style={styles.stateWrap} accessibilityRole="alert">
      <AlertCircle color={colors.red} size={26} />
      <Text style={styles.stateTitle}>Could not load this view</Text>
      <Text style={styles.stateBody}>{message}</Text>
      {onRetry ? (
        <Button
          label="Try again"
          onPress={onRetry}
          icon={RefreshCw}
          variant="secondary"
        />
      ) : null}
    </View>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.stateWrap}>
      <Inbox color={colors.inkMuted} size={27} />
      <Text style={styles.stateTitle}>{title}</Text>
      <Text style={styles.stateBody}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  brandRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandGlyph: {
    width: 18,
    height: 25,
    borderWidth: 2,
    borderColor: colors.ink,
    justifyContent: "flex-end",
    padding: 2,
  },
  brandGlyphCompact: { width: 15, height: 21 },
  brandGlyphFill: { height: "48%", backgroundColor: colors.green },
  brandText: {
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: "700",
    color: colors.ink,
    letterSpacing: 0,
  },
  brandTextCompact: { fontSize: 16 },
  button: {
    minHeight: 48,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    borderWidth: 1,
  },
  button_primary: { backgroundColor: colors.green, borderColor: colors.green },
  button_secondary: {
    backgroundColor: colors.surface,
    borderColor: colors.lineStrong,
  },
  button_danger: { backgroundColor: colors.red, borderColor: colors.red },
  button_text: {
    backgroundColor: "transparent",
    borderColor: "transparent",
    minHeight: 40,
  },
  buttonDisabled: { opacity: 0.48 },
  buttonPressed: { opacity: 0.75 },
  buttonLabel: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "700",
    color: colors.ink,
  },
  buttonLabelInverse: { color: colors.white },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
  },
  iconButtonPressed: { backgroundColor: colors.disabled },
  fieldWrap: { gap: 7 },
  fieldLabel: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "700",
    color: colors.ink,
  },
  field: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: 6,
    backgroundColor: colors.surface,
    color: colors.ink,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 22,
  },
  fieldMultiline: { minHeight: 112, textAlignVertical: "top" },
  fieldError: { borderColor: colors.red },
  fieldErrorText: { color: colors.red, fontSize: 12, lineHeight: 17 },
  sectionHeading: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  sectionHeadingCopy: { flex: 1, gap: 2 },
  sectionTitle: {
    fontFamily: fonts.display,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "700",
    color: colors.ink,
  },
  sectionDetail: { fontSize: 13, lineHeight: 18, color: colors.inkMuted },
  pill: {
    alignSelf: "flex-start",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  pill_positive: { backgroundColor: colors.greenSoft },
  pill_warning: { backgroundColor: colors.amberSoft },
  pill_danger: { backgroundColor: colors.redSoft },
  pill_info: { backgroundColor: colors.blueSoft },
  pill_neutral: { backgroundColor: colors.disabled },
  pillText: { fontSize: 11, lineHeight: 15, fontWeight: "800" },
  pillText_positive: { color: colors.green },
  pillText_warning: { color: colors.amber },
  pillText_danger: { color: colors.red },
  pillText_info: { color: colors.blue },
  pillText_neutral: { color: colors.inkMuted },
  notice: {
    flexDirection: "row",
    gap: spacing.md,
    padding: spacing.lg,
    borderLeftWidth: 4,
  },
  notice_warning: {
    backgroundColor: colors.amberSoft,
    borderLeftColor: colors.amber,
  },
  notice_danger: {
    backgroundColor: colors.redSoft,
    borderLeftColor: colors.red,
  },
  notice_info: {
    backgroundColor: colors.blueSoft,
    borderLeftColor: colors.blue,
  },
  notice_positive: {
    backgroundColor: colors.greenSoft,
    borderLeftColor: colors.green,
  },
  noticeCopy: { flex: 1, gap: 3 },
  noticeTitle: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "800",
  },
  noticeBody: { color: colors.inkMuted, fontSize: 13, lineHeight: 19 },
  noticeAction: { marginTop: spacing.sm, alignSelf: "flex-start" },
  stateWrap: {
    minHeight: 210,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    padding: spacing.xl,
  },
  stateTitle: {
    fontFamily: fonts.display,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "700",
    color: colors.ink,
    textAlign: "center",
  },
  stateBody: {
    color: colors.inkMuted,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    marginBottom: spacing.sm,
  },
});

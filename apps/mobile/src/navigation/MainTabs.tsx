import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  Clock3,
  CalendarOff,
  History,
  UserRound,
  type LucideIcon,
} from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useApp } from "../context/AppContext";
import { AccountScreen } from "../screens/AccountScreen";
import { HistoryScreen } from "../screens/HistoryScreen";
import { LeaveScreen } from "../screens/LeaveScreen";
import { TodayScreen } from "../screens/TodayScreen";
import { colors, spacing } from "../theme";

type Tab = "today" | "history" | "leave" | "account";

const tabs: Array<{ key: Tab; label: string; icon: LucideIcon }> = [
  { key: "today", label: "Today", icon: Clock3 },
  { key: "history", label: "History", icon: History },
  { key: "leave", label: "Leave", icon: CalendarOff },
  { key: "account", label: "Account", icon: UserRound },
];

export function MainTabs() {
  const [active, setActive] = useState<Tab>("today");
  const { localTrackability } = useApp();
  const hasWarning = Boolean(
    localTrackability && localTrackability.state !== "trackable",
  );

  return (
    <View style={styles.root}>
      <View style={styles.content}>
        {active === "today" ? <TodayScreen /> : null}
        {active === "history" ? <HistoryScreen /> : null}
        {active === "leave" ? <LeaveScreen /> : null}
        {active === "account" ? <AccountScreen /> : null}
      </View>
      <SafeAreaView edges={["bottom"]} style={styles.safeBar}>
        <View style={styles.bar} accessibilityRole="tablist">
          {tabs.map((tab) => {
            const selected = active === tab.key;
            const Icon = tab.icon;
            return (
              <Pressable
                key={tab.key}
                accessibilityRole="tab"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected }}
                onPress={() => setActive(tab.key)}
                style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
              >
                <View
                  style={[styles.iconWrap, selected && styles.iconWrapActive]}
                >
                  <Icon
                    size={21}
                    strokeWidth={selected ? 2.5 : 2}
                    color={selected ? colors.green : colors.inkMuted}
                  />
                  {tab.key === "account" && hasWarning ? (
                    <View style={styles.warningDot} />
                  ) : null}
                </View>
                <Text style={[styles.label, selected && styles.labelActive]}>
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.paper },
  content: { flex: 1 },
  safeBar: {
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  bar: { height: 64, flexDirection: "row", paddingHorizontal: spacing.sm },
  tab: { flex: 1, alignItems: "center", justifyContent: "center", gap: 4 },
  pressed: { opacity: 0.62 },
  iconWrap: {
    width: 38,
    height: 27,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  iconWrapActive: { borderBottomColor: colors.green },
  warningDot: {
    position: "absolute",
    right: 4,
    top: 0,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.amber,
  },
  label: {
    color: colors.inkMuted,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "600",
  },
  labelActive: { color: colors.green, fontWeight: "800" },
});

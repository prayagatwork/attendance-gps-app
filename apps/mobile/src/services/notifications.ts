import type {
  GeofenceEventResult,
  NotificationSchedule,
} from "@fieldmark/shared";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import {
  ATTENDANCE_NOTIFICATION_CHANNEL,
  REMINDER_NOTIFICATION_CHANNEL,
} from "../config";

export function notificationsAllowed(
  permission: Notifications.NotificationPermissionsStatus,
): boolean {
  return (
    permission.granted ||
    permission.ios?.status ===
      Notifications.IosAuthorizationStatus.PROVISIONAL ||
    permission.ios?.status === Notifications.IosAuthorizationStatus.EPHEMERAL
  );
}

Notifications.setNotificationHandler({
  handleNotification: async (notification) => ({
    shouldPlaySound:
      notification.request.content.data?.kind === "fieldmark_shared_reminder",
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export async function prepareNotifications(): Promise<void> {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(
      ATTENDANCE_NOTIFICATION_CHANNEL,
      {
        name: "Attendance confirmations",
        description: "Check-in and check-out confirmations from Fieldmark.",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 180, 100, 180],
        lightColor: "#006D4C",
        sound: null,
      },
    );
    await Notifications.setNotificationChannelAsync(
      REMINDER_NOTIFICATION_CHANNEL,
      {
        name: "Work reminders",
        description: "Scheduled reminders shared by your Fieldmark admin.",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 180],
        lightColor: "#006D4C",
        sound: "default",
      },
    );
  }
}

export async function syncScheduledReminders(
  schedules: NotificationSchedule[],
): Promise<void> {
  await prepareNotifications();
  const existing = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    existing
      .filter(
        (notification) =>
          notification.content.data?.kind === "fieldmark_shared_reminder",
      )
      .map((notification) =>
        Notifications.cancelScheduledNotificationAsync(
          notification.identifier,
        ).catch(() => undefined),
      ),
  );
  const permission = await Notifications.getPermissionsAsync();
  if (!notificationsAllowed(permission)) return;

  for (const schedule of schedules.filter((item) => item.isActive)) {
    const [hour = 0, minute = 0] = schedule.time.split(":").map(Number);
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "Fieldmark reminder",
        body: schedule.message,
        sound: "default",
        data: {
          kind: "fieldmark_shared_reminder",
          scheduleId: schedule.id,
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour,
        minute,
        channelId:
          Platform.OS === "android" ? REMINDER_NOTIFICATION_CHANNEL : undefined,
      },
    });
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  await prepareNotifications();
  const current = await Notifications.getPermissionsAsync();
  if (notificationsAllowed(current)) return true;
  const requested = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowBadge: false, allowSound: true },
  });
  return notificationsAllowed(requested);
}

export async function showAttendanceConfirmation(
  result: GeofenceEventResult,
): Promise<void> {
  if (
    !result.session ||
    !["opened", "closed", "transferred"].includes(result.outcome)
  ) {
    return;
  }
  const permission = await Notifications.getPermissionsAsync();
  if (!notificationsAllowed(permission)) return;

  const checkedIn =
    result.outcome === "opened" || result.outcome === "transferred";
  const title = checkedIn ? "Checked in" : "Checked out";
  const location = result.session.locationName;
  const body =
    result.outcome === "transferred"
      ? `Your previous session was closed and ${location} is now active.`
      : checkedIn
        ? `${location} is now recording your work session.`
        : `Your ${location} work session has been closed.`;

  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body,
      data: { sessionId: result.session.id, outcome: result.outcome },
    },
    trigger:
      Platform.OS === "android"
        ? { channelId: ATTENDANCE_NOTIFICATION_CHANNEL }
        : null,
  });
}

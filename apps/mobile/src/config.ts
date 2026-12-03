const configuredApiUrl = process.env.EXPO_PUBLIC_API_URL?.trim();

export const API_URL = configuredApiUrl?.replace(/\/$/, "") ?? "";

export const API_CONFIGURATION_ERROR = !API_URL
  ? "EXPO_PUBLIC_API_URL is not configured for this build."
  : !__DEV__ && !API_URL.startsWith("https://")
    ? "EXPO_PUBLIC_API_URL must use HTTPS in preview and production builds."
    : null;

export const GEOFENCE_TASK_NAME = "fieldmark-geofence-transition-v1";
export const HEARTBEAT_TASK_NAME = "fieldmark-location-heartbeat-v1";
export const ATTENDANCE_NOTIFICATION_CHANNEL = "attendance";
export const REMINDER_NOTIFICATION_CHANNEL = "reminders";

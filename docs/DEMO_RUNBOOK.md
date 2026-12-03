# Fieldmark Demo Runbook

## Live services

- Admin console: https://fieldmark-monitoring.vercel.app
- API health: https://fieldmark-monitoring.vercel.app/api/health
- Database: Neon PostgreSQL, Singapore region
- Android package: `com.fieldmark.employee`

## Demo accounts

| Role          | Email                   | Password            |
| ------------- | ----------------------- | ------------------- |
| Administrator | `admin@fieldmark.local` | `FieldmarkAdmin@26` |
| Employee      | `aisha@fieldmark.local` | `FieldmarkEmp@26`   |
| Employee      | `rahul@fieldmark.local` | `FieldmarkEmp@26`   |

These accounts contain synthetic demonstration data only. Rotate the passwords
before using the environment with real employee data.

## Install the Android app

- Open the [EAS install page](https://expo.dev/accounts/lawmanger/projects/fieldmark-employee/builds/889a83df-96c3-4acf-8976-aab8b5f2601d)
  on the employee device and choose **Install**, or scan its QR code.
- The downloaded APK is also available locally at
  `releases/Fieldmark-Employee-1.0.4.apk`.
- Its SHA-256 checksum is
  `204cb4d5646545d73836a4c7239a71e7b29aae43f209ea684b83813717e51d01`.
- If prompted, allow the browser or file-sharing app to install unknown apps,
  then open Fieldmark once after installation.

The EAS link expires on 4 August 2026. The local APK remains installable after
that date.

Version 1.0.4 uses the same signing key and a higher versionCode, so it updates
version 1.0.3 in place without clearing the employee login. The admin console and
app renew short-lived access automatically and remain signed in until explicit
logout, account disablement, a credential reset, app uninstall, or browser data
clearance.

## Venue setup

The seeded locations are in Bengaluru. Before demonstrating geofence entry at a
different venue:

1. Sign in to the admin console and open **Locations**.
2. Create a location centered on the demonstration venue with a radius of at
   least 50 metres.
3. Assign Aisha Mehta to that location from **People**.
4. Open the employee app, sign in as Aisha, and accept the attendance consent.
5. Enable **Precise location** and allow location while using the app. When
   Android opens app settings, select **Location > Allow all the time**, then
   return to Fieldmark.
6. Allow notifications. Open **Account > Review permissions** and confirm that
   Background location and Confirmations both show **Allowed**.
7. Open Android **Settings > Apps > Fieldmark > Battery** and select
   **Unrestricted**. Labels vary slightly between Android vendors.
8. Use the refresh icon on **Today**, or **Account > Refresh account**. Confirm
   that the venue appears under Assigned workplaces and that Phone status is
   ready.
9. Confirm Android shows the persistent **Fieldmark attendance active**
   notification while the signed-in employee has an assigned workplace.
10. Start outside the fence, cross into it, and remain inside. Allow several
    minutes for Android callback latency, the configured 60-second dwell, and
    network synchronization. Repeat in reverse to demonstrate checkout.

Android does not deliver geofence events after the user force-stops an app. Open
Fieldmark once after installation and do not force-stop it before the demo.

The seeded Aisha account starts with an open Fieldmark HQ session. The first
verified entry at the new venue will therefore appear as a transfer unless that
session is closed during preflight. Explain the transfer behavior or confirm that
the employee has no open session before presenting the entry as a clean check-in.
Reuse or remove temporary venues after repeated demonstrations so assignments do
not accumulate.

## Demo sequence

1. Show the admin Overview, live presence, exception, and trackability panels.
2. Install the signed preview APK and sign in as Aisha.
3. Review consent, grant location permissions, and verify assigned locations.
4. Cross the configured demo fence and wait for the attendance notification.
5. Refresh admin Overview and Attendance to show the new session.
6. In mobile **History**, choose a closed session, enter an end time after its
   start time and a reason of at least 10 characters, then send the correction.
7. In web **Corrections > Pending**, open that request and approve it.
8. Open web **Reports**, then use **Export CSV** and **Export PDF**.

Complete the physical-device checks in [NATIVE_ACCEPTANCE.md](NATIVE_ACCEPTANCE.md)
before presenting this as a production rollout rather than a demonstration.

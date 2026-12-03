# Native geofencing acceptance checks

Run these checks on physical iOS and Android devices using a development build.
Expo Go cannot validate background location behavior.

## Setup

- Configure the API URL with a host reachable from the device.
- Create two active locations at least several hundred meters apart and assign the
  test employee to both.
- Keep the configured radius at or above 50 m and the test dwell threshold short
  enough for a controlled test environment.
- Grant precise foreground and background location permission.

## Required cases

1. Enter location A and confirm exactly one check-in, local notification, open
   session, and audit entry.
2. Retry the queued event and confirm it is treated as a duplicate.
3. Exit location A and confirm a closed session with the original device times.
4. Enter location A, then enter location B without an exit callback; confirm an
   atomic transfer close/open pair.
5. Disable connectivity for an enter and exit, reconnect, and confirm ordered
   queue synchronization without duplicate sessions.
6. Revoke background permission and confirm the employee warning and admin
   not-trackable flag.
7. Disable location services and repeat the trackability check.
8. Leave a session open past cutoff and confirm `auto_closed` plus needs-review.
9. Remove an assignment during an open session and confirm its matching exit can
   still close the snapshotted session.
10. Test near a boundary for longer than the configured dwell threshold and verify
    that GPS jitter does not create repeated sessions.
11. On Android, confirm the **Fieldmark attendance active** notification appears,
    turn the screen off, and leave the phone stationary with Fieldmark in the
    background for longer than the configured stale threshold. Confirm the admin
    dashboard remains trackable and the heartbeat time continues to advance.
12. Swipe Fieldmark out of recent apps and repeat the background heartbeat check.
    Then sign out normally and confirm the persistent notification disappears and
    native monitoring stops.

## Platform limits

- iOS monitors at most 20 regions per app. The mobile app must reject or
  deterministically limit a larger assigned set.
- Android permits more regions but vendor power management can suppress callbacks.
- Force-stop behavior differs by platform and Android vendor. A stale heartbeat is
  a warning signal, not guaranteed proof that an app was force-stopped.
- Android does not run background work after a manual force-stop. Open Fieldmark
  once again before relying on automatic attendance.

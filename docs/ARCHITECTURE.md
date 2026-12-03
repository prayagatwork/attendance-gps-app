# Fieldmark architecture

Fieldmark is split into four npm workspaces:

- `apps/api`: authenticated REST API, attendance state machine, efficiency policy,
  reporting, and audit trail.
- `apps/web`: operations console for administrators.
- `apps/mobile`: Expo development-build app used by employees.
- `packages/shared`: TypeScript contracts shared across all three apps.

## Attendance event flow

1. The mobile app registers only the employee's assigned, active circular regions
   with the operating system.
2. A native boundary callback is stored in the device queue with a UUID and the
   original device timestamp.
3. The event is sent to the API when a connection is available. Retries reuse the
   same UUID.
4. The ingestion layer checks authentication, assignment, dwell time, timestamp,
   coordinates, and idempotency.
5. The attendance service performs the state transition and audit write in one
   transaction.
6. Current presence is always derived from open attendance sessions.

The system stores coordinates only on enter and exit events. It does not collect
or persist a continuous location trail.

## Session state rules

- `enter` with no open session opens a session.
- `exit` for the open session's location closes it.
- `enter` at another assigned location closes the previous session as a transfer
  and opens the new one atomically.
- A repeated event UUID is returned as a duplicate and cannot create another
  session.
- A missed exit is closed by the cutoff job and marked `auto_closed` for review.
- Approved corrections update or create a session only through the attendance
  service and recalculate efficiency.

## Efficiency policy

V1 uses this transparent formula:

```text
efficient seconds = session time intersecting the scheduled shift
                  - overlapping unpaid break time
                  - administrator-excluded seconds

efficiency percent = efficient seconds / scheduled shift seconds * 100
```

The timezone, shift, break, workdays, dwell threshold, cutoff mode, and optional
overtime cap are company settings. Instants are stored as UTC and calendar rules
are evaluated in the configured IANA timezone.

## Trust boundaries

- The mobile and web clients are untrusted API consumers. Role checks happen on
  every protected server route.
- Employees can read only their own sessions and correction requests.
- Attendance writes are centralized in the attendance service; controllers do
  not update session records directly.
- Production traffic must terminate over HTTPS and use a managed encrypted
  PostgreSQL database.

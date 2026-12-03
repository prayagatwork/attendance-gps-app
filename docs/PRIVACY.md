# Privacy and workplace compliance

Fieldmark is designed to record attendance events, not employee movement.

## Data collected

- Employee identity and assigned work locations.
- Enter and exit events with event-time coordinates, accuracy, and device time.
- Attendance sessions, correction requests, device permission/trackability state,
  and administrative audit entries.

Fieldmark does not store continuous GPS trails. The mobile consent screen must be
shown before background permission is requested, and an employee can review the
permission state from the Account screen.

## Employer responsibilities before rollout

1. Confirm the lawful basis for workplace location processing in every operating
   jurisdiction.
2. Publish an employee notice that identifies the employer, purposes, data fields,
   recipients, retention period, complaint route, and employee rights.
3. Set a documented retention schedule and deletion/export process.
4. Limit administrator access to staff who need attendance data for their role.
5. Confirm whether attendance metrics may be used for payroll or performance
   decisions and establish a correction/appeal process.
6. Review shift, break, holiday, overtime, and rounding rules with HR or counsel.

The included consent copy and policy defaults are product scaffolding, not legal
advice or a substitute for an employer-specific notice.

## Platform disclosure

Background geofencing is controlled by iOS and Android. If permission is revoked,
location services are disabled, or the operating system stops the app, events may
not arrive. Fieldmark surfaces trackability state and a manual correction workflow;
it must not represent missing device telemetry as proof of absence.

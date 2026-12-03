# Fieldmark

Fieldmark is a geofenced attendance and workforce-efficiency product with three
usable surfaces:

- a React operations console for administrators;
- an Expo React Native app for employees;
- an authenticated TypeScript API backed by PostgreSQL.

## Live demonstration

The hosted demonstration is available at
[fieldmark-monitoring.vercel.app](https://fieldmark-monitoring.vercel.app). Its
API is backed by a persistent Neon PostgreSQL database in Singapore; the admin
console and API share one HTTPS origin.

Use the [demo runbook](docs/DEMO_RUNBOOK.md) for accounts, venue setup, Android
permissions, and the complete presentation sequence. The environment contains
synthetic data only. The signed Android APK and checksum are documented in
[releases/README.md](releases/README.md).

Local development uses PGlite, a persistent embedded PostgreSQL build, so the web
product starts without Docker, a cloud account, or a paid map key. Production can
use any standard PostgreSQL service through `DATABASE_URL`.

## Start locally

Use Node 22.13 or newer in the Node 22 LTS line. Node 24.3 or newer is also
supported. Node 23 is outside the supported engine range of the current React
Native and Vitest toolchain.

```bash
nvm use
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The API health endpoint is
[http://localhost:4000/api/health](http://localhost:4000/api/health).

The first API start runs migrations and creates a persistent database under
`apps/api/.data/fieldmark` with useful attendance, exception, and audit data.

| Surface         | Email                   | Password       |
| --------------- | ----------------------- | -------------- |
| Admin web       | `admin@fieldmark.local` | `Admin@123`    |
| Employee mobile | `aisha@fieldmark.local` | `Employee@123` |
| Employee mobile | `rahul@fieldmark.local` | `Employee@123` |

These credentials are development defaults. Change them before sharing an
environment.

### Useful commands

```bash
npm run dev             # API and admin web
npm run dev:api         # API only
npm run dev:web         # admin web only
npm run dev:mobile      # Expo development-build bundler
npm run typecheck       # all workspaces
npm test                # API business-logic and RBAC tests
npm run build           # shared package, API, and production web bundle
npm run build:vercel    # API function plus admin assets for Vercel
```

## Employee mobile app

Background geofencing requires an Expo development build. It does not work in
Expo Go.

1. Create `apps/mobile/.env` from `apps/mobile/.env.example`.
2. Set `EXPO_PUBLIC_API_URL` to an API address reachable from the device. Use the
   Mac's LAN address for a physical phone, not `127.0.0.1`.
3. Start the API with `npm run dev:api`.
4. Build and install the native client once with `npm run ios -w @fieldmark/mobile`
   or `npm run android -w @fieldmark/mobile`.
5. Start Metro with `npm run dev:mobile`.

Full Xcode and an Apple signing setup are required for iOS. Android needs the SDK,
an emulator or device, and `adb`. EAS profiles are included in
`apps/mobile/eas.json` for remote development, preview, and production builds.

The onboarding flow requests foreground permission first, explains the workplace
attendance purpose, then requests background permission. Native regions are
registered only for the signed-in employee's assigned locations. Event-time fixes
are queued offline with stable idempotency keys and synchronized in order.

See [native acceptance checks](docs/NATIVE_ACCEPTANCE.md) before a workforce
rollout.

### Employee app updates

The signed employee app checks for updates whenever it launches or returns to
the foreground. Two release paths are supported:

- For JavaScript, UI, and asset-only changes, publish an EAS Update with
  `npx eas update --channel production --message "Describe the change"`. The
  employee sees an in-app prompt, downloads the update, and Fieldmark restarts.
- For native dependency, permission, Expo SDK, or `app.json` changes, create a
  new signed preview APK with
  `npx eas build --platform android --profile preview`. Host that APK at a
  durable HTTPS URL, then publish its version, Android build number, URL, and
  release notes through the authenticated mobile-release deployment endpoint.
  Binary releases are mandatory by policy and are intentionally not editable in
  the business-facing admin panel. The employee can open the APK download
  directly from the in-app prompt without scanning a QR code. Android still
  requires installation confirmation.

The APK must use the same Android package and signing key as the installed app.
Increment the app version whenever native code changes so EAS runtime-version
compatibility prevents an incompatible over-the-air update.

Admin → Settings also manages shared daily employee reminders. The default is a
09:00 reminder to open Fieldmark before the office day begins. Multiple active
time/message schedules can be added; phones refresh their local schedules when
they launch or sync, and the reminders still fire while the app is closed.

## Attendance policy

The seeded policy is visible and editable in the Settings screen:

- timezone: `Asia/Kolkata`;
- shift: 09:00-18:00;
- unpaid break: 13:00-14:00;
- active workdays: Monday-Friday;
- geofence dwell: 60 seconds;
- minimum/default radius: 50 m / 120 m;
- missed checkout cutoff: shift end.

V1 calculates:

```text
efficient seconds = session time intersecting the scheduled shift
                  - overlapping unpaid break time
                  - administrator-excluded seconds

efficiency percent = efficient seconds / scheduled shift seconds * 100
```

The optional overtime cap is applied after the raw percentage is calculated.
Change policy settings only after HR/payroll owners confirm their intended rules.

## Production configuration

Copy the relevant `.env.example` files into your secret/configuration system. At a
minimum:

```dotenv
NODE_ENV=production
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/fieldmark
JWT_SECRET=a-long-random-secret
CORS_ORIGINS=https://attendance.example.com
SEED_DEMO=false
```

The API applies SQL migrations during startup. Use a dedicated database role,
TLS-enabled PostgreSQL, encrypted backups, and a single migration-running instance
during rolling deployments. Run the compiled API with `npm run build` followed by
`npm start -w @fieldmark/api`.

Build the admin app with `VITE_API_BASE_URL` set to the public API prefix. Serve
`apps/web/dist` from a static host with SPA fallback to `index.html`. Use HTTPS for
both web and API traffic. For production map and geocoding traffic, configure a
provider and usage plan appropriate for the expected volume rather than relying on
the public OpenStreetMap/Nominatim demonstration endpoints.

Before release:

- replace demo credentials and signing identifiers;
- validate every geofence workflow on physical iOS and Android devices;
- configure database retention, backup, restore, and employee data export/deletion;
- review the employer notice and local workplace/location laws;
- run `npm audit` and review upstream Expo toolchain advisories;
- restrict admin access and monitor audit-log retention.

## System behavior

- All attendance mutations run through one transactional service and create audit
  entries.
- An enter at a different assigned location closes the previous session as a
  transfer and opens the new one atomically.
- Missed exits are auto-closed at the configured cutoff and flagged for review.
- Correction approvals recalculate efficiency; rejection never changes attendance.
- Planned leave requires at least 24 hours' notice. Same-day leave is an urgent
  exception with an explicit employee acknowledgement and a mandatory admin
  review note; neither type is granted until an admin approves it.
- Employee salary projections use the assigned monthly salary, scheduled working
  days, attendance efficiency, public holidays, and approved leave. Full-day
  leave deducts one daily rate and half-day leave deducts 50%.
- Monthly PDF and CSV exports include assigned income, working days, weekly off
  days, public holidays, approved leave, deductions, and final projected pay
  before the detailed attendance records.
- Live presence is derived from open sessions, not stored as separate truth.
- Employees can read only their own records; all admin routes enforce server-side
  role checks.
- Raw continuous movement is never stored. Only enter/exit event coordinates and
  accuracy are persisted.

Read the [architecture notes](docs/ARCHITECTURE.md) and
[privacy rollout checklist](docs/PRIVACY.md) for the operating model and remaining
employer decisions.

## Current v1 boundary

Circular geofences, employee/admin roles, and geofence-only verification are in
v1. Polygon fences, idle detection, team-lead visibility, biometric verification,
and continuous location tracking are intentionally not included. Background task
delivery remains subject to iOS, Android, and device-vendor power-management rules;
trackability warnings indicate telemetry health and are not proof of absence.
# attendance-gps-app

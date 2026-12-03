# Master Prompt — Geofenced Attendance & Efficiency Tracking App

## 1. Product Summary
Build a full-stack attendance tracking application for a company with a main office
and multiple field/site locations. Employees automatically get their **check-in**
time logged when they enter a geofenced area, and their **check-out** time logged
when they leave. Admins manage geofenced locations and view attendance + efficiency
reports for every employee across all locations.

## 2. User Roles

### 2.1 Employee (mobile app user)
- Logs in with company-issued credentials.
- App runs geofence monitoring in the background (with permission).
- On entering an approved geofence: auto-logs "IN" time + location name.
- On exiting the geofence: auto-logs "OUT" time.
- Can view their own attendance history and daily work duration.
- Can manually raise a correction request if geofencing failed (e.g., GPS drift,
  phone off) — goes to admin for approval.
- Gets a notification on check-in/check-out for confirmation.

### 2.2 Admin
- Manage (create/edit/delete) geofenced locations:
  - Location name, address, center lat/long, radius (meters), active/inactive.
  - Support arbitrary polygon geofences in addition to simple radius circles
    (optional v2 feature — start with circular radius for v1).
- Assign employees to one or more allowed locations (an employee may be permitted
  to check in from the main office AND specific site locations).
- View a live dashboard: who is currently checked in, where, since when.
- View/filter attendance logs by employee, date range, and location.
- Approve/reject manual correction requests from employees.
- View **efficiency metrics** per employee (see §4).
- Export attendance/efficiency reports (CSV/PDF) by date range.
- Manage employee accounts (invite, deactivate, reset credentials).

## 3. Core Functional Requirements

### 3.1 Geofencing
- Support multiple simultaneous active geofences (main office + N site locations).
- Use native geofencing APIs for battery efficiency:
  - iOS: Core Location `CLCircularRegion` monitoring.
  - Android: Geofencing API (Google Play Services `GeofencingClient`).
- Recommended radius: configurable per location, default 100–150m (GPS accuracy
  buffer), minimum enforced 50m.
- Debounce entry/exit events: require a location fix to persist for at least
  60–90 seconds inside/outside the boundary before logging, to avoid false
  triggers from GPS jitter near the edge.
- If a device has geofencing/location permission revoked or the app is force-
  closed, employee must be shown a persistent warning and admin must see them
  flagged as "not trackable" for that day.

### 3.2 Attendance Logic
- One "session" = one IN event + one OUT event at the same location on the same day.
- Support multiple sessions per day per employee (e.g., leaves for lunch, returns).
- If an employee enters a *different* allowed geofence before checking out of the
  first, auto-close the first session and start a new one at the new location
  (flag this as a location-transfer event, not two separate incomplete sessions).
- If the app never detects an exit (e.g., phone died), auto-close the session at
  a configurable cutoff (e.g., midnight or admin-defined shift end) and flag it
  "auto-closed — needs review."

### 3.3 Efficiency Calculation
Define **Efficient Work Time** as time spent inside an approved geofence during
defined working hours, excluding:
- Configurable break windows (e.g., lunch 1–2 PM) subtracted automatically.
- Time flagged as "idle" if the optional idle-detection feature is enabled
  (v2 — e.g., via periodic in-app activity ping).

Formula (v1, keep simple and transparent):
```
Efficient Time = Total time inside geofence during shift window
                 − configured unpaid break duration
                 − any admin-excluded/disputed segments
Efficiency % = (Efficient Time / Scheduled Shift Duration) × 100
```
Make this formula configurable per admin/company (some companies may want
different break rules per location or per employee).

### 3.4 Admin Panel — Geofence Configuration UI
- Map-based UI (Google Maps or Mapbox) to draw/edit geofence radius visually.
- List view of all locations with quick-edit and activate/deactivate toggle.
- Search address / drop pin / use current location to set a geofence center.
- Bulk-assign employees to a location.

### 3.5 Admin Panel — Reporting
- Table: Employee | Date | Location | In Time | Out Time | Duration | Efficiency %
  | Status (Normal / Auto-closed / Corrected / Disputed).
- Filters: date range, employee, location, status.
- Daily/weekly/monthly summary charts (attendance %, avg efficiency, late arrivals).
- Export to CSV and PDF.

## 4. Data Model (suggested)

```
User
  id, name, email, phone, role (employee/admin), status, created_at

Location (Geofence)
  id, name, address, lat, lng, radius_m, is_active, break_start, break_end,
  created_by, created_at

EmployeeLocationAssignment
  id, user_id, location_id, assigned_at

AttendanceSession
  id, user_id, location_id, in_time, out_time, status
  (open/closed/auto_closed/corrected/disputed), source (auto/manual/admin_override),
  efficient_seconds, created_at, updated_at

CorrectionRequest
  id, session_id, user_id, reason, requested_in_time, requested_out_time,
  status (pending/approved/rejected), reviewed_by, reviewed_at

AuditLog
  id, actor_id, action, target_type, target_id, metadata_json, created_at
```

## 5. Suggested Tech Stack
- **Mobile app (employees):** React Native (Expo with dev-client, since background
  geofencing needs native modules) or Flutter. Needed: background location +
  geofencing permissions, push notifications.
- **Admin web panel:** React + TypeScript, Tailwind, a map SDK (Mapbox GL JS or
  Google Maps JS API).
- **Backend:** Node.js (NestJS or Express) or similar REST/GraphQL API.
- **Database:** PostgreSQL (with PostGIS extension if you want proper geospatial
  queries and future polygon-geofence support).
- **Auth:** JWT-based, role-based access control (RBAC).
- **Notifications:** Firebase Cloud Messaging (push for check-in/out confirmation).
- **Hosting:** any cloud provider (AWS/GCP/Azure) — containerized backend,
  managed Postgres.

## 6. Non-Functional Requirements
- **Battery:** must use OS-native geofencing, not continuous GPS polling.
- **Privacy:** only track location while employee is inside/near an assigned
  geofence context; do not store raw continuous GPS trails — store only
  enter/exit events and coordinates at those events. Clearly disclose this to
  employees (consent screen at onboarding).
- **Offline handling:** if the phone is offline when a geofence event fires,
  queue the event locally and sync when connectivity returns, preserving the
  original device timestamp.
- **Security:** encrypt data in transit (HTTPS) and at rest; role-based access
  so employees can only see their own data.
- **Scalability:** support at least hundreds of employees and dozens of
  locations without redesign.
- **Auditability:** every manual admin edit to attendance data must be logged
  (who changed what, when, why).

## 7. Edge Cases to Handle Explicitly
- Two geofences overlapping (e.g., office is near a site location).
- Employee manually marks attendance because GPS failed indoors.
- Employee's phone battery dies mid-shift.
- Employee assigned to a location gets un-assigned mid-day — existing session
  should still close normally.
- Daylight-saving/timezone handling for multi-city deployments.
- Weekends/holidays should not count toward efficiency denominators unless
  explicitly scheduled as workdays.

## 8. Deliverables Expected From the Build
1. Employee mobile app (iOS + Android) with geofence auto check-in/out.
2. Admin web panel with geofence management, live dashboard, reporting, exports.
3. Backend API + database schema + migrations.
4. Basic automated tests for attendance session logic (open/close/auto-close/
   transfer between geofences).
5. Deployment instructions / README.

## 9. Open Questions to Confirm Before Building
- Do you need polygon (non-circular) geofences for irregular site boundaries, or
  is a radius circle sufficient for v1?
- Should employees be able to see other employees' attendance (team leads), or
  strictly self + admin only?
- What's the expected employee count and number of site locations, for scaling?
- Do you need biometric/face-verification as a secondary check-in factor, or is
  geofence-only sufficient?

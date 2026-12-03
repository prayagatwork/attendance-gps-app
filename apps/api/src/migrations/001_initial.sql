CREATE TABLE IF NOT EXISTS schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  phone text,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin', 'employee')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'invited')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS locations (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  address text NOT NULL,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  radius_m integer NOT NULL CHECK (radius_m >= 50),
  is_active boolean NOT NULL DEFAULT true,
  break_start time,
  break_end time,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS employee_location_assignments (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  location_id uuid NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, location_id)
);

CREATE TABLE IF NOT EXISTS attendance_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  company_name text NOT NULL,
  timezone text NOT NULL,
  shift_start time NOT NULL,
  shift_end time NOT NULL,
  break_start time NOT NULL,
  break_end time NOT NULL,
  dwell_seconds integer NOT NULL CHECK (dwell_seconds BETWEEN 1 AND 3600),
  auto_close_mode text NOT NULL CHECK (auto_close_mode IN ('shift_end', 'midnight')),
  default_radius_m integer NOT NULL CHECK (default_radius_m >= 50),
  min_radius_m integer NOT NULL CHECK (min_radius_m >= 50),
  overtime_cap_percent double precision,
  work_days integer[] NOT NULL,
  trackability_stale_minutes integer NOT NULL CHECK (trackability_stale_minutes > 0),
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS attendance_sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  location_id uuid NOT NULL REFERENCES locations(id),
  in_time timestamptz NOT NULL,
  out_time timestamptz,
  status text NOT NULL CHECK (status IN ('open', 'closed', 'auto_closed', 'corrected', 'disputed')),
  source text NOT NULL CHECK (source IN ('auto', 'manual', 'admin_override')),
  close_reason text CHECK (close_reason IN ('exit', 'transfer', 'cutoff', 'correction')),
  efficient_seconds integer NOT NULL DEFAULT 0 CHECK (efficient_seconds >= 0),
  excluded_seconds integer NOT NULL DEFAULT 0 CHECK (excluded_seconds >= 0),
  scheduled_shift_seconds integer NOT NULL DEFAULT 0 CHECK (scheduled_shift_seconds >= 0),
  efficiency_percent double precision NOT NULL DEFAULT 0 CHECK (efficiency_percent >= 0),
  timezone text NOT NULL,
  transferred_to_session_id uuid REFERENCES attendance_sessions(id),
  needs_review boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'open' AND out_time IS NULL) OR (status <> 'open' AND out_time IS NOT NULL)),
  CHECK (out_time IS NULL OR out_time >= in_time)
);

CREATE UNIQUE INDEX IF NOT EXISTS one_open_session_per_employee
  ON attendance_sessions(user_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS attendance_user_time_idx ON attendance_sessions(user_id, in_time DESC);
CREATE INDEX IF NOT EXISTS attendance_location_time_idx ON attendance_sessions(location_id, in_time DESC);

CREATE TABLE IF NOT EXISTS correction_requests (
  id uuid PRIMARY KEY,
  session_id uuid REFERENCES attendance_sessions(id),
  user_id uuid NOT NULL REFERENCES users(id),
  location_id uuid NOT NULL REFERENCES locations(id),
  reason text NOT NULL,
  requested_in_time timestamptz NOT NULL,
  requested_out_time timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note text,
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (requested_out_time >= requested_in_time)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY,
  actor_id uuid REFERENCES users(id),
  actor_name text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_created_idx ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS geofence_events (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  idempotency_key text NOT NULL,
  location_id uuid NOT NULL REFERENCES locations(id),
  transition text NOT NULL CHECK (transition IN ('enter', 'exit')),
  device_timestamp timestamptz NOT NULL,
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  accuracy_m double precision NOT NULL,
  dwell_seconds integer NOT NULL,
  outcome text NOT NULL,
  message text NOT NULL,
  session_id uuid REFERENCES attendance_sessions(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS device_trackability (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  state text NOT NULL CHECK (state IN ('trackable', 'foreground_only', 'permission_denied', 'services_disabled', 'stale', 'unknown')),
  platform text NOT NULL CHECK (platform IN ('ios', 'android', 'unknown')),
  permission text NOT NULL,
  services_enabled boolean NOT NULL,
  last_heartbeat_at timestamptz,
  last_sync_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

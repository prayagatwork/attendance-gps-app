ALTER TABLE attendance_policy
  ADD COLUMN IF NOT EXISTS holiday_dates date[] NOT NULL DEFAULT ARRAY[]::date[];

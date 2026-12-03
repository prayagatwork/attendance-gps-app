ALTER TABLE users
  ADD COLUMN IF NOT EXISTS monthly_salary numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS salary_currency text NOT NULL DEFAULT 'INR';

ALTER TABLE leave_requests
  ADD COLUMN IF NOT EXISTS duration text NOT NULL DEFAULT 'full_day'
  CHECK (duration IN ('full_day', 'half_day'));

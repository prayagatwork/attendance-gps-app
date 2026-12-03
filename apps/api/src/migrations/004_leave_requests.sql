CREATE TABLE IF NOT EXISTS leave_requests (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  leave_date date NOT NULL,
  leave_type text NOT NULL CHECK (leave_type IN ('planned', 'same_day')),
  reason text NOT NULL,
  same_day_acknowledged boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note text,
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (leave_type = 'same_day' OR same_day_acknowledged = false)
);

CREATE INDEX IF NOT EXISTS leave_requests_user_date_idx
  ON leave_requests(user_id, leave_date DESC);
CREATE INDEX IF NOT EXISTS leave_requests_review_queue_idx
  ON leave_requests(status, leave_type, created_at DESC);

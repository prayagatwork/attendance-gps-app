CREATE TABLE IF NOT EXISTS notification_schedules (
  id uuid PRIMARY KEY,
  time time NOT NULL,
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 500),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id),
  updated_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO notification_schedules(id, time, message, is_active)
VALUES (
  '40000000-0000-4000-8000-000000000001',
  '09:00',
  'The office day is about to begin. Don''t forget to open Fieldmark.',
  true
) ON CONFLICT (id) DO NOTHING;

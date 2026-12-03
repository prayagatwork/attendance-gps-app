ALTER TABLE attendance_sessions
  DROP CONSTRAINT IF EXISTS attendance_sessions_close_reason_check;

ALTER TABLE attendance_sessions
  ADD CONSTRAINT attendance_sessions_close_reason_check
  CHECK (close_reason IN ('exit', 'transfer', 'cutoff', 'correction', 'tracking_lost'));

CREATE TABLE IF NOT EXISTS auth_sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  current_token_hash text NOT NULL UNIQUE CHECK (length(current_token_hash) = 64),
  previous_token_hash text CHECK (previous_token_hash IS NULL OR length(previous_token_hash) = 64),
  previous_token_valid_until timestamptz,
  revoked_at timestamptz,
  revoke_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_refreshed_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (previous_token_hash IS NULL AND previous_token_valid_until IS NULL)
    OR
    (previous_token_hash IS NOT NULL AND previous_token_valid_until IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS auth_sessions_user_idx
  ON auth_sessions(user_id);
CREATE INDEX IF NOT EXISTS auth_sessions_active_user_idx
  ON auth_sessions(user_id) WHERE revoked_at IS NULL;

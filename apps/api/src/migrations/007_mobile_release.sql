CREATE TABLE IF NOT EXISTS mobile_release (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  version text NOT NULL,
  build_number integer NOT NULL CHECK (build_number > 0),
  download_url text,
  required boolean NOT NULL DEFAULT true,
  release_notes text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO mobile_release(
  singleton, version, build_number, download_url, required, release_notes
) VALUES (
  true, '1.0.2', 3, NULL, true, 'Current pilot release'
) ON CONFLICT (singleton) DO NOTHING;

ALTER TABLE mobile_release
  ALTER COLUMN required SET DEFAULT true;

UPDATE mobile_release SET required = true WHERE required = false;

-- 004_work_schedules_photo.sql — editable working hours, employee photos,
-- scan confirmation duration.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS photo_data TEXT;
INSERT INTO settings(key, value) VALUES
  ('work_schedules', '{"regular":{"amStart":"08:00","amEnd":"12:00","pmStart":"13:00","pmEnd":"17:00"},"hs":{"amStart":"07:00","amEnd":"12:00","pmStart":"13:00","pmEnd":"17:00"}}'::jsonb),
  ('scan_confirmation_seconds', '3'::jsonb)
ON CONFLICT (key) DO NOTHING;

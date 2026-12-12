-- 002_regular_rules.sql — Regular-employee rules, 2026-12-07.
-- Teaching weekly schedules are DEFERRED (separate work); Part-time
-- College instructors are PENDING. This migration covers Regular only.
-- HS department: fixed 7:00–12:00 / 1:00–5:00. College and all other
-- departments: fixed 8:00–12:00 / 1:00–5:00. Credited hours cap: 8/day.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS work_schedule TEXT NOT NULL DEFAULT 'regular'
  CHECK (work_schedule IN ('regular','hs'));
-- Which of the four daily slots an entry belongs to (from the scan
-- terminal's slot buttons, or from manual encode). NULL = legacy entry
-- recorded before slots existed; pairing falls back to order then.
ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS attendance_slot TEXT;
-- No DB CHECK here: pg-mem cannot parse an IN check on ADD COLUMN, and
-- the four allowed values are validated in the scan/encode routes instead.
ALTER TABLE scan_logs ADD COLUMN IF NOT EXISTS attendance_slot TEXT;
-- Attendance rules seed: auto 12:00 out is REMOVED. Credited cap 8h.
INSERT INTO settings(key, value) VALUES
  ('attendance_rules', '{"regular":{"amIn":"08:00","amOut":"12:00","pmIn":"13:00","pmOut":"17:00","days":["Mon","Tue","Wed","Thu","Fri"],"creditedHoursCap":8},"hs":{"amIn":"07:00","amOut":"12:00","pmIn":"13:00","pmOut":"17:00","days":["Mon","Tue","Wed","Thu","Fri"],"creditedHoursCap":8},"autoNoonOut":false,"noLate":false}'::jsonb)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

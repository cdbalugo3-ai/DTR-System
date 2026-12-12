-- 003_user_role_guard_sessions.sql — new "user" role + on-duty guard sessions
-- 001's anonymous CHECK on users.role is auto-named users_role_check by
-- PostgreSQL (pg-mem calls it users_constraint_1). Drop both names so the
-- old check is really gone on either engine — no DO/plpgsql block, which
-- pg-mem cannot run.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_constraint_1;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('superuser','admin','guard','user'));

-- An on-duty guard session: the guard scans their own QR first, then the
-- terminal knows who the on-duty guard is while they scan employees.
CREATE TABLE IF NOT EXISTS guard_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guard_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  guard_employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_guard_sessions_active ON guard_sessions(guard_user_id, ended_at);
ALTER TABLE scan_logs ADD COLUMN IF NOT EXISTS guard_session_id UUID REFERENCES guard_sessions(id) ON DELETE SET NULL;

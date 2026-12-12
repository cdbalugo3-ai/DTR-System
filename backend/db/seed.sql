-- seed.sql — intentionally does NOT seed fake employees or attendance.
-- The Superuser account is created via POST /api/auth/setup on first run.
-- Departments / holidays are created by the Superuser in Settings.
-- This file only verifies the schema exists.
SELECT 'smc_dtr schema ready — no seed data (first run creates the Superuser via the API)' AS note;

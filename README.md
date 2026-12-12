# SMC DTR System — real code

Daily Time Record System for Saint Michael College of Hindang, Leyte, Inc.
Frontend **Angular 20** (TypeScript, standalone components, Router) ·
Backend **Node.js 20+ / Express + TypeScript** · Database **PostgreSQL 16**.
No mock data, no invented school logo/photo (text wordmark "SMC DTR SYSTEM" only).

## Decisions (defaults agreed 2026-12-03)

1. **Fixed attendance-type rules, NO per-employee schedules** (Teaching weekly
   schedules are DEFERRED — separate work; Part-time College instructors are
   PENDING). Regular employees have two fixed schedules by work_schedule:
   **Regular 8:00 AM–12:00 PM / 1:00–5:00 PM** (College + all other
   departments) and **High School 7:00 AM–12:00 PM / 1:00–5:00 PM**.
   Credited hours are capped at **8 per day**. The automatic 12:00 PM AM
   Time Out is **removed** — a missing Out stays blank.
   at 5 PM, absent only when no time was logged at all. Part-time flexible pairs,
   never auto-marked absent. Guard by declared duty roster.
2. **Regular employees do NOT get a self-service login/dashboard.** Their only way
   in is QR scanning at the terminal. Only Superuser / Admin / Guard sign in.

## How to run (no Docker needed)

The database is **Neon (hosted PostgreSQL)** — there is no local database
and no Docker container to start. Docker is no longer used at all
(`docker-compose.yml` was removed).

```bash
# 1. Backend config — copy backend/.env.example to backend/.env and paste
#    your Neon connection string as DATABASE_URL (keep ?sslmode=require).
#    Do NOT commit backend/.env — it holds the real database password.
#    The file goes INSIDE the backend folder, next to package.json —
#    the template now lives there too (backend/.env.example), not at the
#    repo root. A .env at the repo root is also accepted as a fallback.
#    Name it exactly `.env` (not `.env.txt`), and the line must start
#    with `DATABASE_URL=postgresql://` with no spaces or quotes.
#    When the backend starts it prints either
#    "Database: Neon via DATABASE_URL (host ...)" — good — or
#    "Database: NO DATABASE_URL found — falling back to localhost:5432" —
#    which means backend/.env was not found / not re-read. Stop the
#    backend, fix the file, and start it again; .env is only read at start.
# 2. Then:
cd backend && npm install && npm run migrate && npm start
cd ../frontend && npm install && npm start   # http://localhost:4200 (proxies /api to :3000)
```

`DATABASE_URL` takes priority over the old `PGHOST` / `PGUSER` / `PGPASSWORD` /
`PGDATABASE` fields, which remain only as a fallback for a local PostgreSQL
install. If `DATABASE_URL` is missing, the backend falls back to
`localhost:5432` with user `smc_dtr` — and will fail with `ECONNREFUSED`
if nothing is listening there, which is exactly the error Docker was
hiding. Check `backend/.env` first if you see that error again.

## First run

1. Open the app. It asks you to **create the Superuser account** — there is no
   default password.
2. Sign in as Superuser, create Admin and Guard accounts in **Settings → User
   Accounts**, add departments and employees (individually or by CSV), create
   QR codes in **QR Attendance**, and scan at the **Scan Terminal** as Guard
   (or Superuser — Admins cannot scan).

## What is implemented

- Auth: split-screen sign-in (70vh card), username or employee number, specific
  errors ("Wrong password" / "No account was found for that username or employee
  number" / no password set / deactivated), Keep me signed in, Forgot password
  records a real reset request. bcrypt passwords, JWT sessions, role guards on
  every route and API endpoint, audit log under the signed-in user's name.
- Roles: Superuser (full control), Admin (day-to-day only — cannot manage users,
  change security settings, delete audit logs, do backups, or scan), Guard
  (scanning terminal only). Scanning is operator-gated server-side.
- Attendance rules in ONE place: `backend/src/services/attendance-rules.ts`,
  used by manual encode, CSV import and QR scans. Dashboard, calendar, DTR and
  reports all derive from the same `time_entries` rows via
  `backend/src/services/summary.ts` and the same selected period
  (`frontend/src/app/core/period.service.ts`).
- QR: `SMCHLI:DTR:<employee no>:<random token>`, hash-validated server-side,
  encrypted at rest, regenerate invalidates the old token. Vertical QR card
  (maroon SMCHLI header, big QR, small details), A4 print, editable per-page
  count (default 10). Camera auto-detect (rear preference, fallback, specific
  errors, Try Camera Again), USB keyboard-wedge + typed code, big confirmations
  with sounds, duplicate scan within 60s ignored.
- Generate DTR: All Employees (Create DTR + quincena Summary) and Individual
  (one + Bulk Create), formal black-and-white A4 government-style sheets,
  Part-Time Log (one row per log entry), Print/Save as PDF + CSV export.
- Corrections (Superuser approves/rejects), Reports (daily/monthly/department,
  CSV export), Settings (users, departments, holidays, terminals, password),
  Activity / audit log.

## What is NOT implemented

- **Overnight-shift workday rollover** (guard slots must end after they start,
  same day).
- **Offline scan queueing** (the terminal needs a live connection to the API).
- Employee self-service dashboard / Time In-Out buttons (see decision 2).
- Per-employee schedules (see decision 1).
- No school logo or employee photo on QR cards — none is on file and none was invented.

## Verify

```bash
cd backend && npm test            # 13 unit tests (attendance rules, QR, auth)
npx tsx scripts/verify-pgmem.ts  # migrations + full API smoke flow against pg-mem
npm run smoke                     # same flow against real Postgres (needs DB up)
cd ../frontend && npm run build
```

See `VERIFICATION.md` for exactly what was verified live and what was not.

## Regular rules (2026-12-07)

- Scan terminal: the operator picks a slot first — Morning In / Morning Out /
  Afternoon In / Afternoon Out (the system pre-selects by time of day, and
  auto-advances after a successful scan). A scan without a slot is rejected.
- Windows: Morning In start−2h…start+2h (Regular 6–10, HS 5–9); Morning Out
  10:30–12:30 (before 10:30 = early out, red); Afternoon In 12:30–3:00;
  Afternoon Out 3:30–5:30 (no red). Morning Out after 12:30 and Afternoon
  Out after 5:30 are NOT recorded — the attempt is logged and the Superuser
  can add the Out manually.
- Late = In after the scheduled start; shown only as a small red circle
  badge next to the time. Out-of-window = red background in the log, light
  red on the printed DTR. Duplicate slot, orphan Out and duplicate scans
  are rejected; Afternoon In without a Morning Out is allowed.
- Superuser-only manual logout: POST /api/attendance/manual-logout, on
  Daily Attendance, reason required, original record kept in the audit log.
- Migration 002 adds employees.work_schedule ('regular' | 'hs', default
  'regular') and time_entries/scan_logs.attendance_slot.

## Do NOT run `npm audit fix --force`

That command upgraded `@angular-devkit/build-angular` to 22.3.0 on 2026-12-07,
which requires Angular 22 / TypeScript 6 and breaks this Angular 20 project
with ERESOLVE peer-dependency errors. All Angular versions in
`frontend/package.json` are now pinned exactly (20.3.x) so a plain
`npm install` stays on Angular 20. The audit warnings (http-proxy-middleware,
terser, glob/tar) are for local dev tooling only, not for the running app —
leave them alone.

## 2026-12-09 — Backend kept stopping (fixed)

Root cause: Express 4 does not catch errors thrown inside `async` route
handlers. The backend has 62 async handlers and only a handful of
try/catch blocks, so one failed DB query (e.g. GET /api/employees
returning 500) became an unhandled promise rejection and killed the
whole Node process. Fixed with `express-async-errors` (async errors now
go to the Express error handler and return a 500 JSON instead of
crashing), a `pool.on('error')` handler, unhandled-rejection logging
that keeps the server up after startup, a clear message when port 3000
is already in use, and a `schema_migrations` table so each migration
runs once instead of on every start. Verified by a crash test: with the
employees table dropped, /api/employees returns 500 twice and
/api/health still returns 200 — the server stays up.

## 2026-12-10 — Reports JSON dump removed, scanner kiosk, UI polish

- Reports page no longer shows the raw JSON dump. Each report now renders
  a proper table with a title and summary cards (employees, present days,
  absent days): Monthly (employee/department/present/absent/total hours),
  Department (same, grouped by department), Daily (status, time in/out,
  credited total).
- Scan Terminal is now a standalone kiosk screen: no sidebar, maroon
  header with a big live clock, "PLEASE SCAN YOUR EMPLOYEE QR ID", large
  slot buttons, USB + camera side by side, and recent scans as a table.
  Guards still land straight on it after sign-in.
- UI polish, same maroon identity: gradient sidebar, softer cards, hover
  states, maroon table headers, bolder stat numbers.

## 2026-12-10 — Departments, Users, four roles, guard check-in

- Sidebar now has Departments (Superuser/Admin): add, rename, delete, with
  employee counts. Add Employee uses a department dropdown from that list.
- New Users page (Superuser only): create accounts with role Admin, Guard or
  User. Guard/User accounts must link to an employee number. The Superuser
  account itself can never be created or demoted here.
- Four roles: Superuser (everything), Admin (employees add/edit/delete,
  view & generate DTR, view logs, view & print DTR/logs/reports),
  Guard (scan terminal only), User (sign in, scan own QR, sign out).
- Superuser "View as" switcher in the sidebar previews the system as
  Admin, Guard or User — the server issues a token carrying that role, so
  backend checks see it too. Switch back to Superuser to restore.
- Guard check-in: a guard scans their OWN QR first at the terminal. Until
  then employee scans are rejected ("Scan your own QR first to check in
  as the on-duty guard."). The on-duty guard is shown on the terminal and
  recorded on every scan. End duty to close the session.
- User role lands on My Attendance: today's status and time in/out, slot
  buttons, USB + camera scan of their own QR only. Scanning another
  employee's QR is rejected server-side.
- Migration 003 adds the 'user' role and the guard_sessions table. Run
  `npm run migrate` on reinstall — existing data is kept.

## 2026-12-10 — View-as 403 fix

- Bug: after the Superuser switched to "View as Admin", switching again to
  Guard or User returned 403 — the token then said "admin", and the
  view-as endpoint required "superuser". Fixed: a token that is a
  Superuser previewing another role may switch views again. Switching back
  to Superuser still restores the original token.

## 2026-12-10 — Roles tightened, guard logbook, A4 DTR with logo

- User accounts have NO system access now. They exist so every employee
  has an account (and a QR code). Signing in as a User is rejected
  server-side ("This account has no system access yet. It is for QR
  purposes only."). The Users page lists employees without an account yet,
  with one click to fill in the create form.
- Admin: view logs and records, create and delete employees, departments
  view-only. No employee editing, no department/QR/roster/attendance
  writes, no corrections/settings/users, no scanning. Enforced server-side
  (employees PATCH/deactivate, departments, attendance encode, QR
  create/revoke/regenerate, roster, DTR bulk) and hidden in the UI.
- Guard: scan terminal only, plus a View logbook button. The logbook has
  a date dropdown and shows every employee's time in/out for that day;
  the guard can edit an entry's time (original kept in the audit log).
- Scan terminal: the camera is now big and centred (for older eyes), and
  the USB scanner is a clearly labelled secondary section ("No camera?
  Use a USB scanner — it types the code by itself").
- Generated DTR is A4 bond paper automatically (@page A4, one sheet per
  page) and carries the official SMC logo at the top (supplied image,
  frontend/src/assets/smc-logo.png).
- Cleanup: removed the My Attendance page (User role has no access),
  removed the User self-scan API path and the unused requireUser helper.

# VERIFICATION — SMC DTR System (real code)

Date: 2026-12-03. Environment: Node v24.22.1, npm 10.9.4. No Docker, no `psql`,
no real PostgreSQL server in this sandbox.

## Verified live

- **Backend build:** `cd backend && npm run build` — TypeScript compiles clean.
- **Backend unit tests:** `npm test` — **13 passed, 0 failed** (`attendance-rules`,
  `qr`, `auth`): Regular rules as of 2026-12-07 — auto 12:00 out removed, 8h credited cap, slot validation, HS 7–12 schedule,
  Present — no log out yet, Part-time multiple pairs / never absent, Guard slot
  matching + absent-when-no-log / off-duty, duplicate-scan 60s window,
  QR payload/hash/regenerate-invalidation, Part-time+regular refusal, role matrix.
- **Migrations + full API smoke flow against pg-mem**
  (`npm run verify:pgmem`, `backend/scripts/verify-pgmem.ts`): all 13 tables
  created; CHECK constraint refuses Part-time + regular; first-run setup 201;
  login 200; wrong password → 401 "Wrong password"; unknown user → 401
  "No account was found for that username or employee number"; Guard account
  created; employee EMP-001 created; Part-time+regular employee → 400;
  QR created; **Admin scan → 403**; **Guard scan → 200 success (in)**;
  duplicate scan → duplicate; overview 1 total / 1 present / 0 absent;
  DTR presentDays 1; monthly report presentDays 1; calendar today present 1.
  **Overview, DTR, report and calendar all agree (present = 1).**
  - pg-mem quirks worked around in the verify script only (not in app code):
    `CREATE EXTENSION pgcrypto` stripped, `gen_random_uuid` registered with
    `impure: true`, `to_char(date/time, text)` registered. One real fix came
    out of it: `scan_logs.kind` CHECK now reads `kind IS NULL OR kind IN
    ('in','out')` so rejected/invalid logs with no kind are valid.
- **Frontend build:** `cd frontend && npm run build` — Angular 20.3 production
  build succeeds (main 396.81 kB raw / 100.95 kB transfer, total 434.30 kB).
  Angular packages were pinned to the same 20.3 line after npm mixed minors.

## NOT verified (needs the user's machine / real deployment)

- **Real PostgreSQL 16 / Neon:** no server, Docker, or `psql` in this sandbox.
  `backend/scripts/smoke.ts` (`npm run smoke`) is the same flow against real
  Postgres — run it after setting `DATABASE_URL` in `backend/.env` (Neon)
  and running `npm run migrate`. Migration SQL is standard Postgres 16
  (`gen_random_uuid`, `to_char`, CHECK constraints, FKs, unique QR per
  employee). Docker is no longer used; `docker-compose.yml` was removed
  2026-12-03 when the database moved to Neon.
- **Frontend served live / signed-in click-through:** the Angular app was
  built, not served and clicked through in a browser here. Run
  `cd frontend && npm start` with the backend running and sign in.
- **Physical camera scanning:** no camera in the sandbox. Camera auto-detect,
  rear preference, and BarcodeDetector decoding could not be exercised live.
  USB keyboard-wedge + typed-code entry is the fallback and is exercised
  through the scan API in the pg-mem flow.
- **Print/PDF output:** A4 DTR/QR print stylesheets are in the code
  (`@media print`, `.dtr-sheet`, `.qr-card`); the printed page itself was
  not rendered here.
- **Overnight-shift rollover and offline scan queueing:** not implemented,
  by design (see README.md).

## 2026-12-07 Regular-rules round

- Backend tests: 16 pass, 0 fail (was 13).
- pg-mem verification OK: setup, login, exact login errors, Guard scan with slot `morning_in` succeeds, duplicate scan ignored, overview / DTR / report / calendar all agree present = 1. DTR totalHours 0h for a Morning-In-only day (missing Out credits 0) — correct.
- Frontend build passes. Migration 002 was verified in pg-mem; live Neon + camera + signed-in click-through still need the user's machine, as before.
- Deferred: Teaching weekly schedules (separate work), Part-time College instructors (pending).

## 2026-12-09 backend-stability round

- Backend tests: 16 pass, 0 fail. pg-mem verification OK (same flow as before).
- Crash test (temporary script, removed after): with the employees table dropped, GET /api/employees returns 500 twice and /api/health still returns 200 — server stays up. Before this fix the first 500 killed the process.
- Frontend build passes (unchanged in this round).

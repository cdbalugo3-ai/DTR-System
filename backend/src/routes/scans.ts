import { Router } from 'express';
import { getPool } from '../db/pool';
import { authenticate, requireAdminOrSuperuser, requireGuardOrSuperuser, requireRoles } from '../middleware/auth';
import { audit } from '../utils/helpers';
import { parsePayload, hashToken } from '../services/qr';
import { entriesFor, workScheduleOf } from '../services/summary';
import { isDuplicateScan, validateSlot, suggestSlot, pairEntries, Slot } from '../services/attendance-rules';
import { manilaDate, manilaDateTime } from '../utils/time';
export const scansRouter = Router();
scansRouter.use(authenticate);
// Suggest the next slot for the scan terminal (pre-selected button).
scansRouter.get('/suggest/:employeeNumber', async (req, res) => {
  const db = getPool();
  const emp = await db.query('SELECT id, attendance_type FROM employees WHERE employee_number=$1 AND active=true', [req.params.employeeNumber]);
  if (!emp.rows.length) { res.status(404).json({ error: 'No active employee for this number.' }); return; }
  const today = manilaDate(new Date());
  const entries = await entriesFor(db, emp.rows[0].id, today, today);
  res.json({ slot: emp.rows[0].attendance_type === 'regular' ? suggestSlot(entries as any, new Date()) : null });
});
// --- On-duty guard check-in -------------------------------------------
// A guard scans their OWN QR first. That opens a guard session for today,
// so every employee scan after it is tied to the guard who is on duty.
// Superusers do not need to check in; Admins cannot scan at all.
// "Today" in Manila time, as UTC instants — plain comparisons, so this
// works on real Postgres and in the pg-mem verification alike.
function manilaDayRange(now = new Date()): [Date, Date] {
  const d = manilaDate(now); // YYYY-MM-DD in Asia/Manila
  const start = new Date(`${d}T00:00:00+08:00`);
  return [start, new Date(start.getTime() + 24 * 60 * 60 * 1000)];
}
async function activeGuardSession(db: any, guardUserId: string | null = null) {
  const [dayStart, dayEnd] = manilaDayRange();
  const { rows } = await db.query(
    `SELECT gs.*, e.full_name AS guard_name, e.employee_number AS guard_number FROM guard_sessions gs
     JOIN employees e ON e.id=gs.guard_employee_id
     WHERE gs.ended_at IS NULL AND gs.started_at >= $1 AND gs.started_at < $2
     ${guardUserId ? 'AND gs.guard_user_id=$3' : ''} ORDER BY gs.started_at DESC LIMIT 1`,
    guardUserId ? [dayStart, dayEnd, guardUserId] : [dayStart, dayEnd]);
  return rows[0] ?? null;
}
scansRouter.get('/guard-session', async (req, res) => {
  res.json({ session: await activeGuardSession(getPool()) });
});
scansRouter.post('/guard-checkin', requireRoles('guard'), async (req, res) => {
  const db = getPool();
  const { payload } = req.body ?? {};
  const existing = await activeGuardSession(db, req.user!.id);
  if (existing) { res.json({ session: existing, message: `Already checked in — ${existing.guard_name} is the on-duty guard.` }); return; }
  const parsed = parsePayload(String(payload || ''));
  if (!parsed) { res.status(400).json({ error: 'Invalid QR code.' }); return; }
  if (req.user!.employeeNumber && parsed.employeeNumber !== req.user!.employeeNumber) {
    res.status(403).json({ error: 'That is not your QR. Scan your own QR to check in as the on-duty guard.' }); return;
  }
  const empQ = await db.query('SELECT id, employee_number, full_name FROM employees WHERE employee_number=$1 AND active=true', [parsed.employeeNumber]);
  if (!empQ.rows.length) { res.status(400).json({ error: 'No active employee for this QR.' }); return; }
  const qr = await db.query('SELECT token_hash FROM qr_credentials WHERE employee_id=$1 AND revoked_at IS NULL', [empQ.rows[0].id]);
  if (!qr.rows.length || qr.rows[0].token_hash !== hashToken(parsed.token)) {
    res.status(403).json({ error: 'This QR has been revoked or replaced. Ask the Admin for a new one.' }); return;
  }
  const s = await db.query('INSERT INTO guard_sessions(guard_user_id, guard_employee_id) VALUES($1,$2) RETURNING *',
    [req.user!.id, empQ.rows[0].id]);
  await audit(db, req.user, 'Guard checked in for duty', 'guard_session', s.rows[0].id, { guard: empQ.rows[0].full_name });
  res.status(201).json({ session: { ...s.rows[0], guard_name: empQ.rows[0].full_name, guard_number: empQ.rows[0].employee_number },
    message: `${empQ.rows[0].full_name} is now the on-duty guard.` });
});
scansRouter.post('/guard-checkout', requireRoles('guard'), async (req, res) => {
  const db = getPool();
  const s = await activeGuardSession(db, req.user!.id);
  if (!s) { res.status(400).json({ error: 'You are not checked in.' }); return; }
  await db.query('UPDATE guard_sessions SET ended_at=now() WHERE id=$1', [s.id]);
  await audit(db, req.user, 'Guard ended duty', 'guard_session', s.id, { guard: s.guard_name });
  res.json({ message: `${s.guard_name} is no longer on duty.` });
});
scansRouter.post('/', requireGuardOrSuperuser, async (req, res) => {
  const db = getPool();
  const { payload, terminalId, slot } = req.body ?? {};
  const now = new Date();
  const today = manilaDate(now);
  const session = req.user!.role === 'guard' ? await activeGuardSession(db, req.user!.id) : null;
  const log = async (status: string, reason: string | null, employeeId: string | null = null, kind: string | null = null, slotVal: string | null = null) => {
    await db.query('INSERT INTO scan_logs(terminal_id, employee_id, operator_id, payload, status, reason, kind, attendance_slot, guard_session_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [terminalId || null, employeeId, req.user!.id, payload || null, status, reason, kind, slotVal, session?.id ?? null]);
  };
  // A guard must be checked in (own QR scanned first) before scanning anyone.
  if (req.user!.role === 'guard' && !session) {
    await log('rejected', 'Guard scanned before checking in.');
    res.status(403).json({ status: 'rejected', message: 'Scan your own QR first to check in as the on-duty guard.' }); return;
  }
  const parsed = parsePayload(String(payload || ''));
  if (!parsed) { await log('invalid', 'QR code is not a valid SMC DTR code.'); res.status(400).json({ status: 'invalid', message: 'Invalid QR code.' }); return; }
  const empQ = await db.query('SELECT id, employee_number, full_name, attendance_type, department_id, work_schedule, photo_data FROM employees WHERE employee_number=$1 AND active=true', [parsed.employeeNumber]);
  if (!empQ.rows.length) { await log('invalid', 'No active employee with that number.'); res.status(400).json({ status: 'invalid', message: 'No active employee for this QR.' }); return; }
  const e = empQ.rows[0];
  const deptQ = await db.query('SELECT name FROM departments WHERE id=$1', [e.department_id]);
  const empRow = { ...e, department_name: deptQ.rows[0]?.name ?? null };
  const qr = await db.query('SELECT token_hash FROM qr_credentials WHERE employee_id=$1 AND revoked_at IS NULL', [e.id]);
  if (!qr.rows.length || qr.rows[0].token_hash !== hashToken(parsed.token)) {
    await log('rejected', 'QR token does not match or has been revoked/regenerated.', e.id);
    res.status(403).json({ status: 'rejected', message: 'This QR has been revoked or replaced. Ask the Admin for a new one.' }); return;
  }
  const todayEntries = await entriesFor(db, e.id, today, today);
  if (isDuplicateScan(todayEntries as any, now)) {
    await log('duplicate', 'Same QR scanned again within 60 seconds.', e.id);
    res.json({ status: 'duplicate', message: 'Already scanned — duplicate ignored.' }); return;
  }
  // Regular employees: the operator must pick a slot (Morning/Afternoon
  // In/Out). Part-time and Guard keep the old alternating in/out.
  let kind: 'in' | 'out';
  let slotVal: Slot | null = null;
  if (e.attendance_type === 'regular') {
    if (!slot || !['morning_in', 'morning_out', 'afternoon_in', 'afternoon_out'].includes(slot)) {
      res.status(400).json({ status: 'rejected', message: 'Choose a slot first: Morning In, Morning Out, Afternoon In or Afternoon Out.' }); return;
    }
    slotVal = slot as Slot;
    const v = validateSlot(slotVal, todayEntries as any, now, workScheduleOf(empRow as any));
    if (!v.ok) {
      await log('rejected', v.message || v.error || 'Slot not allowed.', e.id, slotVal.endsWith('_in') ? 'in' : 'out', slotVal);
      res.status(v.flagged ? 422 : 400).json({ status: v.flagged ? 'flagged' : 'rejected', message: v.message || v.error });
      return;
    }
    kind = slotVal.endsWith('_in') ? 'in' : 'out';
  } else {
    kind = pairEntries(todayEntries as any).some(p => p.timeOut === null) ? 'out' : 'in';
  }
  await db.query('INSERT INTO time_entries(employee_id, work_date, kind, occurred_at, source, created_by, attendance_slot) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [e.id, today, kind, now, 'scan', req.user!.id, slotVal]);
  await log('success', null, e.id, kind, slotVal);
  await audit(db, req.user, `QR scan (${kind}${slotVal ? ' · ' + slotVal : ''})`, 'scan', e.id, { employeeNumber: e.employee_number });
  res.json({ status: 'success', kind, slot: slotVal,
    employee: { fullName: e.full_name, employeeNumber: e.employee_number, attendanceType: e.attendance_type, department: empRow.department_name, photo: e.photo_data ?? null },
    message: kind === 'in' ? `Time In recorded — ${e.full_name}` : `Time Out recorded — ${e.full_name}` });
});
scansRouter.get('/', requireAdminOrSuperuser, async (req, res) => {
  const status = String(req.query.status || '');
  const { rows } = await getPool().query(
    `SELECT s.*, e.full_name, e.employee_number, u.full_name AS operator_name FROM scan_logs s
     LEFT JOIN employees e ON e.id=s.employee_id LEFT JOIN users u ON u.id=s.operator_id
     ${status ? 'WHERE s.status=$1' : ''} ORDER BY s.occurred_at DESC LIMIT 200`, status ? [status] : []);
  res.json(rows);
});
scansRouter.get('/recent', async (req, res) => {
  const { rows } = await getPool().query(
    `SELECT s.*, e.full_name, e.employee_number FROM scan_logs s LEFT JOIN employees e ON e.id=s.employee_id ORDER BY s.occurred_at DESC LIMIT 50`);
  res.json(rows);
});

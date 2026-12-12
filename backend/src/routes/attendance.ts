import { Router } from 'express';
import { getPool } from '../db/pool';
import { authenticate, requireAdminOrSuperuser, requireSuperuser } from '../middleware/auth';
import { audit } from '../utils/helpers';
import { dailyOverview, entriesForDate, slotsForDate, listEmployees } from '../services/summary';
import { guardOnDutyAt } from '../services/attendance-rules';
import { parseCsv, toCsv, ATTENDANCE_CSV_TEMPLATE } from '../utils/csv';
import { manilaDateTime, manilaDate } from '../utils/time';
export const attendanceRouter = Router();
attendanceRouter.use(authenticate);
// Dashboard daily overview — one shared source (summary.dailyOverview).
// Monthly company calendar: per-day present/absent/not-yet counts, all
// derived from dailyOverview (the same shared source as the dashboard).
attendanceRouter.get('/calendar', async (req, res) => {
  const db = getPool();
  const year = +(req.query.year || new Date().getFullYear());
  const month = +(req.query.month || new Date().getMonth() + 1);
  const dim = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const days = [];
  for (let d = 1; d <= dim; d++) {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const ov = await dailyOverview(db, date);
    days.push({ date, total: ov.total, present: ov.present, absent: ov.absent, notYetRecorded: ov.notYetRecorded });
  }
  res.json({ year, month, days });
});
attendanceRouter.get('/overview', async (req, res) => {
  const date = String(req.query.date || manilaDate());
  res.json(await dailyOverview(getPool(), date));
});
// Day view: every employee that date + the Guard on Duty log.
attendanceRouter.get('/day', async (req, res) => {
  const db = getPool();
  const date = String(req.query.date || manilaDate());
  const overview = await dailyOverview(db, date);
  const entries = await entriesForDate(db, date);
  const slots = await slotsForDate(db, date);
  const employees = await listEmployees(db);
  const nameById = new Map(employees.map(e => [e.id, e]));
  const guardLog = entries.slice().sort((a, b) => +new Date(a.occurred_at) - +new Date(b.occurred_at)).map(e => {
    const slot = guardOnDutyAt(new Date(e.occurred_at), slots);
    const guard = slot ? nameById.get(slot.employee_id) : null;
    return { ...e, guardOnDuty: guard ? { name: guard.full_name, employeeNumber: guard.employee_number, slot: `${slot!.start_time.slice(0, 5)}-${slot!.end_time.slice(0, 5)}`, post: slot!.post } : null };
  });
  res.json({ ...overview, guardLog });
});
attendanceRouter.get('/template', requireAdminOrSuperuser, (_req, res) => {
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="attendance-template.csv"');
  res.send(ATTENDANCE_CSV_TEMPLATE);
});
attendanceRouter.get('/export', requireAdminOrSuperuser, async (req, res) => {
  const db = getPool();
  const date = String(req.query.date || manilaDate());
  const { rows } = await db.query(
    `SELECT e.employee_number, e.full_name, to_char(t.work_date,'YYYY-MM-DD') AS date, t.kind, t.occurred_at, t.note, t.auto
     FROM time_entries t JOIN employees e ON e.id=t.employee_id WHERE t.work_date=$1 ORDER BY e.full_name, t.occurred_at`, [date]);
  const out: any[][] = [['employee_number', 'full_name', 'date', 'kind', 'time', 'note', 'auto']];
  for (const r of rows) out.push([r.employee_number, r.full_name, r.date, r.kind, new Date(r.occurred_at).toISOString(), r.note ?? '', r.auto ? 'auto' : '']);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="attendance-${date}.csv"`);
  res.send(toCsv(out));
});
// Manual encode (admin/superuser). No auto 12:00 out — what is entered
// is what is stored; a missing Out stays blank until added manually.
attendanceRouter.post('/encode', requireSuperuser, async (req, res) => {
  const db = getPool();
  const { employeeId, date, kind, time, note, slot } = req.body ?? {};
  if (!employeeId || !date || !kind || !time) { res.status(400).json({ error: 'Employee, date, in/out and time are required.' }); return; }
  if (!['in', 'out'].includes(kind)) { res.status(400).json({ error: 'kind must be in or out.' }); return; }
  if (slot && !['morning_in', 'morning_out', 'afternoon_in', 'afternoon_out'].includes(slot)) { res.status(400).json({ error: 'Invalid slot.' }); return; }
  const { rows } = await db.query(
    'INSERT INTO time_entries(employee_id, work_date, kind, occurred_at, source, note, created_by, attendance_slot) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
    [employeeId, date, kind, manilaDateTime(date, time), 'manual', note || null, req.user!.id, slot || null]);
  await audit(db, req.user, 'Encoded attendance', 'attendance', rows[0].id, { employeeId, date, kind, time, slot });
  res.status(201).json(rows[0]);
});
// Superuser-only manual logout: add a missing Morning/Afternoon Out, or
// correct one that was recorded wrong. A reason is REQUIRED. The original
// record is never overwritten silently — an existing Out for that slot is
// updated in place and the change is audited with the original value.
attendanceRouter.post('/manual-logout', requireSuperuser, async (req, res) => {
  const db = getPool();
  const { employeeId, date, slot, time, reason } = req.body ?? {};
  if (!employeeId || !date || !slot || !time || !reason?.trim()) { res.status(400).json({ error: 'Employee, date, slot (morning_out / afternoon_out), time and a reason are required.' }); return; }
  if (!['morning_out', 'afternoon_out'].includes(slot)) { res.status(400).json({ error: 'Slot must be morning_out or afternoon_out.' }); return; }
  const existing = await db.query('SELECT * FROM time_entries WHERE employee_id=$1 AND work_date=$2 AND attendance_slot=$3 ORDER BY occurred_at DESC LIMIT 1', [employeeId, date, slot]);
  if (existing.rows.length) {
    const orig = existing.rows[0];
    const { rows } = await db.query('UPDATE time_entries SET occurred_at=$1, note=$2 WHERE id=$3 RETURNING *',
      [manilaDateTime(date, time), reason.trim(), orig.id]);
    await audit(db, req.user, 'Manually corrected logout', 'attendance', orig.id, { employeeId, date, slot, originalTime: orig.occurred_at, newTime: time, reason: reason.trim() });
    res.json(rows[0]); return;
  }
  const { rows } = await db.query(
    'INSERT INTO time_entries(employee_id, work_date, kind, occurred_at, source, note, created_by, attendance_slot) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
    [employeeId, date, 'out', manilaDateTime(date, time), 'manual', reason.trim(), req.user!.id, slot]);
  await audit(db, req.user, 'Manually added logout', 'attendance', rows[0].id, { employeeId, date, slot, time, reason: reason.trim() });
  res.status(201).json(rows[0]);
});
// Part-time "Times" button: add one in/out pair for a part-timer.
attendanceRouter.post('/times', requireSuperuser, async (req, res) => {
  const db = getPool();
  const { employeeId, date, timeIn, timeOut, note } = req.body ?? {};
  if (!employeeId || !date || !timeIn) { res.status(400).json({ error: 'Employee, date and time in are required.' }); return; }
  const emp = await db.query('SELECT attendance_type FROM employees WHERE id=$1', [employeeId]);
  if (emp.rows[0]?.attendance_type !== 'part-time') { res.status(400).json({ error: 'Times pairs are for part-time employees.' }); return; }
  const out = [];
  out.push((await db.query('INSERT INTO time_entries(employee_id, work_date, kind, occurred_at, source, note, created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',
    [employeeId, date, 'in', manilaDateTime(date, timeIn), 'manual', note || null, req.user!.id])).rows[0]);
  if (timeOut) out.push((await db.query('INSERT INTO time_entries(employee_id, work_date, kind, occurred_at, source, note, created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',
    [employeeId, date, 'out', manilaDateTime(date, timeOut), 'manual', note || null, req.user!.id])).rows[0]);
  await audit(db, req.user, 'Recorded part-time times', 'attendance', employeeId, { date, timeIn, timeOut });
  res.status(201).json(out);
});
// CSV upload: preview (?preview=1) or import. Matches by employee number.
attendanceRouter.post('/csv', requireSuperuser, async (req, res) => {
  const db = getPool();
  const rows = parseCsv(req.body?.csv || '');
  if (rows.length < 2) { res.status(400).json({ error: 'CSV is empty. Download the template first.' }); return; }
  const header = rows[0].map(h => h.trim().toLowerCase());
  const idx = (n: string) => header.indexOf(n);
  const results: any[] = [];
  for (const r of rows.slice(1)) {
    const rec = { employeeNumber: r[idx('employee_number')] ?? '', date: r[idx('date')] ?? '', timeIn: r[idx('time_in')] ?? '', timeOut: r[idx('time_out')] ?? '', note: r[idx('note')] ?? '' };
    if (!rec.employeeNumber || !rec.date || !rec.timeIn) { results.push({ ...rec, ok: false, error: 'Missing employee number, date or time in.' }); continue; }
    const emp = await db.query('SELECT id FROM employees WHERE employee_number=$1', [rec.employeeNumber.trim()]);
    if (!emp.rows.length) { results.push({ ...rec, ok: false, error: 'No employee with that number.' }); continue; }
    if (req.query.preview === '1') { results.push({ ...rec, ok: true }); continue; }
    try {
      await db.query('INSERT INTO time_entries(employee_id, work_date, kind, occurred_at, source, note, created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [emp.rows[0].id, rec.date, 'in', manilaDateTime(rec.date, rec.timeIn), 'csv', rec.note || null, req.user!.id]);
      if (rec.timeOut) await db.query('INSERT INTO time_entries(employee_id, work_date, kind, occurred_at, source, note, created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [emp.rows[0].id, rec.date, 'out', manilaDateTime(rec.date, rec.timeOut), 'csv', rec.note || null, req.user!.id]);
      results.push({ ...rec, ok: true });
    } catch (e: any) { results.push({ ...rec, ok: false, error: e.message }); }
  }
  res.json({ imported: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, results });
});
// Guard logbook edit: the on-duty guard (or Superuser) may correct the
// TIME of a log entry (same day). The original is kept in the audit log.
attendanceRouter.patch('/entry/:id', async (req, res) => {
  const db = getPool();
  if (req.user!.role !== 'guard' && req.user!.role !== 'superuser') { res.status(403).json({ error: 'You do not have access to this.' }); return; }
  const { time } = req.body ?? {};
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(time))) { res.status(400).json({ error: 'Time must be HH:MM, e.g. 08:15.' }); return; }
  const cur = await db.query('SELECT * FROM time_entries WHERE id=$1', [req.params.id]);
  if (!cur.rows.length) { res.status(404).json({ error: 'Entry not found.' }); return; }
  const c = cur.rows[0];
  const dateStr = new Date(c.work_date).toISOString().slice(0, 10);
  const occurredAt = new Date(`${dateStr}T${time}:00+08:00`);
  const { rows } = await db.query('UPDATE time_entries SET occurred_at=$1 WHERE id=$2 RETURNING *', [occurredAt, req.params.id]);
  await audit(db, req.user, 'Edited log entry time', 'time_entry', req.params.id, { from: c.occurred_at, to: occurredAt });
  res.json(rows[0]);
});
attendanceRouter.delete('/entry/:id', requireSuperuser, async (req, res) => {
  const db = getPool();
  await db.query('DELETE FROM time_entries WHERE id=$1', [req.params.id]);
  await audit(db, req.user, 'Deleted attendance entry', 'attendance', req.params.id);
  res.json({ message: 'Entry deleted.' });
});

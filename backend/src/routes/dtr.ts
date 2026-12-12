import { Router } from 'express';
import { getPool } from '../db/pool';
import { authenticate, requireAdminOrSuperuser, requireSuperuser } from '../middleware/auth';
import { audit } from '../utils/helpers';
import { listEmployees } from '../services/summary';
import { buildDtr, buildSummary } from '../services/dtr';
import { toCsv } from '../utils/csv';
export const dtrRouter = Router();
dtrRouter.use(authenticate, requireAdminOrSuperuser);
dtrRouter.get('/employee/:employeeId', async (req, res) => {
  const db = getPool();
  const year = +(req.query.year || new Date().getFullYear());
  const month = +(req.query.month || new Date().getMonth() + 1);
  const employees = await listEmployees(db, false);
  const emp = employees.find(e => e.id === req.params.employeeId);
  if (!emp) { res.status(404).json({ error: 'Employee not found.' }); return; }
  res.json(await buildDtr(db, emp, year, month));
});
dtrRouter.get('/all', async (req, res) => {
  const db = getPool();
  const year = +(req.query.year || new Date().getFullYear());
  const month = +(req.query.month || new Date().getMonth() + 1);
  const employees = await listEmployees(db);
  const out = [];
  for (const e of employees) out.push(await buildDtr(db, e, year, month));
  await audit(db, req.user, 'Generated DTR (all employees)', 'dtr', undefined, { year, month });
  res.json(out);
});
dtrRouter.post('/bulk', requireSuperuser, async (req, res) => {
  const db = getPool();
  const { employeeIds, year, month } = req.body ?? {};
  if (!Array.isArray(employeeIds) || !employeeIds.length) { res.status(400).json({ error: 'Pick at least one employee.' }); return; }
  const employees = (await listEmployees(db, false)).filter(e => employeeIds.includes(e.id));
  const out = [];
  for (const e of employees) out.push(await buildDtr(db, e, +(year || new Date().getFullYear()), +(month || new Date().getMonth() + 1)));
  res.json(out);
});
dtrRouter.get('/summary', async (req, res) => {
  const db = getPool();
  const year = +(req.query.year || new Date().getFullYear());
  const month = +(req.query.month || new Date().getMonth() + 1);
  res.json(await buildSummary(db, await listEmployees(db), year, month));
});
dtrRouter.get('/summary.csv', async (req, res) => {
  const db = getPool();
  const year = +(req.query.year || new Date().getFullYear());
  const month = +(req.query.month || new Date().getMonth() + 1);
  const rows = await buildSummary(db, await listEmployees(db), year, month);
  const out: any[][] = [['employee_number', 'full_name', 'department', 'present_days', 'absent_days', 'total_hours']];
  for (const r of rows) out.push([r.employee_number, r.full_name, r.department ?? '', r.presentDays, r.absentDays, r.totalHours]);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="dtr-summary-${year}-${month}.csv"`);
  res.send(toCsv(out));
});
dtrRouter.get('/employee/:employeeId.csv', async (req, res) => {
  const db = getPool();
  const year = +(req.query.year || new Date().getFullYear());
  const month = +(req.query.month || new Date().getMonth() + 1);
  const employees = await listEmployees(db, false);
  const emp = employees.find(e => e.id === req.params.employeeId);
  if (!emp) { res.status(404).json({ error: 'Employee not found.' }); return; }
  const d = await buildDtr(db, emp, year, month);
  let out: any[][];
  if (d.kind === 'part-time-log') {
    out = [['date', 'time_in', 'time_out', 'duration', 'note']];
    for (const r of d.rows) out.push([r.date, r.timeIn, r.timeOut ?? '', r.duration, r.note]);
  } else {
    out = [['day', 'date', 'am_in', 'am_out', 'pm_in', 'pm_out', 'remarks', 'duty_slot']];
    for (const r of (d as any).rows) out.push([r.day, r.date, r.amIn, r.amOut, r.pmIn, r.pmOut, r.remarks, r.dutySlot]);
  }
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="dtr-${emp.employee_number}-${year}-${month}.csv"`);
  res.send(toCsv(out));
});

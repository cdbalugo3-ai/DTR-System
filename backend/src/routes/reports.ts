import { Router } from 'express';
import { getPool } from '../db/pool';
import { authenticate, requireAdminOrSuperuser, requireSuperuser } from '../middleware/auth';
import { audit } from '../utils/helpers';
import { setWorkSchedules } from '../services/attendance-rules';
import { dailyOverview, listEmployees, employeeMonth } from '../services/summary';
import { buildSummary } from '../services/dtr';
import { toCsv } from '../utils/csv';
import { minutesToDuration } from '../utils/time';
export const reportsRouter = Router();
reportsRouter.use(authenticate, requireAdminOrSuperuser);
// All reports derive from the same employeeMonth/dailyOverview source.
reportsRouter.get('/daily', async (req, res) => {
  res.json(await dailyOverview(getPool(), String(req.query.date || new Date().toISOString().slice(0, 10))));
});
reportsRouter.get('/monthly', async (req, res) => {
  const db = getPool();
  const year = +(req.query.year || new Date().getFullYear());
  const month = +(req.query.month || new Date().getMonth() + 1);
  const dept = String(req.query.department || '');
  let employees = await listEmployees(db);
  if (dept) employees = employees.filter(e => e.department_name === dept);
  const rows = [];
  for (const e of employees) { const m = await employeeMonth(db, e, year, month); rows.push({ employee: e, presentDays: m.presentDays, absentDays: m.absentDays, totalHours: minutesToDuration(m.totalMinutes) }); }
  res.json({ year, month, rows });
});
reportsRouter.get('/employee/:id', async (req, res) => {
  const db = getPool();
  const year = +(req.query.year || new Date().getFullYear());
  const month = +(req.query.month || new Date().getMonth() + 1);
  const employees = await listEmployees(db, false);
  const emp = employees.find(e => e.id === req.params.id);
  if (!emp) { res.status(404).json({ error: 'Employee not found.' }); return; }
  const m = await employeeMonth(db, emp, year, month);
  res.json({ employee: emp, year, month, presentDays: m.presentDays, absentDays: m.absentDays, totalHours: minutesToDuration(m.totalMinutes), days: m.days });
});
reportsRouter.get('/department', async (req, res) => {
  const db = getPool();
  const year = +(req.query.year || new Date().getFullYear());
  const month = +(req.query.month || new Date().getMonth() + 1);
  res.json(await buildSummary(db, await listEmployees(db), year, month));
});
reportsRouter.get('/export.csv', async (req, res) => {
  const db = getPool();
  const year = +(req.query.year || new Date().getFullYear());
  const month = +(req.query.month || new Date().getMonth() + 1);
  const rows = await buildSummary(db, await listEmployees(db), year, month);
  const out: any[][] = [['employee_number', 'full_name', 'department', 'present_days', 'absent_days', 'total_hours']];
  for (const r of rows) out.push([r.employee_number, r.full_name, r.department ?? '', r.presentDays, r.absentDays, r.totalHours]);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="attendance-report-${year}-${month}.csv"`);
  res.send(toCsv(out));
});
export const miscRouter = Router();
miscRouter.use(authenticate);
miscRouter.get('/activity', async (_req, res) => {
  const { rows } = await getPool().query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200');
  res.json(rows);
});
miscRouter.get('/audit', requireSuperuser, async (_req, res) => {
  const { rows } = await getPool().query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 500');
  res.json(rows);
});
miscRouter.get('/reset-requests', requireSuperuser, async (_req, res) => {
  const { rows } = await getPool().query('SELECT * FROM password_reset_requests ORDER BY created_at DESC LIMIT 100');
  res.json(rows);
});
miscRouter.get('/departments', async (_req, res) => {
  const { rows } = await getPool().query('SELECT * FROM departments ORDER BY name');
  res.json(rows);
});
miscRouter.post('/departments', requireSuperuser, async (req, res) => {
  const db = getPool();
  const { name } = req.body ?? {};
  if (!name?.trim()) { res.status(400).json({ error: 'Department name is required.' }); return; }
  const { rows } = await db.query('INSERT INTO departments(name) VALUES($1) ON CONFLICT (name) DO NOTHING RETURNING *', [name.trim()]);
  await audit(db, req.user, 'Added department', 'department', rows[0]?.id, { name });
  res.status(201).json(rows[0] ?? { name });
});
miscRouter.patch('/departments/:id', requireSuperuser, async (req, res) => {
  const db = getPool();
  const { name } = req.body ?? {};
  if (!name?.trim()) { res.status(400).json({ error: 'Department name is required.' }); return; }
  try {
    const { rows } = await db.query('UPDATE departments SET name=$1 WHERE id=$2 RETURNING *', [name.trim(), req.params.id]);
    if (!rows.length) { res.status(404).json({ error: 'Department not found.' }); return; }
    await audit(db, req.user, 'Renamed department', 'department', req.params.id, { name });
    res.json(rows[0]);
  } catch (e: any) { res.status(400).json({ error: e.code === '23505' ? 'A department with that name already exists.' : 'Could not rename department.' }); }
});
miscRouter.delete('/departments/:id', requireSuperuser, async (req, res) => {
  const db = getPool();
  const cur = await db.query('SELECT name FROM departments WHERE id=$1', [req.params.id]);
  if (!cur.rows.length) { res.status(404).json({ error: 'Department not found.' }); return; }
  await db.query('DELETE FROM departments WHERE id=$1', [req.params.id]); // employees keep their records, department becomes blank
  await audit(db, req.user, 'Deleted department', 'department', req.params.id, { name: cur.rows[0].name });
  res.json({ message: 'Department deleted.' });
});
miscRouter.get('/holidays', async (_req, res) => {
  const { rows } = await getPool().query("SELECT id, to_char(date,'YYYY-MM-DD') AS date, name, kind FROM holidays ORDER BY date");
  res.json(rows);
});
miscRouter.post('/holidays', requireSuperuser, async (req, res) => {
  const db = getPool();
  const { date, name, kind } = req.body ?? {};
  if (!date || !name) { res.status(400).json({ error: 'Date and name are required.' }); return; }
  const { rows } = await db.query("INSERT INTO holidays(date, name, kind) VALUES($1,$2,$3) ON CONFLICT (date) DO UPDATE SET name=EXCLUDED.name RETURNING id, to_char(date,'YYYY-MM-DD') AS date, name, kind", [date, name, kind || 'holiday']);
  await audit(db, req.user, 'Set holiday', 'holiday', rows[0].id, { date, name });
  res.status(201).json(rows[0]);
});
miscRouter.get('/terminals', async (_req, res) => {
  const { rows } = await getPool().query('SELECT * FROM terminals ORDER BY name');
  res.json(rows);
});
miscRouter.post('/terminals', requireSuperuser, async (req, res) => {
  const db = getPool();
  const { name, location } = req.body ?? {};
  if (!name?.trim()) { res.status(400).json({ error: 'Terminal name is required.' }); return; }
  const { rows } = await db.query('INSERT INTO terminals(name, location) VALUES($1,$2) RETURNING *', [name.trim(), location || null]);
  await audit(db, req.user, 'Registered scanning terminal', 'terminal', rows[0].id, { name });
  res.status(201).json(rows[0]);
});
miscRouter.patch('/terminals/:id', requireSuperuser, async (req, res) => {
  const { rows } = await getPool().query('UPDATE terminals SET status=$1 WHERE id=$2 RETURNING *', [req.body.status, req.params.id]);
  res.json(rows[0]);
});
miscRouter.get('/settings', async (_req, res) => {
  const { rows } = await getPool().query('SELECT key, value FROM settings ORDER BY key');
  res.json(Object.fromEntries(rows.map(r => [r.key, r.value])));
});
miscRouter.put('/settings/:key', requireSuperuser, async (req, res) => {
  const db = getPool();
  const newValue = req.body.value ?? req.body;
  await db.query('INSERT INTO settings(key, value) VALUES($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()', [req.params.key, JSON.stringify(newValue)]);
  if (req.params.key === 'work_schedules') setWorkSchedules(newValue);
  await audit(db, req.user, 'Updated setting', 'settings', req.params.key);
  res.json({ message: 'Setting saved.' });
});

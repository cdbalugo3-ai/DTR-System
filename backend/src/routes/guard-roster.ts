import { Router } from 'express';
import { getPool } from '../db/pool';
import { authenticate, requireSuperuser } from '../middleware/auth';
import { audit } from '../utils/helpers';
export const rosterRouter = Router();
rosterRouter.use(authenticate);
export const STANDARD_SLOTS = [
  ['00:00', '04:00'], ['04:00', '08:00'], ['08:00', '12:00'],
  ['12:00', '16:00'], ['16:00', '20:00'], ['20:00', '24:00'],
];
rosterRouter.get('/standard-slots', (_req, res) => res.json(STANDARD_SLOTS.map(([start, end]) => ({ start, end }))));
rosterRouter.get('/', async (req, res) => {
  const { date, from, to } = req.query as Record<string, string>;
  const db = getPool();
  let rows;
  if (date) rows = (await db.query(`SELECT s.*, e.full_name, e.employee_number FROM guard_duty_slots s JOIN employees e ON e.id=s.employee_id WHERE s.slot_date=$1 ORDER BY s.start_time`, [date])).rows;
  else rows = (await db.query(`SELECT s.*, e.full_name, e.employee_number FROM guard_duty_slots s JOIN employees e ON e.id=s.employee_id WHERE s.slot_date>=$1 AND s.slot_date<=$2 ORDER BY s.slot_date, s.start_time`, [from || '2000-01-01', to || '2999-12-31'])).rows;
  res.json(rows);
});
rosterRouter.post('/', requireSuperuser, async (req, res) => {
  const db = getPool();
  const { employeeId, date, startTime, endTime, post } = req.body ?? {};
  if (!employeeId || !date || !startTime || !endTime) { res.status(400).json({ error: 'Guard, date, start and end are required.' }); return; }
  const mins = (v: string) => { const [h, m] = String(v).split(':').map(Number); return h * 60 + (m || 0); };
  if (!/^([01]\d|2[0-4]):[0-5]\d$/.test(startTime) || !/^([01]\d|2[0-4]):[0-5]\d$/.test(endTime)) { res.status(400).json({ error: 'Start and end must be HH:MM, e.g. 08:00.' }); return; }
  if (mins(endTime) <= mins(startTime)) { res.status(400).json({ error: 'End time must be after start time. Overnight slots are not supported.' }); return; }
  const storedEnd = endTime === '24:00' ? '23:59:59' : endTime; // TIME columns/checks reject 24:00 in some engines
  const emp = await db.query('SELECT attendance_type FROM employees WHERE id=$1', [employeeId]);
  if (emp.rows[0]?.attendance_type !== 'guard') { res.status(400).json({ error: 'Only guard-type employees can be put on the roster.' }); return; }
  const { rows } = await db.query(
    'INSERT INTO guard_duty_slots(employee_id, slot_date, start_time, end_time, post, created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',
    [employeeId, date, startTime, storedEnd, post || null, req.user!.id]);
  await audit(db, req.user, 'Declared guard duty slot', 'guard_roster', rows[0].id, { employeeId, date, startTime, endTime });
  res.status(201).json(rows[0]);
});
rosterRouter.delete('/:id', requireSuperuser, async (req, res) => {
  const db = getPool();
  await db.query('DELETE FROM guard_duty_slots WHERE id=$1', [req.params.id]);
  await audit(db, req.user, 'Removed guard duty slot', 'guard_roster', req.params.id);
  res.json({ message: 'Slot removed.' });
});

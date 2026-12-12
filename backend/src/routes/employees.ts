import { Router } from 'express';
import { getPool } from '../db/pool';
import { authenticate, requireAdminOrSuperuser, requireSuperuser } from '../middleware/auth';
import { audit, validateEmployeeSync } from '../utils/helpers';
import { parseCsv, EMPLOYEE_CSV_TEMPLATE } from '../utils/csv';
export const employeesRouter = Router();
employeesRouter.use(authenticate);
async function deptId(db: any, name?: string | null): Promise<string | null> {
  if (!name?.trim()) return null;
  const { rows } = await db.query('SELECT id FROM departments WHERE lower(name)=lower($1)', [name.trim()]);
  if (rows.length) return rows[0].id;
  const d = await db.query('INSERT INTO departments(name) VALUES($1) RETURNING id', [name.trim()]);
  return d.rows[0].id;
}
employeesRouter.get('/', async (_req, res) => {
  const { rows } = await getPool().query(
    `SELECT e.*, d.name AS department_name FROM employees e LEFT JOIN departments d ON d.id=e.department_id ORDER BY e.full_name`);
  res.json(rows);
});
employeesRouter.get('/template', requireAdminOrSuperuser, (_req, res) => {
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="employee-template.csv"');
  res.send(EMPLOYEE_CSV_TEMPLATE);
});
employeesRouter.post('/', requireAdminOrSuperuser, async (req, res) => {
  const db = getPool();
  const { employeeNumber, fullName, department, position, employmentStatus, attendanceType, workSchedule } = req.body ?? {};
  if (!employeeNumber || !fullName) { res.status(400).json({ error: 'Employee number and full name are required.' }); return; }
  const err = validateEmployeeSync(employmentStatus || 'Regular', attendanceType || 'regular');
  if (err) { res.status(400).json({ error: err }); return; }
  if (workSchedule && !['regular', 'hs'].includes(workSchedule)) { res.status(400).json({ error: 'Work schedule must be regular or hs.' }); return; }
  try {
    const did = await deptId(db, department);
    const { rows } = await db.query(
      'INSERT INTO employees(employee_number, full_name, department_id, position, employment_status, attendance_type, work_schedule) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',
      [employeeNumber.trim(), fullName.trim(), did, position || null, employmentStatus || 'Regular', attendanceType || 'regular', workSchedule || 'regular']);
    await audit(db, req.user, 'Added employee', 'employee', rows[0].id, { employeeNumber });
    res.status(201).json(rows[0]);
  } catch (e: any) { res.status(400).json({ error: e.code === '23505' ? 'Employee number already exists.' : 'Could not add employee.' }); }
});
employeesRouter.post('/csv', requireAdminOrSuperuser, async (req, res) => {
  const db = getPool();
  const text: string = req.body?.csv || '';
  const rows = parseCsv(text);
  if (rows.length < 2) { res.status(400).json({ error: 'CSV is empty. Download the template first.' }); return; }
  const header = rows[0].map(h => h.trim().toLowerCase());
  const idx = (n: string) => header.indexOf(n);
  const results: any[] = [];
  for (const r of rows.slice(1)) {
    const rec = { employeeNumber: r[idx('employee_number')] ?? '', fullName: r[idx('full_name')] ?? '', department: r[idx('department')] ?? '',
      position: r[idx('position')] ?? '', employmentStatus: r[idx('employment_status')] || 'Regular', attendanceType: r[idx('attendance_type')] || 'regular' };
    if (!rec.employeeNumber || !rec.fullName) { results.push({ ...rec, ok: false, error: 'Missing employee number or full name.' }); continue; }
    const err = validateEmployeeSync(rec.employmentStatus, rec.attendanceType);
    if (err) { results.push({ ...rec, ok: false, error: err }); continue; }
    if (req.query.preview === '1') { results.push({ ...rec, ok: true }); continue; }
    try {
      const did = await deptId(db, rec.department);
      await db.query(`INSERT INTO employees(employee_number, full_name, department_id, position, employment_status, attendance_type) VALUES($1,$2,$3,$4,$5,$6)
        ON CONFLICT (employee_number) DO UPDATE SET full_name=EXCLUDED.full_name, department_id=EXCLUDED.department_id, position=EXCLUDED.position, employment_status=EXCLUDED.employment_status, attendance_type=EXCLUDED.attendance_type`,
        [rec.employeeNumber.trim(), rec.fullName.trim(), did, rec.position || null, rec.employmentStatus, rec.attendanceType]);
      results.push({ ...rec, ok: true });
    } catch (e: any) { results.push({ ...rec, ok: false, error: e.message }); }
  }
  if (req.query.preview !== '1') await audit(db, req.user, 'Imported employees by CSV', 'employee', undefined, { imported: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length });
  res.json({ imported: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, results });
});
employeesRouter.patch('/:id', requireSuperuser, async (req, res) => {
  const db = getPool();
  const cur = await db.query('SELECT * FROM employees WHERE id=$1', [req.params.id]);
  if (!cur.rows.length) { res.status(404).json({ error: 'Employee not found.' }); return; }
  const c = cur.rows[0];
  let employmentStatus = req.body.employmentStatus ?? c.employment_status;
  let attendanceType = req.body.attendanceType ?? c.attendance_type;
  if (req.body.employmentStatus && !req.body.attendanceType) {
    if (employmentStatus === 'Part-time' && attendanceType !== 'guard') attendanceType = 'part-time';
    if (employmentStatus === 'Regular' && attendanceType === 'part-time') attendanceType = 'regular';
  }
  if (req.body.attendanceType && !req.body.employmentStatus) {
    if (attendanceType === 'part-time') employmentStatus = 'Part-time';
    if (attendanceType === 'regular' && employmentStatus === 'Part-time') employmentStatus = 'Regular';
  }
  const err = validateEmployeeSync(employmentStatus, attendanceType);
  if (err) { res.status(400).json({ error: err }); return; }
  if (req.body.workSchedule && !['regular', 'hs'].includes(req.body.workSchedule)) { res.status(400).json({ error: 'Work schedule must be regular or hs.' }); return; }
  const did = req.body.department !== undefined ? await deptId(db, req.body.department) : c.department_id;
  const { rows } = await db.query(
    'UPDATE employees SET full_name=$1, department_id=$2, position=$3, employment_status=$4, attendance_type=$5, active=$6, work_schedule=$7, updated_at=now() WHERE id=$8 RETURNING *',
    [req.body.fullName ?? c.full_name, did, req.body.position ?? c.position, employmentStatus, attendanceType, req.body.active ?? c.active, req.body.workSchedule ?? c.work_schedule ?? 'regular', req.params.id]);
  await audit(db, req.user, 'Edited employee', 'employee', req.params.id, { employmentStatus, attendanceType });
  res.json(rows[0]);
});
employeesRouter.post('/:id/photo', requireAdminOrSuperuser, async (req, res) => {
  const db = getPool();
  const { photoData } = req.body ?? {};
  if (typeof photoData !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(photoData) || photoData.length > 700_000) {
    res.status(400).json({ error: 'Photo must be a PNG/JPEG/WebP image under about 500 KB.' }); return;
  }
  const cur = await db.query('SELECT full_name FROM employees WHERE id=$1', [req.params.id]);
  if (!cur.rows.length) { res.status(404).json({ error: 'Employee not found.' }); return; }
  await db.query('UPDATE employees SET photo_data=$1, updated_at=now() WHERE id=$2', [photoData, req.params.id]);
  await audit(db, req.user, 'Uploaded employee photo', 'employee', req.params.id, { fullName: cur.rows[0].full_name });
  res.json({ message: 'Photo saved.' });
});
employeesRouter.delete('/:id', requireAdminOrSuperuser, async (req, res) => {
  const db = getPool();
  const cur = await db.query('SELECT full_name, employee_number FROM employees WHERE id=$1', [req.params.id]);
  if (!cur.rows.length) { res.status(404).json({ error: 'Employee not found.' }); return; }
  await db.query('DELETE FROM employees WHERE id=$1', [req.params.id]); // cascades time entries, QR, roster, corrections
  await audit(db, req.user, 'Deleted employee', 'employee', req.params.id, { fullName: cur.rows[0].full_name, employeeNumber: cur.rows[0].employee_number });
  res.json({ message: 'Employee deleted.' });
});
employeesRouter.post('/:id/deactivate', requireSuperuser, async (req, res) => {
  const db = getPool();
  await db.query('UPDATE employees SET active=false, updated_at=now() WHERE id=$1', [req.params.id]);
  await audit(db, req.user, 'Deactivated employee', 'employee', req.params.id);
  res.json({ message: 'Employee deactivated.' });
});

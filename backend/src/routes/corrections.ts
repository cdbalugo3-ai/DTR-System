import { Router } from 'express';
import { getPool } from '../db/pool';
import { authenticate, requireSuperuser, requireAdminOrSuperuser } from '../middleware/auth';
import { audit } from '../utils/helpers';
export const correctionsRouter = Router();
correctionsRouter.use(authenticate);
correctionsRouter.get('/', async (req, res) => {
  const status = String(req.query.status || '');
  const { rows } = await getPool().query(
    `SELECT c.*, e.full_name, e.employee_number FROM correction_requests c JOIN employees e ON e.id=c.employee_id
     ${status ? 'WHERE c.status=$1' : ''} ORDER BY c.created_at DESC`, status ? [status] : []);
  res.json(rows);
});
correctionsRouter.post('/', requireAdminOrSuperuser, async (req, res) => {
  const db = getPool();
  const { employeeId, date, requestedCorrection, reason } = req.body ?? {};
  if (!employeeId || !date || !requestedCorrection || !reason) { res.status(400).json({ error: 'Employee, date, requested correction and reason are required.' }); return; }
  const { rows } = await db.query(
    'INSERT INTO correction_requests(employee_id, date, requested_correction, reason, created_by) VALUES($1,$2,$3,$4,$5) RETURNING *',
    [employeeId, date, requestedCorrection, reason, req.user!.id]);
  await audit(db, req.user, 'Recorded correction request', 'correction', rows[0].id, { employeeId, date });
  res.status(201).json(rows[0]);
});
// Superuser only: approve / reject, with remarks. Approved changes go in the audit log.
correctionsRouter.post('/:id/review', requireSuperuser, async (req, res) => {
  const db = getPool();
  const { status, remarks } = req.body ?? {};
  if (!['approved', 'rejected'].includes(status)) { res.status(400).json({ error: 'Status must be approved or rejected.' }); return; }
  const { rows } = await db.query(
    'UPDATE correction_requests SET status=$1, remarks=$2, reviewed_by=$3, reviewed_at=now() WHERE id=$4 RETURNING *',
    [status, remarks || null, req.user!.id, req.params.id]);
  if (!rows.length) { res.status(404).json({ error: 'Correction request not found.' }); return; }
  await audit(db, req.user, `Correction request ${status}`, 'correction', req.params.id, { remarks });
  res.json(rows[0]);
});

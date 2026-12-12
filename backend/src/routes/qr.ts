import { Router } from 'express';
import { getPool } from '../db/pool';
import { authenticate, requireAdminOrSuperuser, requireSuperuser } from '../middleware/auth';
import { audit } from '../utils/helpers';
import { newToken, payloadFor, hashToken, encryptToken, decryptToken } from '../services/qr';
export const qrRouter = Router();
qrRouter.use(authenticate);
qrRouter.get('/', requireAdminOrSuperuser, async (req, res) => {
  const db = getPool();
  const q = String(req.query.q || '').toLowerCase();
  const { rows } = await db.query(
    `SELECT e.id AS employee_id, e.employee_number, e.full_name, d.name AS department_name, q.id AS qr_id, q.created_at AS qr_created_at, q.revoked_at
     FROM employees e LEFT JOIN departments d ON d.id=e.department_id LEFT JOIN qr_credentials q ON q.employee_id=e.id AND q.revoked_at IS NULL
     WHERE e.active=true ORDER BY e.full_name`);
  res.json(rows.filter(r => !q || r.full_name.toLowerCase().includes(q) || r.employee_number.toLowerCase().includes(q)));
});
async function createQr(db: any, employeeId: string, employeeNumber: string) {
  const token = newToken();
  const { rows } = await db.query(
    `INSERT INTO qr_credentials(employee_id, token_hash, token_encrypted) VALUES($1,$2,$3)
     ON CONFLICT (employee_id) DO UPDATE SET token_hash=EXCLUDED.token_hash, token_encrypted=EXCLUDED.token_encrypted, created_at=now(), revoked_at=NULL RETURNING *`,
    [employeeId, hashToken(token), encryptToken(token)]);
  return { ...rows[0], payload: payloadFor(employeeNumber, token) };
}
qrRouter.post('/create/:employeeId', requireSuperuser, async (req, res) => {
  const db = getPool();
  const emp = await db.query('SELECT employee_number FROM employees WHERE id=$1', [req.params.employeeId]);
  if (!emp.rows.length) { res.status(404).json({ error: 'Employee not found.' }); return; }
  const qr = await createQr(db, req.params.employeeId, emp.rows[0].employee_number);
  await audit(db, req.user, 'Created QR credential', 'qr', qr.id, { employeeId: req.params.employeeId });
  res.status(201).json({ payload: qr.payload, createdAt: qr.created_at });
});
qrRouter.post('/create-bulk', requireSuperuser, async (_req, res) => {
  const db = getPool();
  const { rows } = await db.query(`SELECT e.id, e.employee_number FROM employees e LEFT JOIN qr_credentials q ON q.employee_id=e.id AND q.revoked_at IS NULL WHERE e.active=true AND q.id IS NULL`);
  const created = [];
  for (const e of rows) created.push({ employeeNumber: e.employee_number, ...(await createQr(db, e.id, e.employee_number)) });
  await audit(db, _req.user, 'Bulk-created QR credentials', 'qr', undefined, { count: created.length });
  res.status(201).json({ created: created.length, items: created.map(c => ({ employeeNumber: c.employeeNumber, payload: c.payload })) });
});
qrRouter.get('/view/:employeeId', requireAdminOrSuperuser, async (req, res) => {
  const db = getPool();
  const { rows } = await db.query('SELECT token_encrypted FROM qr_credentials WHERE employee_id=$1 AND revoked_at IS NULL', [req.params.employeeId]);
  const emp = await db.query('SELECT employee_number, full_name FROM employees WHERE id=$1', [req.params.employeeId]);
  if (!rows.length || !emp.rows.length) { res.status(404).json({ error: 'No QR for this employee yet. Create one first.' }); return; }
  res.json({ payload: payloadFor(emp.rows[0].employee_number, decryptToken(rows[0].token_encrypted)), employee: emp.rows[0] });
});
qrRouter.post('/revoke/:employeeId', requireSuperuser, async (req, res) => {
  const db = getPool();
  await db.query('UPDATE qr_credentials SET revoked_at=now() WHERE employee_id=$1', [req.params.employeeId]);
  await audit(db, req.user, 'Revoked QR credential', 'qr', undefined, { employeeId: req.params.employeeId });
  res.json({ message: 'QR revoked. The old QR no longer works.' });
});
qrRouter.post('/regenerate/:employeeId', requireSuperuser, async (req, res) => {
  const db = getPool();
  const emp = await db.query('SELECT employee_number FROM employees WHERE id=$1', [req.params.employeeId]);
  if (!emp.rows.length) { res.status(404).json({ error: 'Employee not found.' }); return; }
  const qr = await createQr(db, req.params.employeeId, emp.rows[0].employee_number);
  await audit(db, req.user, 'Regenerated QR credential (old token invalidated)', 'qr', qr.id, { employeeId: req.params.employeeId });
  res.json({ payload: qr.payload });
});

import { Router } from 'express';
import { getPool } from '../db/pool';
import { hashPassword, verifyPassword, passwordMeetsPolicy } from '../utils/password';
import { authenticate, requireSuperuser, requireSuperuserOrViewAs, signToken } from '../middleware/auth';
import { audit } from '../utils/helpers';
export const authRouter = Router();
// Login attempt limit: once the system is online, anyone can reach the
// sign-in page, so repeated wrong passwords for the same account from the
// same connection are paused. Keyed by IP + identifier so one person's
// mistakes (or an attacker elsewhere) don't lock out the whole school.
const LOGIN_MAX_FAILURES = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const loginFailures = new Map<string, { count: number; firstAt: number }>();
function loginKey(req: any, identifier: string) { return `${req.ip || 'unknown'}|${identifier.toLowerCase()}`; }
function loginBlocked(key: string): boolean {
  const entry = loginFailures.get(key);
  if (!entry) return false;
  if (Date.now() - entry.firstAt > LOGIN_WINDOW_MS) { loginFailures.delete(key); return false; }
  return entry.count >= LOGIN_MAX_FAILURES;
}
function recordLoginFailure(key: string) {
  const now = Date.now();
  const entry = loginFailures.get(key);
  if (!entry || now - entry.firstAt > LOGIN_WINDOW_MS) loginFailures.set(key, { count: 1, firstAt: now });
  else entry.count += 1;
}
authRouter.get('/status', async (_req, res) => {
  const { rows } = await getPool().query('SELECT COUNT(*)::int AS n FROM users');
  res.json({ setupRequired: rows[0].n === 0 });
});
authRouter.post('/setup', async (req, res) => {
  const db = getPool();
  const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM users');
  if (rows[0].n > 0) { res.status(409).json({ error: 'Setup already complete. Sign in instead.' }); return; }
  const { username, password, fullName } = req.body ?? {};
  if (!username || !password || !fullName) { res.status(400).json({ error: 'Username, password and full name are required.' }); return; }
  const bad = passwordMeetsPolicy(password); if (bad) { res.status(400).json({ error: bad }); return; }
  const hash = await hashPassword(password);
  const u = await db.query('INSERT INTO users(username, full_name, password_hash, role) VALUES($1,$2,$3,$4) RETURNING id, username, full_name, role',
    [username.trim(), fullName.trim(), hash, 'superuser']);
  await audit(db, { id: u.rows[0].id, fullName }, 'Superuser account created (first run)');
  res.status(201).json({ user: u.rows[0] });
});
authRouter.post('/login', async (req, res) => {
  const db = getPool();
  const { identifier, password, rememberMe } = req.body ?? {};
  if (!identifier || !password) { res.status(400).json({ error: 'Username or employee number and password are required.' }); return; }
  const key = loginKey(req, String(identifier).trim());
  if (loginBlocked(key)) { res.status(429).json({ error: 'Too many failed sign-in attempts. Wait 15 minutes, then try again.' }); return; }
  const { rows } = await db.query('SELECT * FROM users WHERE username=$1 OR employee_number=$1', [String(identifier).trim()]);
  const u = rows[0];
  if (!u) { recordLoginFailure(key); res.status(401).json({ error: 'No account was found for that username or employee number' }); return; }
  if (!u.active) { res.status(403).json({ error: 'This account has been deactivated. Contact the Superuser.' }); return; }
  if (!u.password_hash) { res.status(401).json({ error: 'No password has been set for this account yet. Contact the Superuser.' }); return; }
  if (!(await verifyPassword(password, u.password_hash))) { recordLoginFailure(key); res.status(401).json({ error: 'Wrong password' }); return; }
  loginFailures.delete(key);
  // User accounts exist so every employee has an account (and a QR). They
  // have no system access for now — employees scan at the terminal instead.
  if (u.role === 'user') { res.status(403).json({ error: 'This account has no system access yet. It is for QR purposes only.' }); return; }
  const user = { id: u.id, username: u.username, role: u.role, fullName: u.full_name, employeeNumber: u.employee_number };
  await audit(db, user, 'Signed in');
  res.json({ token: signToken(user, !!rememberMe), user });
});
authRouter.post('/forgot', async (req, res) => {
  const db = getPool();
  const { identifier } = req.body ?? {};
  if (!identifier) { res.status(400).json({ error: 'Enter your username or employee number.' }); return; }
  const { rows } = await db.query('SELECT id FROM users WHERE username=$1 OR employee_number=$1', [String(identifier).trim()]);
  await db.query('INSERT INTO password_reset_requests(identifier, user_id) VALUES($1,$2)', [String(identifier).trim(), rows[0]?.id ?? null]);
  await audit(db, undefined, 'Password reset requested', 'user', rows[0]?.id, { identifier });
  res.json({ message: 'Reset request recorded. The Superuser will help you reset your password.' });
});
authRouter.get('/me', authenticate, (req, res) => res.json({ user: req.user }));
authRouter.get('/users', authenticate, requireSuperuser, async (_req, res) => {
  const { rows } = await getPool().query('SELECT id, username, employee_number, full_name, role, active, created_at FROM users ORDER BY full_name');
  res.json(rows);
});
authRouter.post('/users', authenticate, requireSuperuser, async (req, res) => {
  const db = getPool();
  const { username, employeeNumber, fullName, password, role } = req.body ?? {};
  if (!username || !fullName || !password) { res.status(400).json({ error: 'Username, full name and password are required.' }); return; }
  if (role === 'superuser') { res.status(403).json({ error: 'Only the existing Superuser can hold that role. Create Admin, Guard or User accounts here.' }); return; }
  if (!['admin', 'guard', 'user'].includes(role)) { res.status(400).json({ error: 'Role must be admin, guard or user.' }); return; }
  if ((role === 'guard' || role === 'user') && !employeeNumber) { res.status(400).json({ error: 'Guard and User accounts need an employee number, so the account links to an employee record.' }); return; }
  if (employeeNumber) {
    const emp = await db.query('SELECT id FROM employees WHERE employee_number=$1 AND active=true', [String(employeeNumber).trim()]);
    if (!emp.rows.length) { res.status(400).json({ error: 'No active employee with that employee number.' }); return; }
  }
  const bad = passwordMeetsPolicy(password); if (bad) { res.status(400).json({ error: bad }); return; }
  try {
    const u = await db.query('INSERT INTO users(username, employee_number, full_name, password_hash, role) VALUES($1,$2,$3,$4,$5) RETURNING id, username, employee_number, full_name, role, active',
      [username.trim(), employeeNumber || null, fullName.trim(), await hashPassword(password), role]);
    await audit(db, req.user, `Created ${role} account`, 'user', u.rows[0].id, { username });
    res.status(201).json(u.rows[0]);
  } catch (e: any) { res.status(400).json({ error: e.code === '23505' ? 'Username or employee number already exists.' : 'Could not create account.' }); }
});
authRouter.patch('/users/:id', authenticate, requireSuperuser, async (req, res) => {
  const db = getPool();
  const { fullName, role, active, password } = req.body ?? {};
  const { rows } = await db.query('SELECT role FROM users WHERE id=$1', [req.params.id]);
  if (!rows.length) { res.status(404).json({ error: 'Account not found.' }); return; }
  if (rows[0].role === 'superuser' && role && role !== 'superuser') { res.status(403).json({ error: 'The Superuser account cannot be demoted.' }); return; }
  if (role === 'superuser') { res.status(403).json({ error: 'Cannot promote another user to Superuser.' }); return; }
  if (role && !['admin', 'guard', 'user'].includes(role)) { res.status(400).json({ error: 'Role must be admin, guard or user.' }); return; }
  const sets: string[] = []; const vals: any[] = []; let i = 1;
  if (fullName) { sets.push(`full_name=$${i++}`); vals.push(fullName); }
  if (role) { sets.push(`role=$${i++}`); vals.push(role); }
  if (typeof active === 'boolean') { sets.push(`active=$${i++}`); vals.push(active); }
  if (password) { const bad = passwordMeetsPolicy(password); if (bad) { res.status(400).json({ error: bad }); return; } sets.push(`password_hash=$${i++}`); vals.push(await hashPassword(password)); }
  if (!sets.length) { res.status(400).json({ error: 'Nothing to update.' }); return; }
  vals.push(req.params.id);
  const u = await db.query(`UPDATE users SET ${sets.join(', ')}, updated_at=now() WHERE id=$${i} RETURNING id, username, full_name, role, active`, vals);
  await audit(db, req.user, 'Updated user account', 'user', req.params.id, { fullName, role, active });
  res.json(u.rows[0]);
});
authRouter.post('/view-as', authenticate, requireSuperuserOrViewAs, async (req, res) => {
  const db = getPool();
  const { role } = req.body ?? {};
  if (!['superuser', 'admin', 'guard', 'user'].includes(role)) { res.status(400).json({ error: 'Role must be superuser, admin, guard or user.' }); return; }
  const { rows } = await db.query('SELECT * FROM users WHERE id=$1', [req.user!.id]);
  const u = rows[0];
  if (!u) { res.status(404).json({ error: 'Account not found.' }); return; }
  const user = { id: u.id, username: u.username, role: role as any, fullName: u.full_name, employeeNumber: u.employee_number,
    viewAs: role !== 'superuser', originalRole: 'superuser' as any };
  res.json({ token: signToken(user), user });
});
authRouter.post('/change-password', authenticate, async (req, res) => {
  const db = getPool();
  const { currentPassword, newPassword } = req.body ?? {};
  const bad = passwordMeetsPolicy(newPassword || ''); if (bad) { res.status(400).json({ error: bad }); return; }
  const { rows } = await db.query('SELECT password_hash FROM users WHERE id=$1', [req.user!.id]);
  if (!rows[0]?.password_hash || !(await verifyPassword(currentPassword, rows[0].password_hash))) { res.status(401).json({ error: 'Wrong password' }); return; }
  await db.query('UPDATE users SET password_hash=$1, updated_at=now() WHERE id=$2', [await hashPassword(newPassword), req.user!.id]);
  await audit(db, req.user, 'Changed own password');
  res.json({ message: 'Password changed.' });
});

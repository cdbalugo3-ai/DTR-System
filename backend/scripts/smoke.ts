// Smoke test: boot the API against the configured Postgres, create the
// Superuser via first-run, sign in, create an employee + QR, scan as a
// Guard, and check Daily Attendance + DTR totals agree.
import { createApp } from '../src/app';
import { getPool, runMigrations } from '../src/db/pool';
async function main() {
  await runMigrations(getPool());
  const app = createApp();
  const server = app.listen(0);
  const port = (server.address() as any).port;
  const base = `http://127.0.0.1:${port}`;
  const j = async (p: string, o: any = {}): Promise<any> => {
    const r = await fetch(base + p, { headers: { 'Content-Type': 'application/json', ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}) }, method: o.method || 'GET', body: o.body ? JSON.stringify(o.body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const status = await j('/api/auth/status');
  if (!status.body.setupRequired) { console.log('SMOKE: setup already done — skipping creation steps'); }
  else {
    const s = await j('/api/auth/setup', { method: 'POST', body: { username: 'superuser', password: 'SmokePass123', fullName: 'Smoke Superuser' } });
    console.log('setup', s.status);
  }
  const login = await j('/api/auth/login', { method: 'POST', body: { identifier: 'superuser', password: 'SmokePass123' } });
  const token = login.body.token; console.log('login', login.status, !!token);
  const guard = await j('/api/auth/users', { method: 'POST', token, body: { username: 'guard1', fullName: 'Guard One', password: 'GuardPass123', role: 'guard' } });
  console.log('create guard', guard.status);
  const gLogin = await j('/api/auth/login', { method: 'POST', body: { identifier: 'guard1', password: 'GuardPass123' } });
  const emp = await j('/api/employees', { method: 'POST', token, body: { employeeNumber: 'EMP-001', fullName: 'Juan Dela Cruz', department: 'IT Department', position: 'Instructor', employmentStatus: 'Regular', attendanceType: 'regular' } });
  console.log('create employee', emp.status, emp.body.employee_number);
  const qr = await j(`/api/qr/create/${emp.body.id}`, { method: 'POST', token });
  console.log('create QR', qr.status, !!qr.body.payload);
  const scan = await j('/api/scans', { method: 'POST', token: gLogin.body.token, body: { payload: qr.body.payload, slot: 'morning_in' } });
  console.log('scan as guard', scan.status, scan.body.status, scan.body.kind);
  const ov = await j('/api/attendance/overview', { token });
  console.log('overview', ov.body.total, 'total,', ov.body.present, 'present,', ov.body.absent, 'absent');
  const dtr = await j(`/api/dtr/employee/${emp.body.id}`, { token });
  console.log('dtr presentDays', dtr.body.presentDays, 'totalHours', dtr.body.totalHours);
  if (ov.body.present !== dtr.body.presentDays) throw new Error(`MISMATCH: overview present=${ov.body.present} vs DTR presentDays=${dtr.body.presentDays}`);
  console.log('SMOKE OK: Daily Attendance and DTR agree.');
  server.close(); process.exit(0);
}
main().catch(e => { console.error('SMOKE FAILED:', e); process.exit(1); });

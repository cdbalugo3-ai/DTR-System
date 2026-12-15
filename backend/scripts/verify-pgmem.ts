// Dev-only verification: run migrations + full API smoke flow against pg-mem
// (no real Postgres / docker in this sandbox). NOT for production.
import { newDb, DataType } from 'pg-mem';
import { setPool } from '../src/db/pool';
import { createApp } from '../src/app';
async function main() {
  const mem = newDb();
  // pg-mem lacks gen_random_uuid in some versions; register a fallback.
  const crypto = require('crypto');
  mem.public.registerFunction({ name: 'gen_random_uuid', returns: DataType.uuid, impure: true, implementation: () => crypto.randomUUID() });
  // pg-mem lacks to_char(date/time, text); register the two forms we use.
  mem.public.registerFunction({ name: 'to_char', args: [DataType.date, DataType.text], returns: DataType.text, implementation: (d: any) => new Date(d).toISOString().slice(0, 10) });
  mem.public.registerFunction({ name: 'to_char', args: [DataType.time, DataType.text], returns: DataType.text, implementation: (t: any) => String(t).slice(0, 8) });
  const pg: any = mem.adapters.createPg();
  const p = new pg.Pool();
  setPool(p);
  // pg-mem cannot CREATE EXTENSION pgcrypto; strip that one line for the
  // in-memory check only. Real Postgres runs the migration as written.
  const fs = require('fs'); const path = require('path');
  const migDir = path.join(__dirname, '..', 'db', 'migrations');
  for (const f of fs.readdirSync(migDir).filter((x: string) => x.endsWith('.sql')).sort()) {
    const sql = fs.readFileSync(path.join(migDir, f), 'utf8').replace(/CREATE EXTENSION[^;]+;/i, '');
    await p.query(sql);
  }
  const { rows } = await p.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1");
  console.log('tables:', rows.map((r: any) => r.table_name).join(', '));
  // Part-time/regular CHECK constraint check
  try {
    await p.query("INSERT INTO employees(employee_number, full_name, employment_status, attendance_type) VALUES('X1','Test','Part-time','regular')");
    console.log('CHECK CONSTRAINT FAILED TO FIRE (bad)');
  } catch { console.log('CHECK constraint OK: Part-time + regular refused'); }
  const app = createApp();
  const server = app.listen(0);
  const port = (server.address() as any).port;
  const base = `http://127.0.0.1:${port}`;
  const j = async (path: string, o: any = {}): Promise<any> => {
    const r = await fetch(base + path, { headers: { 'Content-Type': 'application/json', ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}) }, method: o.method || 'GET', body: o.body ? JSON.stringify(o.body) : undefined });
    const body = await r.json().catch(() => ({}));
    return { status: r.status, body };
  };
  console.log('setupRequired', (await j('/api/auth/status')).body);
  const setup = await j('/api/auth/setup', { method: 'POST', body: { username: 'superuser', password: 'SmokePass123', fullName: 'Smoke Superuser' } });
  console.log('setup', setup.status);
  const login = await j('/api/auth/login', { method: 'POST', body: { identifier: 'superuser', password: 'SmokePass123' } });
  console.log('login', login.status, !!login.body.token);
  const badPw = await j('/api/auth/login', { method: 'POST', body: { identifier: 'superuser', password: 'wrong' } });
  console.log('wrong password ->', badPw.status, JSON.stringify(badPw.body));
  const unknown = await j('/api/auth/login', { method: 'POST', body: { identifier: 'nobody', password: 'x' } });
  console.log('unknown user ->', unknown.status, JSON.stringify(unknown.body));
  const token = login.body.token;
  const guardEmp = await j('/api/employees', { method: 'POST', token, body: { employeeNumber: 'EMP-G01', fullName: 'Guard One', department: 'IT Department', position: 'Guard', employmentStatus: 'Regular', attendanceType: 'guard' } });
  console.log('create guard employee', guardEmp.status, guardEmp.body.employee_number);
  const guard = await j('/api/auth/users', { method: 'POST', token, body: { username: 'guard1', fullName: 'Guard One', employeeNumber: 'EMP-G01', password: 'GuardPass123', role: 'guard' } });
  console.log('create guard user (linked to EMP-G01)', guard.status);
  const guardQr = await j(`/api/qr/create/${guardEmp.body.id}`, { method: 'POST', token });
  console.log('create guard QR', guardQr.status, !!guardQr.body.payload);
  // Guard roster: guard-type employee can be declared; slot counts, and
  // before the slot ends with no scan yet the guard is not-yet-recorded.
  const manilaToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const slot = await j('/api/guard-roster', { method: 'POST', token, body: { employeeId: guardEmp.body.id, date: manilaToday, startTime: '00:00', endTime: '24:00', post: 'Gate 1' } });
  console.log('declare guard duty slot', slot.status);
  if (slot.status !== 201) throw new Error('guard roster add failed: ' + JSON.stringify(slot.body));
  const roster = await j(`/api/guard-roster?date=${manilaToday}`, { token });
  if (!roster.body.some((s: any) => s.employee_id === guardEmp.body.id)) throw new Error('declared slot missing from roster list');
  const ov0 = await j(`/api/attendance/overview?date=${manilaToday}`, { token });
  const gRow = ov0.body.perEmployee.find((e: any) => e.id === guardEmp.body.id);
  console.log('guard status before duty scan', gRow?.status);
  if (gRow?.status !== 'not-yet-recorded') throw new Error('guard with declared slot should be not-yet-recorded before slot end, got ' + gRow?.status);
  const admin = await j('/api/auth/users', { method: 'POST', token, body: { username: 'admin1', fullName: 'Admin One', password: 'AdminPass123', role: 'admin' } });
  const aLogin = await j('/api/auth/login', { method: 'POST', body: { identifier: 'admin1', password: 'AdminPass123' } });
  const gLogin = await j('/api/auth/login', { method: 'POST', body: { identifier: 'guard1', password: 'GuardPass123' } });
  const emp = await j('/api/employees', { method: 'POST', token, body: { employeeNumber: 'EMP-001', fullName: 'Juan Dela Cruz', department: 'IT Department', position: 'Instructor', employmentStatus: 'Regular', attendanceType: 'regular' } });
  console.log('create employee', emp.status, emp.body.employee_number);
  const badEmp = await j('/api/employees', { method: 'POST', token, body: { employeeNumber: 'EMP-002', fullName: 'Bad Case', employmentStatus: 'Part-time', attendanceType: 'regular' } });
  console.log('Part-time+regular employee ->', badEmp.status, JSON.stringify(badEmp.body));
  const qr = await j(`/api/qr/create/${emp.body.id}`, { method: 'POST', token });
  console.log('create QR', qr.status, !!qr.body.payload);
  const adminScan = await j('/api/scans', { method: 'POST', token: aLogin.body.token, body: { payload: qr.body.payload, slot: 'morning_in' } });
  console.log('ADMIN scan (must be 403) ->', adminScan.status, JSON.stringify(adminScan.body));
  const preCheckin = await j('/api/scans', { method: 'POST', token: gLogin.body.token, body: { payload: qr.body.payload, slot: 'morning_in' } });
  console.log('GUARD scan before check-in (must be 403) ->', preCheckin.status, JSON.stringify(preCheckin.body));
  if (preCheckin.status !== 403) throw new Error('Guard scanned without checking in!');
  const checkin = await j('/api/scans/guard-checkin', { method: 'POST', token: gLogin.body.token, body: { payload: guardQr.body.payload } });
  console.log('GUARD check-in (own QR) ->', checkin.status, checkin.body.message);
  if (checkin.status !== 201) throw new Error('Guard check-in failed');
  const scan = await j('/api/scans', { method: 'POST', token: gLogin.body.token, body: { payload: qr.body.payload, slot: 'morning_in' } });
  console.log('GUARD scan after check-in ->', scan.status, scan.body.status, scan.body.kind, scan.body.slot);
  const dup = await j('/api/scans', { method: 'POST', token: gLogin.body.token, body: { payload: qr.body.payload, slot: 'morning_in' } });
  console.log('duplicate scan ->', dup.status, dup.body.status);
  // "User" role: account exists (for the employee's QR) but has NO system
  // access — signing in must be rejected.
  const userAcc = await j('/api/auth/users', { method: 'POST', token, body: { username: 'user1', fullName: 'Juan Dela Cruz', employeeNumber: 'EMP-001', password: 'UserPass123', role: 'user' } });
  console.log('create user account', userAcc.status, JSON.stringify(userAcc.body));
  const uLogin = await j('/api/auth/login', { method: 'POST', body: { identifier: 'user1', password: 'UserPass123' } });
  console.log('USER sign-in (must be 403, no access) ->', uLogin.status, JSON.stringify(uLogin.body));
  if (uLogin.status !== 403) throw new Error('User account should have no system access!');
  // Guard logbook edit: the on-duty guard may correct an entry's time.
  const day = await j(`/api/attendance/day?date=${new Date().toISOString().slice(0, 10)}`, { token: gLogin.body.token });
  const entryId = day.body.guardLog?.[0]?.id;
  const edit = await j(`/api/attendance/entry/${entryId}`, { method: 'PATCH', token: gLogin.body.token, body: { time: '08:05' } });
  console.log('GUARD logbook edit ->', edit.status);
  if (edit.status !== 200) throw new Error('Guard logbook edit failed');
  const adminEdit = await j(`/api/attendance/entry/${entryId}`, { method: 'PATCH', token: aLogin.body.token, body: { time: '08:06' } });
  console.log('ADMIN logbook edit (must be 403) ->', adminEdit.status);
  if (adminEdit.status !== 403) throw new Error('Admin should not edit log entries!');
  const viewAs = await j('/api/auth/view-as', { method: 'POST', token, body: { role: 'user' } });
  console.log('SUPERUSER view-as user ->', viewAs.status, viewAs.body.user?.role, 'viewAs:', viewAs.body.user?.viewAs);
  if (viewAs.body.user?.role !== 'user' || !viewAs.body.user?.viewAs) throw new Error('View-as failed');
  // Switching views AGAIN from a viewed-as token (this was the 403 bug:
  // after viewing as Admin, the token says "admin", so a plain Superuser
  // check locked the user out of switching to Guard/User).
  const viewAs2 = await j('/api/auth/view-as', { method: 'POST', token: viewAs.body.token, body: { role: 'guard' } });
  console.log('VIEW-AS again, from viewed-as token ->', viewAs2.status, viewAs2.body.user?.role);
  if (viewAs2.status !== 200 || viewAs2.body.user?.role !== 'guard') throw new Error('Second view-as failed (403 bug)');
  const dept = await j('/api/departments', { method: 'POST', token, body: { name: 'Registrar' } });
  console.log('create department ->', dept.status, dept.body.name);
  const deptDel = await j(`/api/departments/${dept.body.id}`, { method: 'DELETE', token });
  console.log('delete department ->', deptDel.status);
  const ov = await j('/api/attendance/overview', { token });
  console.log('overview', ov.body.total, 'total,', ov.body.present, 'present,', ov.body.absent, 'absent, notYet', ov.body.notYetRecorded);
  const dtr = await j(`/api/dtr/employee/${emp.body.id}`, { token });
  console.log('dtr presentDays', dtr.body.presentDays, 'totalHours', dtr.body.totalHours);
  const rep = await j('/api/reports/monthly', { token });
  console.log('report monthly rows', rep.body.rows?.length, 'presentDays', rep.body.rows?.[0]?.presentDays);
  const cal = await j(`/api/attendance/calendar?year=${new Date().getFullYear()}&month=${new Date().getMonth() + 1}`, { token });
  const todayCal = cal.body.days?.find((d: any) => d.date === new Date().toISOString().slice(0, 10));
  console.log('calendar today', JSON.stringify(todayCal));
  if (todayCal && todayCal.present !== ov.body.present) throw new Error('MISMATCH calendar vs overview');
  if (ov.body.present !== dtr.body.presentDays) throw new Error(`MISMATCH overview ${ov.body.present} vs DTR ${dtr.body.presentDays}`);
  const repRow = rep.body.rows?.find((r: any) => r.employee?.employee_number === 'EMP-001');
  if (dtr.body.presentDays !== repRow?.presentDays) throw new Error('MISMATCH DTR vs report');
  console.log('PG-MEM VERIFICATION OK: overview / DTR / report agree.');
  server.close(); process.exit(0);
}
main().catch(e => { console.error('VERIFY FAILED:', e); process.exit(1); });

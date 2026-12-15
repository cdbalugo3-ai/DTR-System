// Shared derived-data service (derived_data_app_checks): dashboard,
// calendar, DTR and reports ALL call these functions over the same
// attendance_entries rows and the same selected date/period. No view
// computes its own totals.
import { Db } from '../db/pool';
import { AttendanceType, GuardSlot, TimeEntry, daySummary, monthSummary, scheduleFor, WorkSchedule } from './attendance-rules';
import { manilaDate, manilaTime, hhmmToMinutes, isWeekend } from '../utils/time';

export interface EmployeeRow { id: string; employee_number: string; full_name: string; department_id: string | null; department_name: string | null; position: string | null; employment_status: string; attendance_type: AttendanceType; active: boolean; work_schedule?: WorkSchedule | null; }
export function workScheduleOf(emp: EmployeeRow): WorkSchedule { return scheduleFor((emp as any).work_schedule, emp.department_name); }

export async function listEmployees(db: Db, activeOnly = true): Promise<EmployeeRow[]> {
  const { rows } = await db.query(
    `SELECT e.*, d.name AS department_name FROM employees e LEFT JOIN departments d ON d.id=e.department_id ${activeOnly ? 'WHERE e.active=true' : ''} ORDER BY e.full_name`);
  return rows;
}
export async function entriesFor(db: Db, employeeId: string, from: string, to: string): Promise<TimeEntry[]> {
  const { rows } = await db.query(
    `SELECT id, employee_id, to_char(work_date,'YYYY-MM-DD') AS work_date, kind, occurred_at, source, note, auto, attendance_slot AS slot FROM time_entries WHERE employee_id=$1 AND work_date>=$2 AND work_date<=$3 ORDER BY occurred_at`,
    [employeeId, from, to]);
  return rows;
}
export async function slotsFor(db: Db, employeeId: string, from: string, to: string): Promise<GuardSlot[]> {
  const { rows } = await db.query(
    `SELECT id, employee_id, to_char(slot_date,'YYYY-MM-DD') AS slot_date, to_char(start_time,'HH24:MI:SS') AS start_time, to_char(end_time,'HH24:MI:SS') AS end_time, post FROM guard_duty_slots WHERE employee_id=$1 AND slot_date>=$2 AND slot_date<=$3 ORDER BY slot_date, start_time`,
    [employeeId, from, to]);
  return rows;
}
export async function entriesForDate(db: Db, date: string): Promise<TimeEntry[]> {
  const { rows } = await db.query(
    `SELECT id, employee_id, to_char(work_date,'YYYY-MM-DD') AS work_date, kind, occurred_at, source, note, auto, attendance_slot AS slot FROM time_entries WHERE work_date=$1 ORDER BY occurred_at`, [date]);
  return rows;
}
export async function slotsForDate(db: Db, date: string): Promise<GuardSlot[]> {
  const { rows } = await db.query(
    `SELECT id, employee_id, to_char(slot_date,'YYYY-MM-DD') AS slot_date, to_char(start_time,'HH24:MI:SS') AS start_time, to_char(end_time,'HH24:MI:SS') AS end_time, post FROM guard_duty_slots WHERE slot_date=$1 ORDER BY start_time`, [date]);
  return rows;
}

/** Daily whole-company overview for one date — the dashboard's only source. */
export async function holidaysBetween(db: Db, from: string, to: string): Promise<Set<string>> {
  const { rows } = await db.query(`SELECT to_char(date,'YYYY-MM-DD') AS date FROM holidays WHERE date>=$1 AND date<=$2`, [from, to]);
  return new Set(rows.map((r: any) => r.date));
}
export async function dailyOverview(db: Db, date: string) {
  const employees = await listEmployees(db);
  const entries = await entriesForDate(db, date);
  const slots = await slotsForDate(db, date);
  const holiday = (await holidaysBetween(db, date, date)).has(date);
  const nonWorking = isWeekend(date) || holiday;
  const byEmp = new Map<string, TimeEntry[]>(); for (const e of entries) { const a = byEmp.get(e.employee_id) ?? []; a.push(e); byEmp.set(e.employee_id, a); }
  const slotEmp = new Set(slots.map(s => s.employee_id));
  let present = 0, absent = 0, notYet = 0, presentNoLogout = 0;
  const perEmployee = employees.map(emp => {
    const empSlots = slots.filter(x => x.employee_id === emp.id);
    const s = daySummary(date, emp.attendance_type, byEmp.get(emp.id) ?? [], empSlots, workScheduleOf(emp));
    if (emp.attendance_type === 'guard' && !slotEmp.has(emp.id)) { notYet++; return { ...emp, ...s, status: 'off-duty' as const }; }
    // Guard on declared duty today, no scan yet, slot not over: not yet
    // recorded — Absent only once the duty slot has ended with no time in.
    if (emp.attendance_type === 'guard' && empSlots.length && !(byEmp.get(emp.id) ?? []).length
        && date === manilaDate()
        && hhmmToMinutes(manilaTime()) < Math.max(...empSlots.map(x => hhmmToMinutes(x.end_time)))) {
      notYet++; return { ...emp, ...s, status: 'not-yet-recorded' as const };
    }
    if (s.countedPresent) present++;
    else if (s.status === 'absent' && nonWorking && emp.attendance_type !== 'guard') { notYet++; return { ...emp, ...s, status: 'off-duty' as const }; }
    else if (s.status === 'absent') absent++;
    else notYet++;
    if (s.presentNoLogout) presentNoLogout++;
    return { ...emp, ...s };
  });
  return { date, total: employees.length, present, absent, notYetRecorded: notYet, presentNoLogout, nonWorking, holiday, perEmployee };
}

/** Monthly summary for one employee — used by calendar, DTR and reports alike. */
export async function employeeMonth(db: Db, employee: EmployeeRow, year: number, month: number) {
  const from = `${year}-${String(month).padStart(2, '0')}-01`;
  const dim = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const to = `${year}-${String(month).padStart(2, '0')}-${String(dim).padStart(2, '0')}`;
  const entries = await entriesFor(db, employee.id, from, to);
  const slots = await slotsFor(db, employee.id, from, to);
  const byDate = new Map<string, TimeEntry[]>(); for (const e of entries) { const a = byDate.get(e.work_date) ?? []; a.push(e); byDate.set(e.work_date, a); }
  const slotsByDate = new Map<string, GuardSlot[]>(); for (const s of slots) { const a = slotsByDate.get(s.slot_date) ?? []; a.push(s); slotsByDate.set(s.slot_date, a); }
  return monthSummary(year, month, employee.attendance_type, byDate, slotsByDate, workScheduleOf(employee), await holidaysBetween(db, from, to));
}
export function todayManila(): string { return manilaDate(); }

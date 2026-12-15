// DTR builder — derives every DTR sheet from employeeMonth() (summary.ts),
// so DTR totals can never disagree with dashboard/calendar/reports.
import { EmployeeRow, employeeMonth } from './summary';
import { Db } from '../db/pool';
import { minutesToDuration, daysInMonth, isWeekend } from '../utils/time';

export async function buildDtr(db: Db, employee: EmployeeRow, year: number, month: number) {
  const m = await employeeMonth(db, employee, year, month);
  if (employee.attendance_type === 'part-time') {
    // Part-Time Log: one row per log entry, days with no logs omitted.
    const rows = m.days.flatMap(d => d.pairs.filter(p => p.timeIn).map(p => ({
      date: d.date, timeIn: p.timeIn, timeOut: p.timeOut, duration: p.timeOut ? minutesToDuration(p.durationMinutes) : '',
      note: p.note ?? '',
    })));
    return { kind: 'part-time-log' as const, employee, year, month, title: 'Part-Time Log', rows,
      presentDays: m.presentDays, totalMinutes: m.totalMinutes, totalHours: minutesToDuration(m.totalMinutes) };
  }
  const dim = daysInMonth(year, month);
  const rows = m.days.map(d => {
    // Pairs are slot-paired when entries carry a slot (morning pair first,
    // afternoon pair second); legacy entries fall back to order.
    const am = d.pairs.find(p => p.slotIn === 'morning_in') ?? d.pairs[0];
    const pm = d.pairs.find(p => p.slotIn === 'afternoon_in') ?? d.pairs[1];
    return { day: +d.date.slice(-2), date: d.date,
      amIn: am?.timeIn ?? '', amInLate: am?.inLate ?? false, amInOutOfWindow: am?.inOutOfWindow ?? false,
      amOut: am?.timeOut ?? '', amOutAuto: am?.autoOut ?? false, amOutOutOfWindow: am?.outOutOfWindow ?? false,
      pmIn: pm?.timeIn ?? '', pmInLate: pm?.inLate ?? false, pmInOutOfWindow: pm?.inOutOfWindow ?? false,
      pmOut: pm?.timeOut ?? '', pmOutOutOfWindow: pm?.outOutOfWindow ?? false,
      creditedMinutes: d.totalMinutes, actualMinutes: d.actualMinutes,
      remarks: d.nonWorking ? (d.holiday ? 'Holiday' : 'Weekend') : d.status === 'absent' ? 'Absent' : d.presentNoLogout ? 'Present — no log out yet' : '',
      dutySlot: '', status: d.status };
  });
  // Guard remarks carry the duty slot.
  if (employee.attendance_type === 'guard') {
    const { rows: slots } = await db.query(
      `SELECT to_char(slot_date,'YYYY-MM-DD') AS slot_date, to_char(start_time,'HH24:MI:SS') AS start_time, to_char(end_time,'HH24:MI:SS') AS end_time, post FROM guard_duty_slots WHERE employee_id=$1 AND slot_date>=$2 AND slot_date<=$3`,
      [employee.id, `${year}-${String(month).padStart(2, '0')}-01`, `${year}-${String(month).padStart(2, '0')}-${dim}`]);
    for (const r of rows) {
      const s = slots.filter((x: any) => x.slot_date === r.date);
      if (s.length) r.dutySlot = s.map((x: any) => `${x.start_time.slice(0, 5)}-${x.end_time.slice(0, 5)}${x.post ? ' (' + x.post + ')' : ''}`).join(', ');
    }
  }
  return { kind: 'day-grid' as const, employee, year, month, rows,
    presentDays: m.presentDays, absentDays: m.absentDays,
    totalMinutes: m.totalMinutes, totalHours: minutesToDuration(m.totalMinutes),
    actualMinutes: m.actualMinutes, actualHours: minutesToDuration(m.actualMinutes) };
}

/** Quincena summary: one row per employee, present/absent/hours for the month. */
export async function buildSummary(db: Db, employees: EmployeeRow[], year: number, month: number) {
  const out = [];
  for (const e of employees) {
    const m = await employeeMonth(db, e, year, month);
    out.push({ employee_number: e.employee_number, full_name: e.full_name, department: e.department_name,
      presentDays: m.presentDays, absentDays: m.absentDays, totalHours: minutesToDuration(m.totalMinutes) });
  }
  return out;
}

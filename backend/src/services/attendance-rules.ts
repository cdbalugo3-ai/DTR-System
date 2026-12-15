// THE single place attendance rules live. Manual encode, CSV import and
// QR scans must all call these functions — never re-implement the rules
// in a route. Derived views (dashboard / calendar / DTR / reports) all
// read the same `TimeEntry` rows and call `daySummary` / `monthSummary`.
//
// REGULAR RULES (2026-12-07, Teaching weekly schedules DEFERRED,
// Part-time College instructors PENDING):
// - Two fixed schedules, by employee work_schedule:
//   regular: 8:00–12:00 / 1:00–5:00 (College + all other departments)
//   hs:      7:00–12:00 / 1:00–5:00 (High School department)
// - Credited regular hours are capped at 8 per day. Actual paired time
//   is kept separately; a half-day with a missing Out credits 0.
// - Auto 12:00 PM AM Out is REMOVED. A missing Out stays blank.
// - Slot windows (scan must pick a slot; see validateSlot):
//   Morning In  start−2h … start+2h   (regular 6–10, hs 5–9)
//   Morning Out 10:30–12:30           (early = before 10:30, red)
//   Afternoon In 12:30–3:00
//   Afternoon Out 3:30–5:30           (no red; after 5:30 = not recorded)
// - Late = In after the scheduled start (8:00 / 7:00 morning, 1:00 PM
//   afternoon). Shown only as a small red circle badge, never a Late
//   column or statistic. Out-of-window = red background (log) / light
//   red background (DTR). The two marks are independent.
import { hhmmToMinutes, manilaDateTime, minutesToDuration, isWeekend } from '../utils/time';

export type AttendanceType = 'regular' | 'part-time' | 'guard';
export type WorkSchedule = 'regular' | 'hs';
export type EntryKind = 'in' | 'out';
export type Slot = 'morning_in' | 'morning_out' | 'afternoon_in' | 'afternoon_out';
export interface TimeEntry {
  id?: string; employee_id: string; work_date: string; // YYYY-MM-DD Manila
  kind: EntryKind; occurred_at: Date | string; source: 'manual' | 'csv' | 'scan';
  note?: string | null; auto?: boolean; slot?: Slot | null;
}
export interface GuardSlot {
  id?: string; employee_id: string; slot_date: string;
  start_time: string; end_time: string; post?: string | null;
}
export interface DayPair { timeIn: string | null; timeOut: string | null; autoOut: boolean; note?: string | null; durationMinutes: number; slotIn?: Slot | null; slotOut?: Slot | null; inLate?: boolean; inOutOfWindow?: boolean; outOutOfWindow?: boolean; }
export type DayStatus = 'present' | 'absent' | 'off-duty' | 'present-no-logout';

export const REGULAR_SCHEDULES: Record<WorkSchedule, { amStart: string; amEnd: string; pmStart: string; pmEnd: string; label: string }> = {
  regular: { amStart: '08:00', amEnd: '12:00', pmStart: '13:00', pmEnd: '17:00', label: 'Regular 8–12 / 1–5' },
  hs: { amStart: '07:00', amEnd: '12:00', pmStart: '13:00', pmEnd: '17:00', label: 'High School 7–12 / 1–5' },
};
// Working hours are editable by the Superuser (Settings -> Working hours),
// stored in the settings table and loaded at startup. Cutoffs below are
// derived from the schedule, never hard-coded times:
//   morning-out early  = amEnd − 90 min      (12:00 -> 10:30)
//   afternoon-in window = pmStart − 30 … +120 (13:00 -> 12:30–15:00)
//   morning-out cutoff = amEnd + 30           (12:00 -> 12:30)
//   afternoon-out cutoff = pmEnd + 30         (17:00 -> 17:30)
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export function setWorkSchedules(v: any): void {
  if (!v) return;
  for (const key of ['regular', 'hs'] as const) {
    const s = v[key]; if (!s) continue;
    for (const f of ['amStart', 'amEnd', 'pmStart', 'pmEnd'] as const) {
      if (typeof s[f] === 'string' && HHMM.test(s[f])) REGULAR_SCHEDULES[key][f] = s[f];
    }
    const r = REGULAR_SCHEDULES[key];
    REGULAR_SCHEDULES[key].label = key === 'hs'
      ? `High School ${r.amStart}–${r.amEnd} / ${r.pmStart}–${r.pmEnd}`
      : `Regular ${r.amStart}–${r.amEnd} / ${r.pmStart}–${r.pmEnd}`;
  }
}
export function getWorkSchedules(): Record<WorkSchedule, { amStart: string; amEnd: string; pmStart: string; pmEnd: string; label: string }> {
  return { regular: { ...REGULAR_SCHEDULES.regular }, hs: { ...REGULAR_SCHEDULES.hs } };
}
export function scheduleFor(workSchedule?: string | null, departmentName?: string | null): WorkSchedule {
  if (workSchedule === 'hs' || workSchedule === 'regular') return workSchedule;
  if (departmentName && /high\s*school|^hs\b/i.test(departmentName)) return 'hs';
  return 'regular';
}

export function hhmmOf(e: TimeEntry): string {
  const d = new Date(e.occurred_at);
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  const m: Record<string, string> = {}; for (const x of p) m[x.type] = x.value;
  return `${m.hour}:${m.minute}`;
}

/** Marks for one Regular entry: late (small red dot) and out-of-window (red background). */
export function marksFor(slot: Slot, hhmm: string, ws: WorkSchedule = 'regular'): { late: boolean; outOfWindow: boolean } {
  const s = REGULAR_SCHEDULES[ws]; const mins = hhmmToMinutes(hhmm);
  if (slot === 'morning_in') {
    const start = hhmmToMinutes(s.amStart);
    return { late: mins > start, outOfWindow: mins < start - 120 || mins > start + 120 };
  }
  if (slot === 'morning_out') {
    return { late: false, outOfWindow: mins < hhmmToMinutes(s.amEnd) - 90 };
  }
  if (slot === 'afternoon_in') {
    const start = hhmmToMinutes(s.pmStart);
    return { late: mins > start, outOfWindow: mins < start - 30 || mins > start + 120 };
  }
  return { late: false, outOfWindow: false }; // afternoon_out: no red, ever
}

/** Pair ordered in/out events into in->out pairs. Entries that carry a
 *  slot are paired by slot (morning_in+morning_out, afternoon_in+
 *  afternoon_out); entries without a slot fall back to order. A trailing
 *  `in` with no `out` stays open (Present — no log out yet). */
export function pairEntries(entries: TimeEntry[], ws: WorkSchedule = 'regular'): DayPair[] {
  const sorted = [...entries].sort((a, b) => +new Date(a.occurred_at) - +new Date(b.occurred_at));
  const slotted = sorted.filter(e => e.slot);
  if (slotted.length && slotted.length === sorted.length) {
    const bySlot = new Map(slotted.map(e => [e.slot!, e]));
    const mk = (inSlot: Slot, outSlot: Slot): DayPair | null => {
      const i = bySlot.get(inSlot); if (!i) return null;
      const o = bySlot.get(outSlot);
      const inM = marksFor(inSlot, hhmmOf(i), ws);
      const outM = o ? marksFor(outSlot, hhmmOf(o), ws) : { late: false, outOfWindow: false };
      return { timeIn: hhmmOf(i), timeOut: o ? hhmmOf(o) : null, autoOut: false, note: i.note ?? o?.note, durationMinutes: o ? Math.max(0, Math.round((+new Date(o.occurred_at) - +new Date(i.occurred_at)) / 60000)) : 0, slotIn: inSlot, slotOut: outSlot, inLate: inM.late, inOutOfWindow: inM.outOfWindow, outOutOfWindow: outM.outOfWindow };
    };
    return [mk('morning_in', 'morning_out'), mk('afternoon_in', 'afternoon_out')].filter(Boolean) as DayPair[];
  }
  const pairs: DayPair[] = []; let open: TimeEntry | null = null;
  for (const e of sorted) {
    if (e.kind === 'in') {
      if (open) pairs.push({ timeIn: hhmmOf(open), timeOut: null, autoOut: false, note: open.note, durationMinutes: 0, slotIn: open.slot, inLate: open.slot ? marksFor(open.slot, hhmmOf(open), ws).late : false, inOutOfWindow: open.slot ? marksFor(open.slot, hhmmOf(open), ws).outOfWindow : false });
      open = e;
    } else if (open) {
      const mins = Math.max(0, (+new Date(e.occurred_at) - +new Date(open.occurred_at)) / 60000);
      pairs.push({ timeIn: hhmmOf(open), timeOut: hhmmOf(e), autoOut: !!e.auto, note: open.note ?? e.note, durationMinutes: Math.round(mins), slotIn: open.slot, slotOut: e.slot, inLate: open.slot ? marksFor(open.slot, hhmmOf(open), ws).late : false, inOutOfWindow: open.slot ? marksFor(open.slot, hhmmOf(open), ws).outOfWindow : false, outOutOfWindow: e.slot ? marksFor(e.slot, hhmmOf(e), ws).outOfWindow : false });
      open = null;
    }
  }
  if (open) pairs.push({ timeIn: hhmmOf(open), timeOut: null, autoOut: false, note: open.note, durationMinutes: 0, slotIn: open.slot, inLate: open.slot ? marksFor(open.slot, hhmmOf(open), ws).late : false, inOutOfWindow: open.slot ? marksFor(open.slot, hhmmOf(open), ws).outOfWindow : false });
  return pairs;
}

/** Auto 12:00 out — REMOVED 2026-12-07. Kept as a function returning
 *  null so old callers/tests fail loudly instead of silently reviving it. */
export function autoNoonOut(_date: string, _entries: TimeEntry[]): TimeEntry | null { return null; }
export function entriesWithAutoOut(_date: string, _type: AttendanceType, entries: TimeEntry[]): TimeEntry[] { return entries; }

export function dayStatus(type: AttendanceType, entries: TimeEntry[], slots: GuardSlot[] = []): DayStatus {
  if (type === 'guard') {
    if (!slots.length) return 'off-duty';
    return entries.length ? 'present' : 'absent';
  }
  if (type === 'part-time') return entries.length ? 'present' : 'present';
  return entries.length ? 'present' : 'absent';
}
export function isPresentNoLogout(pairs: DayPair[]): boolean { return pairs.some(p => p.timeOut === null); }

export function daySummary(date: string, type: AttendanceType, rawEntries: TimeEntry[], slots: GuardSlot[] = [], ws: WorkSchedule = 'regular') {
  const entries = rawEntries;
  const pairs = pairEntries(entries, ws);
  const status = dayStatus(type, entries, slots);
  const countedPresent = type === 'part-time' ? rawEntries.length > 0 : status === 'present';
  const actualMinutes = pairs.reduce((s, p) => s + p.durationMinutes, 0);
  // Regular: credited hours cap at 8 per day (480 min). A half-day with
  // a missing Out credits 0 for that half — it is already 0 in pairs.
  const totalMinutes = type === 'regular' ? Math.min(actualMinutes, 480) : actualMinutes;
  return { date, status, countedPresent, pairs, totalMinutes, actualMinutes, totalHours: minutesToDuration(totalMinutes), actualHours: minutesToDuration(actualMinutes), hasEntries: rawEntries.length > 0, presentNoLogout: isPresentNoLogout(pairs) };
}

export function monthSummary(year: number, month: number, type: AttendanceType,
  entriesByDate: Map<string, TimeEntry[]>, slotsByDate: Map<string, GuardSlot[]> = new Map(), ws: WorkSchedule = 'regular',
  holidays: Set<string> = new Set()) {
  const days: (ReturnType<typeof daySummary> & { nonWorking: boolean; holiday: boolean })[] = [];
  const dim = new Date(Date.UTC(year, month, 0)).getUTCDate();
  for (let d = 1; d <= dim; d++) {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const holiday = holidays.has(date);
    // Weekends and holidays are non-working for Regular/Part-time.
    // Guards work by declared duty slot, weekends included.
    const nonWorking = type !== 'guard' && (isWeekend(date) || holiday);
    days.push({ ...daySummary(date, type, entriesByDate.get(date) ?? [], slotsByDate.get(date) ?? [], ws), nonWorking, holiday });
  }
  return {
    year, month,
    presentDays: days.filter(d => d.countedPresent).length,
    absentDays: days.filter(d => d.status === 'absent' && !d.nonWorking).length,
    totalMinutes: days.reduce((s, d) => s + d.totalMinutes, 0),
    actualMinutes: days.reduce((s, d) => s + d.actualMinutes, 0),
    days,
  };
}

export function guardOnDutyAt(at: Date, slots: GuardSlot[]): GuardSlot | null {
  const manila = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  const hhmm = hhmmOf({ employee_id: '', work_date: manila, kind: 'in', occurred_at: at, source: 'scan' });
  const mins = hhmmToMinutes(hhmm);
  for (const s of slots) {
    if (s.slot_date !== manila) continue;
    if (mins >= hhmmToMinutes(s.start_time) && mins < hhmmToMinutes(s.end_time)) return s;
  }
  return null;
}

/** Validate a slot-based Regular scan. Returns ok, or an error / a
 *  flagged-after-cutoff outcome (not recorded as an Out, but logged). */
export function validateSlot(slot: Slot, today: TimeEntry[], now: Date, ws: WorkSchedule = 'regular'): { ok: boolean; error?: string; flagged?: boolean; message?: string } {
  const mins = hhmmToMinutes(hhmmOf({ employee_id: '', work_date: '', kind: 'in', occurred_at: now, source: 'scan' }));
  const has = (s: Slot) => today.some(e => e.slot === s);
  if (has(slot)) return { ok: false, error: slot === 'morning_in' || slot === 'afternoon_in' ? 'Already Signed In' : 'Already Signed Out', message: `This employee already recorded ${slot.replace('_', ' ')} today.` };
  const s = REGULAR_SCHEDULES[ws];
  if (slot === 'morning_out' && mins > hhmmToMinutes(s.amEnd) + 30) return { ok: false, flagged: true, message: `Morning Out is past ${minutesToDuration(hhmmToMinutes(s.amEnd) + 30)} — no Morning Out recorded. The Superuser can add it manually.` };
  if (slot === 'afternoon_out' && mins > hhmmToMinutes(s.pmEnd) + 30) return { ok: false, flagged: true, message: `Afternoon Out is past ${minutesToDuration(hhmmToMinutes(s.pmEnd) + 30)} — no Afternoon Out recorded. The Superuser can add it manually.` };
  if (slot === 'morning_out' && !has('morning_in')) return { ok: false, error: 'Invalid sequence', message: 'Morning Out needs a Morning In first.' };
  if (slot === 'afternoon_out' && !has('afternoon_in')) return { ok: false, error: 'Invalid sequence', message: 'Afternoon Out needs an Afternoon In first.' };
  return { ok: true };
}

/** Suggest the next slot for the scan terminal, from time + records. */
export function suggestSlot(today: TimeEntry[], now: Date): Slot {
  const mins = hhmmToMinutes(hhmmOf({ employee_id: '', work_date: '', kind: 'in', occurred_at: now, source: 'scan' }));
  const has = (s: Slot) => today.some(e => e.slot === s);
  if (!has('morning_in')) return 'morning_in';
  if (!has('morning_out')) return mins >= hhmmToMinutes(REGULAR_SCHEDULES.regular.amEnd) + 30 ? 'afternoon_in' : 'morning_out';
  if (!has('afternoon_in')) return 'afternoon_in';
  return 'afternoon_out';
}

export function nextScanKind(today: TimeEntry[]): { kind: EntryKind; duplicate: 'already-in' | 'already-out' | null } {
  const pairs = pairEntries(today);
  const open = pairs.some(p => p.timeOut === null);
  if (open) return { kind: 'out', duplicate: null };
  return { kind: 'in', duplicate: null };
}
export function isDuplicateScan(today: TimeEntry[], now: Date): boolean {
  if (!today.length) return false;
  const last = [...today].sort((a, b) => +new Date(b.occurred_at) - +new Date(a.occurred_at))[0];
  return Math.abs(+now - +new Date(last.occurred_at)) < 60_000;
}

// All dates/times are Philippine time (Asia/Manila, UTC+8).
// Work dates are stored as DATE (YYYY-MM-DD in Manila); event times as
// timestamptz so ordering is unambiguous. Never use the server's local TZ.
export const MANILA_TZ = 'Asia/Manila';

export function manilaParts(d: Date = new Date()): { y: number; m: number; day: number; hh: number; mm: number; ss: number } {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: MANILA_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(d)) p[x.type] = x.value;
  return { y: +p.year, m: +p.month, day: +p.day, hh: +p.hour, mm: +p.minute, ss: +p.second };
}
export function manilaDate(d: Date = new Date()): string {
  const p = manilaParts(d);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}
export function manilaTime(d: Date = new Date()): string {
  const p = manilaParts(d);
  return `${String(p.hh).padStart(2, '0')}:${String(p.mm).padStart(2, '0')}`;
}
/** "2026-12-03" + "08:00" -> Date at that Manila wall-clock time. */
export function manilaDateTime(date: string, hhmm: string): Date {
  const [y, mo, da] = date.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  // Manila is UTC+8 year-round (no DST), so subtract 8h from UTC.
  return new Date(Date.UTC(y, mo - 1, da, h - 8, mi, 0));
}
export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}
export function minutesToDuration(mins: number): string {
  const h = Math.floor(mins / 60); const m = Math.round(mins % 60);
  return `${h}h ${String(m).padStart(2, '0')}m`;
}
export function format12h(hhmm: string | null): string {
  if (!hhmm) return '';
  let [h, m] = hhmm.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${ap}`;
}
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
export function isWeekend(date: string): boolean {
  const [y, mo, da] = date.split('-').map(Number);
  const dow = new Date(Date.UTC(y, mo - 1, da)).getUTCDay();
  return dow === 0 || dow === 6;
}
export function addDays(date: string, n: number): string {
  const [y, mo, da] = date.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1, da + n));
  return d.toISOString().slice(0, 10);
}

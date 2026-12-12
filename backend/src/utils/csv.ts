// Minimal CSV parse/serialise (quoted fields, commas, CRLF). No dependency.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cur = ''; let inQ = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQ) {
      if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
      else cur += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cur); cur = ''; rows.push(row); row = [];
    } else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim() !== ''));
}
export function toCsv(rows: (string | number | null)[][]): string {
  return rows.map(r => r.map(v => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\r\n') + '\r\n';
}
export const EMPLOYEE_CSV_TEMPLATE =
  'employee_number,full_name,department,position,employment_status,attendance_type\r\n' +
  'EMP-001,Juan Dela Cruz,IT Department,Instructor,Regular,regular\r\n';
export const ATTENDANCE_CSV_TEMPLATE =
  'employee_number,date,time_in,time_out,note\r\n' +
  'EMP-001,2026-12-03,08:00,17:00,\r\n';

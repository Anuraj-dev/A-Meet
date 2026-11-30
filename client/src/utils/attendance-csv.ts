import type { AttendanceRowDto } from '@a-meet/contracts';

// Cells starting with these are executed as formulas by spreadsheet apps.
const FORMULA = /^[=+\-@\t\r]/;

function cell(value: string | number): string {
  let s = String(value);
  if (FORMULA.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || s.startsWith("'") ? `"${s.replace(/"/g, '""')}"` : s;
}

export function attendanceToCsv(rows: AttendanceRowDto[]): string {
  const header = ['Name', 'Email', 'First joined', 'Last left', 'Minutes in meeting', 'Visits'];
  const lines = rows.map((r) => [
    r.name,
    r.email,
    new Date(r.firstJoinedAt).toISOString(),
    r.lastLeftAt === null ? 'Still here' : new Date(r.lastLeftAt).toISOString(),
    Math.round(r.totalMs / 60_000),
    r.visits,
  ].map(cell).join(','));
  return `${[header.join(','), ...lines].join('\r\n')}\r\n`;
}

export function downloadAttendance(rows: AttendanceRowDto[], roomId: string) {
  const blob = new Blob([attendanceToCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `a-meet-${roomId}-attendance.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

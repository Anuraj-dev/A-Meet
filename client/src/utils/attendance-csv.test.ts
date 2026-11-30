import { describe, expect, it } from 'vitest';
import { attendanceToCsv } from './attendance-csv';

const row = (extra = {}) => ({
  id: 'u1', name: 'Ada', email: 'ada@example.com', firstJoinedAt: Date.UTC(2026, 10, 29, 10, 0), lastLeftAt: Date.UTC(2026, 10, 29, 10, 45),
  totalMs: 45 * 60_000, visits: 1, present: false, ...extra,
});

describe('attendanceToCsv', () => {
  it('has a header and one line per attendee with minutes spent', () => {
    const csv = attendanceToCsv([row()]);
    const [header, line] = csv.trim().split('\r\n');
    expect(header).toBe('Name,Email,First joined,Last left,Minutes in meeting,Visits');
    expect(line).toContain('Ada,ada@example.com,2026-11-29T10:00:00.000Z,2026-11-29T10:45:00.000Z,45,1');
  });

  it('marks people still in the meeting', () => {
    expect(attendanceToCsv([row({ lastLeftAt: null, present: true })])).toContain(',Still here,');
  });

  it('quotes commas and quotes, and neutralizes spreadsheet formulas', () => {
    const csv = attendanceToCsv([row({ name: 'Smith, "Jo"' }), row({ name: '=HYPERLINK("x")' })]);
    expect(csv).toContain('"Smith, ""Jo"""');
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

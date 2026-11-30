import { afterEach, describe, expect, it } from 'vitest';
import { attendanceReport, clearAttendance, recordJoin, recordLeave } from '../src/rooms/attendance.js';

const ROOM = 'att-room';
const ada = { id: 'u-ada', name: 'Ada', email: 'ada@example.com', avatar: '' };
const bob = { id: 'u-bob', name: 'Bob', email: 'bob@example.com', avatar: '' };
afterEach(() => clearAttendance(ROOM));

describe('attendance', () => {
  it('sums each person\'s time across separate visits', () => {
    recordJoin(ROOM, ada, 0);
    recordLeave(ROOM, ada.id, 60_000);
    recordJoin(ROOM, ada, 120_000);
    recordLeave(ROOM, ada.id, 150_000);

    expect(attendanceReport(ROOM, 200_000)).toEqual([{
      id: 'u-ada', name: 'Ada', email: 'ada@example.com',
      firstJoinedAt: 0, lastLeftAt: 150_000, totalMs: 90_000, visits: 2, present: false,
    }]);
  });

  it('counts people still here up to now', () => {
    recordJoin(ROOM, bob, 10_000);
    expect(attendanceReport(ROOM, 70_000)[0]).toMatchObject({ totalMs: 60_000, present: true, lastLeftAt: null });
  });

  it('ignores a duplicate join while already present (second tab)', () => {
    recordJoin(ROOM, ada, 0);
    recordJoin(ROOM, ada, 5_000);
    recordLeave(ROOM, ada.id, 10_000);
    expect(attendanceReport(ROOM, 10_000)[0]).toMatchObject({ visits: 1, totalMs: 10_000 });
  });

  it('lists people in order of first arrival', () => {
    recordJoin(ROOM, bob, 5);
    recordJoin(ROOM, ada, 1);
    expect(attendanceReport(ROOM, 10).map((r) => r.name)).toEqual(['Ada', 'Bob']);
  });
});

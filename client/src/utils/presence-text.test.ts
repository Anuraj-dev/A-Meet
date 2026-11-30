import { describe, expect, it } from 'vitest';
import { describePresence } from './presence-text';

const p = (...names: string[]) => names.map((name) => ({ name, avatar: '' }));

describe('describePresence', () => {
  it.each([
    [p(), 0, 'No one else is here yet'],
    [p('Ada'), 1, 'Ada is in this call'],
    [p('Ada', 'Bob'), 2, 'Ada and Bob are in this call'],
    [p('Ada', 'Bob', 'Cy'), 3, 'Ada, Bob and Cy are in this call'],
    [p('Ada', 'Bob', 'Cy', 'Di'), 7, 'Ada, Bob and 5 others are in this call'],
  ])('%#', (present, count, text) => {
    expect(describePresence(present, count)).toBe(text);
  });
});

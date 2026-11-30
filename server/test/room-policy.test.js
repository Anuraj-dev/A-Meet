import { afterEach, describe, expect, it } from 'vitest';
import { clearPolicy, getPolicy, updatePolicy } from '../src/rooms/room-policy.js';

afterEach(() => clearPolicy('pol'));

describe('room policy', () => {
  it('starts permissive', () => {
    expect(getPolicy('pol')).toEqual({ allowChat: true, allowScreenShare: true, allowReactions: true });
  });

  it('applies partial updates and ignores junk', () => {
    expect(updatePolicy('pol', { allowChat: false, bogus: true, allowReactions: 'no' })).toEqual({
      allowChat: false, allowScreenShare: true, allowReactions: true,
    });
    expect(getPolicy('pol').allowChat).toBe(false);
  });
});

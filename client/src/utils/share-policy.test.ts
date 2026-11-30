import { describe, expect, it } from 'vitest';
import { shareBlockedReason } from './share-policy';

describe('shareBlockedReason', () => {
  it('blocks guests from presenting when the host has turned presenting off', () => {
    expect(shareBlockedReason({ isHost: false, allowScreenShare: false })).toBe('Presenting is turned off by the host');
  });

  it('lets the host present regardless of the policy', () => {
    expect(shareBlockedReason({ isHost: true, allowScreenShare: false })).toBeUndefined();
  });

  it('lets anyone present when presenting is allowed', () => {
    expect(shareBlockedReason({ isHost: false, allowScreenShare: true })).toBeUndefined();
  });
});

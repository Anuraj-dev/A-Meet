import { describe, expect, it } from 'vitest';
import { createSpeechDetector, rmsToDb } from './speech-detector';

describe('createSpeechDetector', () => {
  it('fires after sustained speech above the threshold', () => {
    const d = createSpeechDetector({ thresholdDb: -45, minSpeechMs: 600, cooldownMs: 20_000 });
    expect(d.feed(-30, 100, 0)).toBe(false);
    for (let t = 100; t < 500; t += 100) expect(d.feed(-30, 100, t)).toBe(false);
    expect(d.feed(-30, 100, 600)).toBe(true);
  });

  it('ignores background noise and lets brief silence decay the count', () => {
    const d = createSpeechDetector({ thresholdDb: -45, minSpeechMs: 600, cooldownMs: 20_000 });
    for (let t = 0; t < 3000; t += 100) expect(d.feed(-60, 100, t)).toBe(false);
    d.feed(-30, 300, 3300);
    for (let t = 3400; t < 5000; t += 100) d.feed(-60, 100, t);
    expect(d.feed(-30, 300, 5300)).toBe(false); // the earlier burst has decayed
  });

  it('respects the cooldown between hints', () => {
    const d = createSpeechDetector({ thresholdDb: -45, minSpeechMs: 200, cooldownMs: 20_000 });
    d.feed(-30, 100, 0);
    expect(d.feed(-30, 100, 100)).toBe(true);
    d.feed(-30, 100, 200);
    expect(d.feed(-30, 100, 300)).toBe(false);
    d.feed(-30, 100, 20_200);
    expect(d.feed(-30, 100, 20_300)).toBe(true);
  });
});

describe('rmsToDb', () => {
  it('maps silence to -Infinity-ish floor and full scale to 0', () => {
    expect(rmsToDb(0)).toBe(-100);
    expect(rmsToDb(1)).toBeCloseTo(0);
    expect(rmsToDb(0.1)).toBeCloseTo(-20);
  });
});

import { describe, expect, it } from 'vitest';
import { classifyQuality, summarizeStats } from './connection-quality';

const report = (entries: Array<Record<string, unknown>>) => new Map(entries.map((e, i) => [String(i), e]));

describe('classifyQuality', () => {
  it.each([
    [{ rttMs: 40, lossPct: 0 }, 'good'],
    [{ rttMs: 250, lossPct: 1 }, 'fair'],
    [{ rttMs: 60, lossPct: 4 }, 'fair'],
    [{ rttMs: 600, lossPct: 0 }, 'poor'],
    [{ rttMs: 50, lossPct: 12 }, 'poor'],
    [{ rttMs: null, lossPct: null }, 'unknown'],
  ])('%o → %s', (sample, expected) => {
    expect(classifyQuality(sample)).toBe(expected);
  });
});

describe('summarizeStats', () => {
  it('reads RTT from the selected candidate pair and loss from inbound RTP deltas', () => {
    const first = summarizeStats([report([
      { type: 'candidate-pair', state: 'succeeded', nominated: true, currentRoundTripTime: 0.08 },
      { type: 'inbound-rtp', id: 'a', packetsReceived: 100, packetsLost: 0 },
    ])], null);
    expect(first.sample.rttMs).toBe(80);

    const second = summarizeStats([report([
      { type: 'candidate-pair', state: 'succeeded', nominated: true, currentRoundTripTime: 0.1 },
      { type: 'inbound-rtp', id: 'a', packetsReceived: 190, packetsLost: 10 },
    ])], first.counters);
    // 10 lost out of 100 new packets in this window.
    expect(second.sample.lossPct).toBeCloseTo(10, 1);
  });

  it('falls back to remote-inbound fractionLost for what we send', () => {
    const { sample } = summarizeStats([report([
      { type: 'remote-inbound-rtp', fractionLost: 0.05, roundTripTime: 0.12 },
    ])], null);
    expect(sample.lossPct).toBeCloseTo(5);
    expect(sample.rttMs).toBe(120);
  });

  it('reports nothing measurable as unknown', () => {
    expect(summarizeStats([], null).sample).toEqual({ rttMs: null, lossPct: null });
  });
});

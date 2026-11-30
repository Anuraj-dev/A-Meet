export type Quality = 'good' | 'fair' | 'poor' | 'unknown';
export interface QualitySample { rttMs: number | null; lossPct: number | null }
type Counters = Map<string, { received: number; lost: number }>;
// Structural: RTCStatsReport and Map both fit.
export interface StatsLike { forEach(cb: (value: unknown) => void): void }

/** Thresholds roughly follow what makes a call audibly degrade. */
export function classifyQuality({ rttMs, lossPct }: QualitySample): Quality {
  if (rttMs === null && lossPct === null) return 'unknown';
  const rtt = rttMs ?? 0;
  const loss = lossPct ?? 0;
  if (rtt > 500 || loss > 8) return 'poor';
  if (rtt > 200 || loss > 2) return 'fair';
  return 'good';
}

/**
 * Collapse transport stats reports into one sample. Loss uses per-stream deltas
 * against the previous poll's counters (cumulative totals would hide new loss).
 */
export function summarizeStats(reports: StatsLike[], previous: Counters | null): { sample: QualitySample; counters: Counters } {
  const counters: Counters = new Map();
  const rtts: number[] = [];
  let newReceived = 0; let newLost = 0; let sawInbound = false;
  const remoteLoss: number[] = [];

  for (const report of reports) {
    report.forEach((value) => {
      const s = value as Record<string, unknown>;
      if (s.type === 'candidate-pair' && s.state === 'succeeded' && s.nominated && typeof s.currentRoundTripTime === 'number') {
        rtts.push(s.currentRoundTripTime * 1000);
      } else if (s.type === 'inbound-rtp' && typeof s.packetsReceived === 'number') {
        const id = String(s.id ?? counters.size);
        const lost = typeof s.packetsLost === 'number' ? Math.max(0, s.packetsLost) : 0;
        counters.set(id, { received: s.packetsReceived, lost });
        const before = previous?.get(id);
        if (before) {
          sawInbound = true;
          newReceived += Math.max(0, s.packetsReceived - before.received);
          newLost += Math.max(0, lost - before.lost);
        }
      } else if (s.type === 'remote-inbound-rtp') {
        if (typeof s.fractionLost === 'number') remoteLoss.push(s.fractionLost * 100);
        if (typeof s.roundTripTime === 'number') rtts.push(s.roundTripTime * 1000);
      }
    });
  }

  let lossPct: number | null = null;
  if (sawInbound && newReceived + newLost > 0) lossPct = (newLost / (newReceived + newLost)) * 100;
  if (remoteLoss.length) lossPct = Math.max(lossPct ?? 0, ...remoteLoss);
  const rttMs = rtts.length ? Math.round(Math.max(...rtts)) : null;
  return { sample: { rttMs, lossPct }, counters };
}

import { useEffect, useRef, useState } from 'react';
import { classifyQuality, summarizeStats, type Quality, type QualitySample } from '../utils/connection-quality';

import type { StatsLike } from '../utils/connection-quality';
const POLL_MS = 3000;

/** Poll WebRTC stats and expose a coarse quality signal (Meet-style bars). */
export function useConnectionQuality(
  getStats: () => Promise<StatsLike[]>,
  { onPoor }: { onPoor?: () => void } = {},
) {
  const [quality, setQuality] = useState<Quality>('unknown');
  const [sample, setSample] = useState<QualitySample>({ rttMs: null, lossPct: null });
  const latest = useRef({ getStats, onPoor });
  useEffect(() => { latest.current = { getStats, onPoor }; });

  useEffect(() => {
    let counters: ReturnType<typeof summarizeStats>['counters'] | null = null;
    let poorStreak = 0;
    let warned = false;
    let cancelled = false;
    const id = setInterval(async () => {
      let next: QualitySample = { rttMs: null, lossPct: null };
      try {
        const summary = summarizeStats(await latest.current.getStats(), counters);
        counters = summary.counters;
        next = summary.sample;
      } catch { /* transport closed mid-poll */ }
      if (cancelled) return;
      const q = classifyQuality(next);
      setSample(next);
      setQuality(q);
      if (q === 'poor') {
        poorStreak += 1;
        if (poorStreak >= 2 && !warned) { warned = true; latest.current.onPoor?.(); }
      } else if (q !== 'unknown') {
        poorStreak = 0;
        warned = false;
      }
    }, POLL_MS);
    return () => { cancelled = true; clearInterval(id); };
  }, []);

  return { quality, sample };
}

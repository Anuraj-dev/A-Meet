import { useEffect, useRef, useState } from 'react';

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

const TICK_MS = 1000;

/**
 * Per-speaker talk time (ms), derived from the SFU's active-speaker signal.
 * Re-renders once a second while someone is speaking so the live stretch shows.
 */
export function useTalkTime(activeSpeaker: string | null): Record<string, number> {
  const totals = useRef<Record<string, number>>({});
  const current = useRef<{ key: string | null; since: number }>({ key: null, since: 0 });
  const [snapshot, setSnapshot] = useState<Record<string, number>>({});

  useEffect(() => {
    const now = Date.now();
    const prev = current.current;
    if (prev.key) totals.current[prev.key] = (totals.current[prev.key] ?? 0) + (now - prev.since);
    current.current = { key: activeSpeaker, since: now };
    const publish = () => {
      const live = { ...totals.current };
      const c = current.current;
      if (c.key) live[c.key] = (live[c.key] ?? 0) + (Date.now() - c.since);
      setSnapshot(live);
    };
    publish();
    if (!activeSpeaker) return undefined;
    const id = setInterval(publish, TICK_MS);
    return () => clearInterval(id);
  }, [activeSpeaker]);

  return snapshot;
}

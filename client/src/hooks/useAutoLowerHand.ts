import { useEffect, useRef } from 'react';

const SPEAKING_MS = 3000;
const TICK_MS = 250;

/**
 * Meet-style: once you've talked for ~3s in total while your hand is up, it goes
 * down. Counted cumulatively because the SFU's speaker signal drops during the
 * natural pauses between phrases.
 */
export function useAutoLowerHand({ handRaised, speaking, lower }: { handRaised: boolean; speaking: boolean; lower: () => void }) {
  const lowerRef = useRef(lower);
  useEffect(() => { lowerRef.current = lower; });
  const spokenMs = useRef(0);

  useEffect(() => { if (!handRaised) spokenMs.current = 0; }, [handRaised]);

  useEffect(() => {
    if (!handRaised || !speaking) return undefined;
    const id = setInterval(() => {
      spokenMs.current += TICK_MS;
      if (spokenMs.current >= SPEAKING_MS) {
        spokenMs.current = 0;
        clearInterval(id);
        lowerRef.current();
      }
    }, TICK_MS);
    return () => clearInterval(id);
  }, [handRaised, speaking]);
}

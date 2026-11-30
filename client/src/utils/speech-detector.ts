interface Options { thresholdDb: number; minSpeechMs: number; cooldownMs: number }

export function rmsToDb(rms: number): number {
  return rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100;
}

/**
 * "Are you talking while muted?" — counts time above a level threshold (with
 * decay during silence so scattered noise doesn't add up) and fires at most
 * once per cooldown.
 */
export function createSpeechDetector({ thresholdDb, minSpeechMs, cooldownMs }: Options) {
  let spoken = 0;
  let lastFired = -Infinity;
  return {
    feed(levelDb: number, dtMs: number, now: number): boolean {
      // Speech during the cooldown doesn't count toward the next hint.
      if (now - lastFired < cooldownMs) { spoken = 0; return false; }
      spoken = levelDb > thresholdDb ? spoken + dtMs : Math.max(0, spoken - dtMs * 0.5);
      if (spoken >= minSpeechMs) {
        lastFired = now;
        spoken = 0;
        return true;
      }
      return false;
    },
    reset() { spoken = 0; },
  };
}

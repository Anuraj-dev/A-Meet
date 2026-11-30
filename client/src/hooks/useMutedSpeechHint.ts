import { useEffect, useRef } from 'react';
import { createSpeechDetector, rmsToDb } from '../utils/speech-detector';

const TICK_MS = 100;

/**
 * "You're muted" nudge. While muted, a LOCAL clone of the mic (the outgoing
 * track stays disabled and nothing is sent) is level-metered; sustained speech
 * calls onHint, at most once every 20 seconds.
 */
export function useMutedSpeechHint({ track, muted, onHint }: { track: MediaStreamTrack | null; muted: boolean; onHint: () => void }) {
  const hintRef = useRef(onHint);
  useEffect(() => { hintRef.current = onHint; });

  useEffect(() => {
    if (!muted || !track || typeof AudioContext === 'undefined') return undefined;
    let clone: MediaStreamTrack | null = null;
    let ctx: AudioContext | null = null;
    let id: ReturnType<typeof setInterval> | undefined;
    let removeWake = () => {};
    try {
      clone = track.clone();
      clone.enabled = true;
      ctx = new AudioContext();
      // Autoplay policy may start the context suspended (it would read silence).
      const audioCtx = ctx;
      const wake = () => { if (audioCtx.state === 'suspended') void audioCtx.resume().catch(() => {}); };
      wake();
      window.addEventListener('pointerdown', wake);
      window.addEventListener('keydown', wake);
      removeWake = () => { window.removeEventListener('pointerdown', wake); window.removeEventListener('keydown', wake); };
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(new MediaStream([clone])).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const detector = createSpeechDetector({ thresholdDb: -42, minSpeechMs: 700, cooldownMs: 20_000 });
      let now = 0;
      id = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i += 1) sum += buf[i] * buf[i];
        now += TICK_MS;
        if (detector.feed(rmsToDb(Math.sqrt(sum / buf.length)), TICK_MS, now)) hintRef.current();
      }, TICK_MS);
    } catch { /* metering unavailable — no hint, no harm */ }
    return () => {
      clearInterval(id);
      removeWake();
      clone?.stop();
      void ctx?.close().catch(() => {});
    };
  }, [muted, track]);
}

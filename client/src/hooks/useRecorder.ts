import { useCallback, useEffect, useRef, useState } from 'react';

const MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
];

export function pickRecordingMimeType(isSupported: (type: string) => boolean): string {
  return MIME_CANDIDATES.find((t) => { try { return isSupported(t); } catch { return false; } }) ?? '';
}

interface Options {
  /** Local microphone. It is mixed in as-is and stays owned by the call. */
  micTrack: MediaStreamTrack | null;
  /**
   * The call's mute state. The recording's mic input follows it from the first
   * sample, independent of the track's `enabled` flag (a muted join pauses the
   * SFU producer but leaves the raw track enabled).
   */
  micMuted?: boolean;
  /** Used in the downloaded file name, e.g. the meeting code. */
  fileBase: string;
  onStateChange?: (recording: boolean) => void;
  /**
   * Counts confirmed room joins (first join and every rejoin after a
   * reconnect). Each change re-announces an active recording, since a rejoin
   * starts the server from a clean slate and an announcement it rejected
   * (sent before the join landed) must be sent again.
   */
  joinEpoch?: number;
}

interface Session {
  recorder: MediaRecorder;
  display: MediaStream;
  ctx: AudioContext | null;
  micGate: GainNode | null;
  ended: boolean;
}

/** Open or shut the recording's mic input to match the call's mute state. */
function gateMic(gate: GainNode | null | undefined, muted: boolean) {
  if (gate) gate.gain.value = muted ? 0 : 1;
}

/** A start in flight (picker open); cancelled when the room goes away. */
interface PendingStart { cancelled: boolean }

/**
 * Local recording of the meeting tab: captures what you see (tiles, shared
 * screens, whiteboard) plus tab audio (everyone else) mixed with your mic, then
 * downloads a WebM when stopped. Nothing is uploaded.
 */
export function useRecorder({ micTrack, micMuted = false, fileBase, onStateChange, joinEpoch }: Options) {
  const supported = typeof window !== 'undefined'
    && typeof (globalThis as { MediaRecorder?: unknown }).MediaRecorder !== 'undefined'
    && Boolean(navigator.mediaDevices?.getDisplayMedia);
  const [recording, setRecording] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [error, setError] = useState('');
  const session = useRef<Session | null>(null);
  const pending = useRef<PendingStart | null>(null);
  const onChange = useRef(onStateChange);
  const mutedRef = useRef(micMuted);
  useEffect(() => { onChange.current = onStateChange; mutedRef.current = micMuted; });

  const teardown = useCallback((s: Session) => {
    s.display.getTracks().forEach((t) => t.stop());
    void s.ctx?.close().catch(() => {});
  }, []);

  /** Clear REC and announce `false` — once per session, whichever path ends it. */
  const finish = useCallback((s: Session) => {
    if (s.ended) return;
    s.ended = true;
    if (session.current === s) session.current = null;
    setRecording(false);
    setStartedAt(null);
    onChange.current?.(false);
  }, []);

  const end = useCallback((s: Session | null) => {
    if (!s) return;
    finish(s);
    if (s.recorder.state !== 'inactive') s.recorder.stop(); // onstop saves + releases
    else teardown(s);
  }, [finish, teardown]);

  const stop = useCallback(() => end(session.current), [end]);

  // The call's mute toggles gate the mic inside the recording mix.
  useEffect(() => {
    gateMic(session.current?.micGate, micMuted);
  }, [micMuted]);

  const start = useCallback(async (): Promise<string | null> => {
    if (session.current || pending.current || !supported) return null;
    const ticket: PendingStart = { cancelled: false };
    pending.current = ticket;
    setError('');
    let display: MediaStream;
    try {
      display = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30 },
        audio: true,
        // Chromium hints: offer this tab first and allow capturing it.
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
        systemAudio: 'include',
      } as DisplayMediaStreamOptions);
    } catch (err) {
      if (pending.current === ticket) pending.current = null;
      if (ticket.cancelled || (err as { name?: string })?.name === 'NotAllowedError') return null;
      setError("Couldn't start recording");
      return "Couldn't start recording";
    }
    if (pending.current === ticket) pending.current = null;
    // The room went away (left, or moved to a breakout) while the picker was open.
    if (ticket.cancelled) {
      display.getTracks().forEach((t) => t.stop());
      return null;
    }

    let ctx: AudioContext | null = null;
    let micGate: GainNode | null = null;
    let audioOut: MediaStreamTrack[] = [];
    const tabAudio = display.getAudioTracks();
    if (tabAudio.length || micTrack) {
      ctx = new AudioContext();
      const dest = ctx.createMediaStreamDestination();
      for (const t of tabAudio) ctx.createMediaStreamSource(new MediaStream([t])).connect(dest);
      if (micTrack) {
        micGate = ctx.createGain();
        gateMic(micGate, mutedRef.current); // set before wiring: silent from sample one when muted
        micGate.connect(dest);
        ctx.createMediaStreamSource(new MediaStream([micTrack])).connect(micGate);
      }
      audioOut = dest.stream.getAudioTracks();
    }
    const stream = new MediaStream([...display.getVideoTracks(), ...audioOut]);
    const mimeType = pickRecordingMimeType((t) => MediaRecorder.isTypeSupported(t));
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 2_500_000 } : undefined);
    } catch {
      setError('This browser cannot record the meeting');
      display.getTracks().forEach((t) => t.stop());
      void ctx?.close().catch(() => {});
      return 'This browser cannot record the meeting';
    }
    const chunks: Blob[] = [];
    const s: Session = { recorder, display, ctx, micGate, ended: false };
    recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
    // Manual stop, the browser stopping the recorder, and errors all land here.
    recorder.onstop = () => {
      teardown(s);
      finish(s);
      if (!chunks.length) return;
      const type = mimeType.split(';')[0] || 'video/webm';
      const blob = new Blob(chunks, { type });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      a.download = `a-meet-${fileBase}-${stamp}.${type === 'video/mp4' ? 'mp4' : 'webm'}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    };
    recorder.onerror = () => end(s);
    display.getVideoTracks()[0]?.addEventListener('ended', () => end(s));
    recorder.start(1000);
    session.current = s;
    setRecording(true);
    setStartedAt(Date.now());
    onChange.current?.(true);
    return null;
  }, [supported, micTrack, fileBase, end, finish, teardown]);

  // Every confirmed join (re)announces an active recording to the room.
  useEffect(() => {
    if (session.current) onChange.current?.(true);
  }, [joinEpoch]);

  // Leaving the room (or moving to another one) mid-recording still saves what
  // was captured, and invalidates a picker that is still open.
  useEffect(() => () => {
    if (pending.current) { pending.current.cancelled = true; pending.current = null; }
    end(session.current);
  }, [fileBase, end]);

  return { supported, recording, startedAt, error, start, stop };
}

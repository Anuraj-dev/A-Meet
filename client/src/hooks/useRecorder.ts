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
  /** Local microphone; its enabled state is respected, so muting mutes the recording. */
  micTrack: MediaStreamTrack | null;
  /** Used in the downloaded file name, e.g. the meeting code. */
  fileBase: string;
  onStateChange?: (recording: boolean) => void;
}

interface Session {
  recorder: MediaRecorder;
  display: MediaStream;
  ctx: AudioContext | null;
  extra: MediaStreamTrack[];
}

/**
 * Local recording of the meeting tab: captures what you see (tiles, shared
 * screens, whiteboard) plus tab audio (everyone else) mixed with your mic, then
 * downloads a WebM when stopped. Nothing is uploaded.
 */
export function useRecorder({ micTrack, fileBase, onStateChange }: Options) {
  const supported = typeof window !== 'undefined'
    && typeof (globalThis as { MediaRecorder?: unknown }).MediaRecorder !== 'undefined'
    && Boolean(navigator.mediaDevices?.getDisplayMedia);
  const [recording, setRecording] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [error, setError] = useState('');
  const session = useRef<Session | null>(null);
  const onChange = useRef(onStateChange);
  useEffect(() => { onChange.current = onStateChange; });

  const teardown = useCallback((s: Session) => {
    s.display.getTracks().forEach((t) => t.stop());
    s.extra.forEach((t) => t.stop());
    void s.ctx?.close().catch(() => {});
  }, []);

  const stop = useCallback(() => {
    const s = session.current;
    if (!s) return;
    session.current = null;
    if (s.recorder.state !== 'inactive') s.recorder.stop();
    else teardown(s);
    setRecording(false);
    setStartedAt(null);
    onChange.current?.(false);
  }, [teardown]);

  const start = useCallback(async (): Promise<string | null> => {
    if (session.current || !supported) return null;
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
      if ((err as { name?: string })?.name === 'NotAllowedError') return null;
      setError("Couldn't start recording");
      return "Couldn't start recording";
    }

    const extra: MediaStreamTrack[] = [];
    const audioIn = [...display.getAudioTracks()];
    if (micTrack) { const mic = micTrack.clone(); extra.push(mic); audioIn.push(mic); }
    let ctx: AudioContext | null = null;
    let audioOut: MediaStreamTrack[] = [];
    if (audioIn.length) {
      ctx = new AudioContext();
      const dest = ctx.createMediaStreamDestination();
      for (const t of audioIn) ctx.createMediaStreamSource(new MediaStream([t])).connect(dest);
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
      extra.forEach((t) => t.stop());
      void ctx?.close().catch(() => {});
      return 'This browser cannot record the meeting';
    }
    const chunks: Blob[] = [];
    const s: Session = { recorder, display, ctx, extra };
    recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
    recorder.onstop = () => {
      teardown(s);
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
    display.getVideoTracks()[0]?.addEventListener('ended', () => stop());
    recorder.start(1000);
    session.current = s;
    setRecording(true);
    setStartedAt(Date.now());
    onChange.current?.(true);
    return null;
  }, [supported, micTrack, fileBase, stop, teardown]);

  // Leaving the room mid-recording still saves what was captured.
  useEffect(() => () => { if (session.current) stop(); }, [stop]);

  return { supported, recording, startedAt, error, start, stop };
}

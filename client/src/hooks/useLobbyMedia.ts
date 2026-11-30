import { useCallback, useEffect, useRef, useState } from 'react';

// Your last camera/mic choice, reused next time (falls back if it's gone).
const DEVICES_KEY = 'ameet:devices';
interface SavedDevices { videoId?: string; audioId?: string }
function loadDevices(): SavedDevices {
  try { return JSON.parse(localStorage.getItem(DEVICES_KEY) ?? '{}') as SavedDevices; } catch { return {}; }
}
function saveDevice(patch: SavedDevices) {
  try { localStorage.setItem(DEVICES_KEY, JSON.stringify({ ...loadDevices(), ...patch })); } catch { /* private mode */ }
}

/** Prefer the saved device; if it was unplugged, use the default. */
async function acquire(kind: 'audio' | 'video', savedId?: string): Promise<MediaStream> {
  if (savedId) {
    try {
      return await navigator.mediaDevices.getUserMedia({ [kind]: { deviceId: { exact: savedId } } });
    } catch (err: unknown) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError') throw err;
    }
  }
  return navigator.mediaDevices.getUserMedia({ [kind]: true });
}

export function useLobbyMedia() {
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedVideoId, setSelectedVideoId] = useState('');
  const [selectedAudioId, setSelectedAudioId] = useState('');
  const [videoOn, setVideoOn] = useState(false);
  const [audioOn, setAudioOn] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const videoOnRef = useRef(false);
  const audioOnRef = useRef(false);

  const setVideoOnState = useCallback((next: boolean) => {
    videoOnRef.current = next;
    setVideoOn(next);
  }, []);
  const setAudioOnState = useCallback((next: boolean) => {
    audioOnRef.current = next;
    setAudioOn(next);
  }, []);

  async function enumerateAndUpdate(stream: MediaStream) {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const vDevs = devices.filter((d) => d.kind === 'videoinput');
    const aDevs = devices.filter((d) => d.kind === 'audioinput');
    setVideoDevices(vDevs);
    setAudioDevices(aDevs);

    const videoTrack = stream.getVideoTracks()[0];
    const audioTrack = stream.getAudioTracks()[0];

    if (videoTrack) {
      const settings = videoTrack.getSettings();
      setSelectedVideoId(settings.deviceId ?? vDevs[0]?.deviceId ?? '');
    } else if (vDevs.length) {
      setSelectedVideoId(vDevs[0].deviceId);
    }

    if (audioTrack) {
      const settings = audioTrack.getSettings();
      setSelectedAudioId(settings.deviceId ?? aDevs[0]?.deviceId ?? '');
    } else if (aDevs.length) {
      setSelectedAudioId(aDevs[0].deviceId);
    }
  }

  useEffect(() => {
    let cancelled = false;

    async function init() {
      const stream = new MediaStream();
      let deniedCount = 0;
      const saved = loadDevices();

      try {
        const a = await acquire('audio', saved.audioId);
        a.getAudioTracks().forEach((t) => stream.addTrack(t));
      } catch (err: unknown) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'NotFoundError') deniedCount++;
      }
      try {
        const v = await acquire('video', saved.videoId);
        v.getVideoTracks().forEach((t) => stream.addTrack(t));
      } catch (err: unknown) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'NotFoundError') deniedCount++;
      }
      if (deniedCount === 2) setPermissionDenied(true);

      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      stream.getTracks().forEach((t) => { t.enabled = false; });
      streamRef.current = stream;
      setPreviewStream(new MediaStream(stream.getTracks()));
      setVideoOnState(false);
      setAudioOnState(false);
      await enumerateAndUpdate(stream);
    }

    init();
    return () => { cancelled = true; };
  }, [setVideoOnState, setAudioOnState]);

  const setVideoDevice = useCallback(async (deviceId: string) => {
    setSelectedVideoId(deviceId);
    saveDevice({ videoId: deviceId });
    // Stop old video tracks.
    streamRef.current?.getVideoTracks().forEach((t) => { t.stop(); streamRef.current!.removeTrack(t); });
    try {
      const v = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: deviceId } } });
      v.getVideoTracks().forEach((t) => {
        t.enabled = videoOnRef.current;
        streamRef.current!.addTrack(t);
      });
      setVideoOnState(videoOnRef.current);
    } catch {
      setVideoOnState(false);
    }
    setPreviewStream(new MediaStream(streamRef.current!.getTracks()));
  }, [setVideoOnState]);

  const setAudioDevice = useCallback(async (deviceId: string) => {
    setSelectedAudioId(deviceId);
    saveDevice({ audioId: deviceId });
    streamRef.current?.getAudioTracks().forEach((t) => { t.stop(); streamRef.current!.removeTrack(t); });
    try {
      const a = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: deviceId } } });
      a.getAudioTracks().forEach((t) => {
        t.enabled = audioOnRef.current;
        streamRef.current!.addTrack(t);
      });
      setAudioOnState(audioOnRef.current);
    } catch {
      setAudioOnState(false);
    }
    if (streamRef.current) setPreviewStream(new MediaStream(streamRef.current.getTracks()));
  }, [setAudioOnState]);

  const toggleVideo = useCallback(() => {
    const tracks = streamRef.current?.getVideoTracks() ?? [];
    if (tracks.length === 0) return;
    const next = !tracks[0].enabled;
    tracks.forEach((t) => { t.enabled = next; });
    setVideoOnState(next);
  }, [setVideoOnState]);

  const toggleAudio = useCallback(() => {
    const tracks = streamRef.current?.getAudioTracks() ?? [];
    if (tracks.length === 0) return;
    const next = !tracks[0].enabled;
    tracks.forEach((t) => { t.enabled = next; });
    setAudioOnState(next);
  }, [setAudioOnState]);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  return {
    previewStream,
    videoDevices,
    audioDevices,
    selectedVideoId,
    selectedAudioId,
    videoOn,
    audioOn,
    permissionDenied,
    setVideoDevice,
    setAudioDevice,
    toggleVideo,
    toggleAudio,
    stop,
  };
}

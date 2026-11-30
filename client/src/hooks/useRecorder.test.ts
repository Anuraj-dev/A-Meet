/* eslint-disable @typescript-eslint/no-explicit-any */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pickRecordingMimeType, useRecorder } from './useRecorder';

class FakeTrack extends EventTarget {
  kind: string; stopped = false;
  constructor(kind: string) { super(); this.kind = kind; }
  stop() { this.stopped = true; }
  clone() { return new FakeTrack(this.kind); }
}
class FakeStream {
  tracks: FakeTrack[];
  constructor(tracks: FakeTrack[] = []) { this.tracks = tracks; }
  getTracks() { return this.tracks; }
  getVideoTracks() { return this.tracks.filter((t) => t.kind === 'video'); }
  getAudioTracks() { return this.tracks.filter((t) => t.kind === 'audio'); }
}
let recorders: any[] = [];
class FakeRecorder {
  static isTypeSupported = vi.fn((t: string) => t.startsWith('video/webm'));
  state = 'inactive'; ondataavailable: any; onstop: any; stream: any; options: any;
  constructor(stream: any, options: any) { this.stream = stream; this.options = options; recorders.push(this); }
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['x']) }); this.onstop?.(); }
}
const connect = vi.fn();
class FakeAudioContext {
  createMediaStreamDestination() { return { stream: new FakeStream([new FakeTrack('audio')]) }; }
  createMediaStreamSource() { return { connect }; }
  close = vi.fn(async () => {});
}

let displayVideo: FakeTrack;
beforeEach(() => {
  recorders = [];
  displayVideo = new FakeTrack('video');
  (globalThis as any).MediaStream = FakeStream;
  (globalThis as any).MediaRecorder = FakeRecorder;
  (globalThis as any).AudioContext = FakeAudioContext;
  (navigator as any).mediaDevices = {
    getDisplayMedia: vi.fn(async () => new FakeStream([displayVideo, new FakeTrack('audio')])),
  };
  URL.createObjectURL = vi.fn(() => 'blob:rec');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('useRecorder', () => {
  it('records the tab with mixed tab + mic audio and announces the state', async () => {
    const onStateChange = vi.fn();
    const mic = new FakeTrack('audio');
    const { result } = renderHook(() => useRecorder({ micTrack: mic as any, fileBase: 'abc-defg-hij', onStateChange }));

    await act(async () => { await result.current.start(); });

    expect(result.current.recording).toBe(true);
    expect(onStateChange).toHaveBeenCalledWith(true);
    expect(connect).toHaveBeenCalledTimes(2); // tab audio + mic
    expect(recorders[0].stream.getVideoTracks()).toEqual([displayVideo]);
    expect(recorders[0].options.mimeType).toMatch(/^video\/webm/);
  });

  it('stopping downloads a .webm and releases the capture', async () => {
    const onStateChange = vi.fn();
    const { result } = renderHook(() => useRecorder({ micTrack: null, fileBase: 'room', onStateChange }));
    await act(async () => { await result.current.start(); });

    act(() => result.current.stop());
    const downloaded = vi.mocked(HTMLAnchorElement.prototype.click).mock.contexts[0] as HTMLAnchorElement | undefined;

    expect(result.current.recording).toBe(false);
    expect(onStateChange).toHaveBeenLastCalledWith(false);
    expect(downloaded?.download).toMatch(/^a-meet-room-.*\.webm$/);
    expect(displayVideo.stopped).toBe(true);
  });

  it('stops when the user ends the capture from the browser UI', async () => {
    const { result } = renderHook(() => useRecorder({ micTrack: null, fileBase: 'room' }));
    await act(async () => { await result.current.start(); });
    act(() => { displayVideo.dispatchEvent(new Event('ended')); });
    expect(result.current.recording).toBe(false);
  });

  it('a failed capture resolves to an error message', async () => {
    (navigator.mediaDevices.getDisplayMedia as any).mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotReadableError' }));
    const { result } = renderHook(() => useRecorder({ micTrack: null, fileBase: 'room' }));
    let err: string | null = null;
    await act(async () => { err = await result.current.start(); });
    expect(err).toMatch(/couldn't start/i);
  });

  it('a cancelled picker leaves it idle with no error', async () => {
    (navigator.mediaDevices.getDisplayMedia as any).mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    const onStateChange = vi.fn();
    const { result } = renderHook(() => useRecorder({ micTrack: null, fileBase: 'room', onStateChange }));
    await act(async () => { await result.current.start(); });
    expect(result.current.recording).toBe(false);
    expect(result.current.error).toBe('');
    expect(onStateChange).not.toHaveBeenCalled();
  });

  it('reports unsupported browsers', () => {
    delete (globalThis as any).MediaRecorder;
    const { result } = renderHook(() => useRecorder({ micTrack: null, fileBase: 'room' }));
    expect(result.current.supported).toBe(false);
  });
});

describe('pickRecordingMimeType', () => {
  it('prefers vp9+opus webm when available', () => {
    expect(pickRecordingMimeType((t) => t === 'video/webm;codecs=vp9,opus' || t === 'video/webm')).toBe('video/webm;codecs=vp9,opus');
    expect(pickRecordingMimeType((t) => t === 'video/webm')).toBe('video/webm');
    expect(pickRecordingMimeType(() => false)).toBe('');
  });
});

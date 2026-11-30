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
  /** The browser stopping the recorder on its own (encoder failure, track loss). */
  nativeStop() { this.state = 'inactive'; this.onstop?.(); }
}
// A tiny model of the Web Audio graph. Every node remembers what it is wired
// to, so a test can ask "does my mic reach the recording's destination right
// now, and through an open gate?" -- a source that is created but never fully
// connected (mic -> gate -> destination) is not audible.
interface FakeNode {
  outputs: Set<FakeNode>;
  gain?: { value: number };
  track?: FakeTrack;
  isDestination?: boolean;
  stream?: FakeStream;
  connect: (target: FakeNode) => FakeNode;
}
/** Observes every wiring call as (from, to). */
const connect = vi.fn<(from: FakeNode, to: FakeNode) => void>();
let nodes: FakeNode[] = [];
function makeNode(extra: Partial<FakeNode>): FakeNode {
  const node: FakeNode = {
    outputs: new Set(),
    ...extra,
    connect: (target) => { node.outputs.add(target); connect(node, target); return target; },
  };
  nodes.push(node);
  return node;
}
class FakeAudioContext {
  createMediaStreamDestination() { return makeNode({ isDestination: true, stream: new FakeStream([new FakeTrack('audio')]) }); }
  createMediaStreamSource(stream: FakeStream) { return makeNode({ track: stream.getTracks()[0] }); }
  createGain() { return makeNode({ gain: { value: 1 } }); }
  close = vi.fn(async () => {});
}
const sourceNodes = () => nodes.filter((n) => n.track);
function reachesDestination(node: FakeNode, seen = new Set<FakeNode>()): boolean {
  if (node.isDestination) return true;
  if (seen.has(node)) return false;
  seen.add(node);
  if (node.gain && node.gain.value <= 0) return false;
  return [...node.outputs].some((next) => reachesDestination(next, seen));
}
/** Whether the given input track is audible in the recording mix. */
const audible = (track: FakeTrack) => sourceNodes().some((n) => n.track === track && reachesDestination(n));
/** Promise whose settlement the test controls (no timing races). */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

let displayVideo: FakeTrack;
beforeEach(() => {
  recorders = [];
  nodes = [];
  connect.mockClear();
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
    expect(audible(mic)).toBe(true); // tab audio + mic
    expect(sourceNodes()).toHaveLength(2);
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

  it('muting the call silences the mic in the recording, and unmuting brings it back', async () => {
    const mic = new FakeTrack('audio');
    const { result, rerender } = renderHook(
      ({ muted }) => useRecorder({ micTrack: mic as any, micMuted: muted, fileBase: 'room' }),
      { initialProps: { muted: false } },
    );
    await act(async () => { await result.current.start(); });
    expect(audible(mic)).toBe(true);

    rerender({ muted: true });
    expect(audible(mic)).toBe(false);

    rerender({ muted: false });
    expect(audible(mic)).toBe(true);
  });

  it('a recording started while muted never captures the mic until the call unmutes', async () => {
    const mic = new FakeTrack('audio');
    const gains: number[] = [];
    connect.mockImplementation((from, to) => { const gate = from.gain ?? to.gain; if (gate) gains.push(gate.value); });
    const { result, rerender } = renderHook(
      ({ muted }) => useRecorder({ micTrack: mic as any, micMuted: muted, fileBase: 'room' }),
      { initialProps: { muted: true } },
    );
    await act(async () => { await result.current.start(); });

    // Silent from the very first sample: the gate is shut before it is wired in.
    expect(gains[0]).toBe(0);
    expect(audible(mic)).toBe(false);
    rerender({ muted: false });
    expect(audible(mic)).toBe(true);
  });

  it('leaves the call mic running when the recording ends', async () => {
    const mic = new FakeTrack('audio');
    const { result } = renderHook(() => useRecorder({ micTrack: mic as any, micMuted: false, fileBase: 'room' }));
    await act(async () => { await result.current.start(); });
    act(() => result.current.stop());
    expect(mic.stopped).toBe(false);
  });

  it('a picker accepted after leaving the room releases the capture and never announces', async () => {
    const picked = deferred<FakeStream>();
    (navigator.mediaDevices.getDisplayMedia as any).mockReturnValueOnce(picked.promise);
    const onStateChange = vi.fn();
    const { result, unmount } = renderHook(() => useRecorder({ micTrack: null, fileBase: 'room', onStateChange }));

    let pending!: Promise<string | null>;
    act(() => { pending = result.current.start(); });
    unmount();
    const tabAudio = new FakeTrack('audio');
    await act(async () => { picked.resolve(new FakeStream([displayVideo, tabAudio])); await pending; });

    expect(displayVideo.stopped).toBe(true);
    expect(tabAudio.stopped).toBe(true);
    expect(recorders).toHaveLength(0);
    expect(onStateChange).not.toHaveBeenCalled();
  });

  it('a picker accepted after moving to another room releases the capture', async () => {
    const picked = deferred<FakeStream>();
    (navigator.mediaDevices.getDisplayMedia as any).mockReturnValueOnce(picked.promise);
    const onStateChange = vi.fn();
    const { result, rerender } = renderHook(
      ({ room }) => useRecorder({ micTrack: null, fileBase: room, onStateChange }),
      { initialProps: { room: 'main' } },
    );

    let pending!: Promise<string | null>;
    act(() => { pending = result.current.start(); });
    rerender({ room: 'breakout' });
    await act(async () => { picked.resolve(new FakeStream([displayVideo])); await pending; });

    expect(displayVideo.stopped).toBe(true);
    expect(result.current.recording).toBe(false);
    expect(onStateChange).not.toHaveBeenCalled();
  });

  it('moving to another room stops an active recording', async () => {
    const onStateChange = vi.fn();
    const { result, rerender } = renderHook(
      ({ room }) => useRecorder({ micTrack: null, fileBase: room, onStateChange }),
      { initialProps: { room: 'main' } },
    );
    await act(async () => { await result.current.start(); });
    rerender({ room: 'breakout' });
    expect(result.current.recording).toBe(false);
    expect(displayVideo.stopped).toBe(true);
    expect(onStateChange).toHaveBeenLastCalledWith(false);
  });

  it('ignores a second start while the picker is still open', async () => {
    const picked = deferred<FakeStream>();
    (navigator.mediaDevices.getDisplayMedia as any).mockReturnValueOnce(picked.promise);
    const { result } = renderHook(() => useRecorder({ micTrack: null, fileBase: 'room' }));

    let first!: Promise<string | null>;
    let second!: Promise<string | null>;
    act(() => { first = result.current.start(); second = result.current.start(); });
    await act(async () => { picked.resolve(new FakeStream([displayVideo])); await first; await second; });

    expect(navigator.mediaDevices.getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(recorders).toHaveLength(1);
  });

  it('a recorder the browser stops on its own clears REC, announces it, and allows a new start', async () => {
    const onStateChange = vi.fn();
    const { result } = renderHook(() => useRecorder({ micTrack: null, fileBase: 'room', onStateChange }));
    await act(async () => { await result.current.start(); });

    act(() => recorders[0].nativeStop());

    expect(result.current.recording).toBe(false);
    expect(onStateChange).toHaveBeenLastCalledWith(false);
    expect(displayVideo.stopped).toBe(true);
    displayVideo = new FakeTrack('video');
    (navigator.mediaDevices.getDisplayMedia as any).mockResolvedValueOnce(new FakeStream([displayVideo]));
    await act(async () => { await result.current.start(); });
    expect(result.current.recording).toBe(true);
  });

  it('a recorder error finalizes the recording exactly once', async () => {
    const onStateChange = vi.fn();
    const { result } = renderHook(() => useRecorder({ micTrack: null, fileBase: 'room', onStateChange }));
    await act(async () => { await result.current.start(); });

    act(() => { recorders[0].onerror?.(new Event('error')); });
    act(() => { recorders[0].nativeStop(); });
    act(() => result.current.stop());

    expect(result.current.recording).toBe(false);
    expect(onStateChange.mock.calls.filter(([on]) => on === false)).toHaveLength(1);
  });

  it('manual stop followed by the browser stop event announces false once', async () => {
    const onStateChange = vi.fn();
    const { result } = renderHook(() => useRecorder({ micTrack: null, fileBase: 'room', onStateChange }));
    await act(async () => { await result.current.start(); });
    act(() => result.current.stop());
    act(() => { displayVideo.dispatchEvent(new Event('ended')); });
    expect(onStateChange.mock.calls.filter(([on]) => on === false)).toHaveLength(1);
  });

  it('re-announces an active recording after every confirmed room join', async () => {
    const onStateChange = vi.fn();
    const { result, rerender } = renderHook(
      ({ joins }) => useRecorder({ micTrack: null, fileBase: 'room', onStateChange, joinEpoch: joins }),
      { initialProps: { joins: 1 } },
    );
    await act(async () => { await result.current.start(); });
    onStateChange.mockClear();

    rerender({ joins: 2 }); // reconnected and rejoined
    expect(onStateChange).toHaveBeenCalledTimes(1);
    expect(onStateChange).toHaveBeenLastCalledWith(true);

    rerender({ joins: 3 }); // again, whatever the room listed in between
    expect(onStateChange).toHaveBeenCalledTimes(2);
    expect(onStateChange).toHaveBeenLastCalledWith(true);
  });

  it('a rejected announcement is sent again after the next confirmed join', async () => {
    const delivered: boolean[] = [];
    let serverAccepts = false;
    const onStateChange = vi.fn((on: boolean) => { if (serverAccepts) delivered.push(on); });
    const { result, rerender } = renderHook(
      ({ joins }) => useRecorder({ micTrack: null, fileBase: 'room', onStateChange, joinEpoch: joins }),
      { initialProps: { joins: 1 } },
    );
    await act(async () => { await result.current.start(); }); // server errors: not in the room yet
    expect(delivered).toEqual([]);

    serverAccepts = true;
    rerender({ joins: 2 });
    expect(delivered).toEqual([true]);
  });

  it('does not announce on a join while idle or after the recording stopped', async () => {
    const onStateChange = vi.fn();
    const { result, rerender } = renderHook(
      ({ joins }) => useRecorder({ micTrack: null, fileBase: 'room', onStateChange, joinEpoch: joins }),
      { initialProps: { joins: 1 } },
    );
    rerender({ joins: 2 });
    expect(onStateChange).not.toHaveBeenCalled();

    await act(async () => { await result.current.start(); });
    act(() => result.current.stop());
    onStateChange.mockClear();
    rerender({ joins: 3 });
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

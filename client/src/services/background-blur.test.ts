import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { maskToAlpha } from './background-blur';

describe('maskToAlpha', () => {
  it('maps person confidence to alpha with a soft edge band', () => {
    const mask = new Float32Array([0, 0.2, 0.5, 0.8, 1]);
    const out = new Uint8ClampedArray(mask.length * 4);
    maskToAlpha(mask, out);
    const alphas = [3, 7, 11, 15, 19].map((i) => out[i]);
    expect(alphas[0]).toBe(0);
    expect(alphas[1]).toBe(0);          // below the edge band → background
    expect(alphas[2]).toBeGreaterThan(0);
    expect(alphas[2]).toBeLessThan(255); // inside the band → feathered
    expect(alphas[3]).toBe(255);
    expect(alphas[4]).toBe(255);
  });

  it('writes opaque white colour channels so it can be used as a mask', () => {
    const out = new Uint8ClampedArray(4);
    maskToAlpha(new Float32Array([1]), out);
    expect([...out]).toEqual([255, 255, 255, 255]);
  });
});

import { coverRect, BACKGROUND_PRESETS } from './background-blur';

describe('coverRect', () => {
  it('scales a wider image to cover the frame, centred', () => {
    // 200x100 image into a 100x100 frame → height-bound, cropped sides.
    expect(coverRect(200, 100, 100, 100)).toEqual({ x: -50, y: 0, w: 200, h: 100 });
  });
  it('scales a taller image to cover the frame, centred', () => {
    expect(coverRect(100, 200, 100, 50)).toEqual({ x: 0, y: -75, w: 100, h: 200 });
  });
});

describe('BACKGROUND_PRESETS', () => {
  it('has unique ids and labels and paints without throwing', () => {
    const ids = BACKGROUND_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    const calls: string[] = [];
    const ctx = new Proxy({}, {
      get: (_t, prop) => (prop === 'createLinearGradient' || prop === 'createRadialGradient'
        ? () => ({ addColorStop: () => calls.push('stop') })
        : () => calls.push(String(prop))),
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    for (const p of BACKGROUND_PRESETS) p.paint(ctx, 640, 360);
    expect(calls.length).toBeGreaterThan(0);
  });
});

// ── Frame pipeline (insertable streams path) ────────────────────────────────
const seg = vi.hoisted(() => ({ result: null as null | (() => unknown) }));
vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: async () => ({}) },
  ImageSegmenter: {
    createFromOptions: async () => ({
      segmentForVideo: () => {
        if (!seg.result) throw new Error('segmentation failed');
        return seg.result();
      },
    }),
  },
}));

describe('createBackgroundEffect frame pipeline', () => {
  const W = window as unknown as Record<string, unknown>;
  const G = globalThis as unknown as Record<string, unknown>;
  const saved: Record<string, unknown> = {};
  let emitted: Array<{ source: unknown }>;
  let cameraFrames: ReadableStreamDefaultController<unknown>;
  /** Settles once the generator's writable has received everything and closed. */
  let outputClosed: Promise<void>;

  beforeEach(() => {
    emitted = [];
    for (const k of ['MediaStreamTrackProcessor', 'MediaStreamTrackGenerator']) saved[k] = W[k];
    for (const k of ['VideoFrame', 'OffscreenCanvas']) saved[k] = G[k];
    const ctx = { drawImage: () => {}, putImageData: () => {}, filter: 'none', globalCompositeOperation: 'source-over', imageSmoothingEnabled: true };
    G.OffscreenCanvas = class { width: number; height: number; constructor(w: number, h: number) { this.width = w; this.height = h; } getContext() { return ctx; } };
    G.VideoFrame = class { source: unknown; constructor(source: unknown) { this.source = source; } close() {} };
    W.MediaStreamTrackProcessor = class {
      readable = new ReadableStream({ start: (c) => { cameraFrames = c; } });
    };
    let markClosed!: () => void;
    outputClosed = new Promise<void>((resolve) => { markClosed = resolve; });
    W.MediaStreamTrackGenerator = class {
      writable = new WritableStream({
        write: (frame: { source: unknown }) => { emitted.push(frame); },
        close: () => { markClosed(); },
      });
      stop() {}
    };
  });
  afterEach(() => {
    for (const k of ['MediaStreamTrackProcessor', 'MediaStreamTrackGenerator']) W[k] = saved[k];
    for (const k of ['VideoFrame', 'OffscreenCanvas']) G[k] = saved[k];
    seg.result = null;
  });

  const cameraFrame = () => ({ displayWidth: 64, displayHeight: 48, timestamp: 1, close: () => {} });
  /** Ends the camera input and waits until every frame has gone through the output. */
  const drain = async () => { cameraFrames.close(); await outputClosed; };

  it('never sends a raw camera frame when segmentation throws', async () => {
    const { createBackgroundEffect } = await import('./background-blur');
    const effect = await createBackgroundEffect({ mode: 'blur' });
    effect.apply({} as MediaStreamTrack);
    seg.result = null; // segmenter throws

    cameraFrames.enqueue(cameraFrame());
    await drain();

    expect(emitted).toHaveLength(0);
    effect.detach();
  });

  it('never sends a raw camera frame when segmentation returns no mask', async () => {
    const { createBackgroundEffect } = await import('./background-blur');
    const effect = await createBackgroundEffect({ mode: 'blur' });
    effect.apply({} as MediaStreamTrack);
    seg.result = () => ({ confidenceMasks: [], close: () => {} });

    cameraFrames.enqueue(cameraFrame());
    await drain();

    expect(emitted).toHaveLength(0);
    effect.detach();
  });

  it('sends the composited frame when segmentation succeeds', async () => {
    const { createBackgroundEffect } = await import('./background-blur');
    const effect = await createBackgroundEffect({ mode: 'blur' });
    effect.apply({} as MediaStreamTrack);
    seg.result = () => ({
      confidenceMasks: [{ width: 2, height: 2, getAsFloat32Array: () => new Float32Array(4) }],
      close: () => {},
    });
    const OrigImageData = G.ImageData;
    G.ImageData = class { data: Uint8ClampedArray; constructor(w: number, h: number) { this.data = new Uint8ClampedArray(w * h * 4); } };

    cameraFrames.enqueue(cameraFrame());
    await drain();
    G.ImageData = OrigImageData;

    expect(emitted).toHaveLength(1);
    effect.detach();
  });
});

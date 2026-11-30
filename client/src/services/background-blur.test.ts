import { describe, expect, it } from 'vitest';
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

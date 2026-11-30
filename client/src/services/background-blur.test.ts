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

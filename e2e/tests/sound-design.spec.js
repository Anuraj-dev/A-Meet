import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { test, expect } from '@playwright/test';

// Renders every UI sound in real Chromium (OfflineAudioContext) and checks the
// actual waveform: no clipping, clearly audible, rings out to silence, and the
// set sits at a consistent loudness. Set SOUND_WAV_DIR to also write .wav files.

const soundsEntry = fileURLToPath(new URL('../../client/src/services/sounds.ts', import.meta.url));

function bundle() {
  const out = buildSync({
    entryPoints: [soundsEntry], bundle: true, write: false, format: 'iife', globalName: 'AMeetSounds', platform: 'browser',
  });
  return out.outputFiles[0].text;
}

/** 16-bit stereo WAV from interleaved [L, R, L, R, ...] samples. */
function wav(interleaved, rate) {
  const n = interleaved.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  interleaved.forEach((v, i) => buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return buf;
}

test('every sound renders clean, audible, decaying and level-matched', async ({ page }) => {
  await page.goto('about:blank');
  await page.addScriptTag({ content: bundle() });
  const results = await page.evaluate(async () => {
    const S = window.AMeetSounds;
    const out = {};
    for (const name of S.SOUND_NAMES) {
      const rate = 48000;
      const c = new OfflineAudioContext(2, rate * 3, rate);
      S.scheduleSound(c, S.buildOutput(c), name);
      const buf = await c.startRendering();
      const l = buf.getChannelData(0); const r = buf.getChannelData(1);
      const mono = new Float32Array(l.length);
      let peak = 0; let sum = 0;
      for (let i = 0; i < l.length; i += 1) {
        mono[i] = (l[i] + r[i]) / 2;
        peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
        if (i < rate * 0.6) sum += mono[i] * mono[i];
      }
      let tail = 0;
      for (let i = l.length - rate * 0.1; i < l.length; i += 1) tail = Math.max(tail, Math.abs(mono[i]));
      const stereo = new Float32Array(rate * 2 * 2);
      for (let i = 0; i < rate * 2; i += 1) { stereo[2 * i] = l[i]; stereo[2 * i + 1] = r[i]; }
      out[name] = { peak, rms: Math.sqrt(sum / (rate * 0.6)), tail, samples: Array.from(stereo) };
    }
    return out;
  });

  const dir = process.env.SOUND_WAV_DIR;
  if (dir) mkdirSync(dir, { recursive: true });
  const peaks = [];
  for (const [name, r] of Object.entries(results)) {
    expect(r.peak, `${name} clips`).toBeLessThan(0.9);
    expect(r.peak, `${name} is too quiet`).toBeGreaterThan(0.05);
    expect(r.rms, `${name} has no body`).toBeGreaterThan(0.004);
    expect(r.tail, `${name} keeps ringing`).toBeLessThan(0.001);
    peaks.push(r.peak);
    if (dir) writeFileSync(join(dir, `${name}.wav`), wav(r.samples, 48000));
  }
  // Level-matched: the loudest cue is within ~12 dB of the quietest.
  expect(Math.max(...peaks) / Math.min(...peaks)).toBeLessThan(4);
});

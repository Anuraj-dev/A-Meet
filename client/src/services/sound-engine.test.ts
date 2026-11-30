import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SOUND_NAMES, SOUND_TIERS, measureLoudness, renderCue, type RenderedCue, type SoundName } from './sound-engine';

const SR = 48000;
const cues = new Map<SoundName, RenderedCue>(SOUND_NAMES.map((n) => [n, renderCue(n, SR)]));
const cue = (n: SoundName) => cues.get(n)!;

// ── analysis helpers ───────────────────────────────────────────────────────────
const mono = (c: RenderedCue) => c.left.map((v, i) => (v + c.right[i]) / 2);
const peak = (c: RenderedCue) => {
  let p = 0;
  for (let i = 0; i < c.left.length; i += 1) p = Math.max(p, Math.abs(c.left[i]), Math.abs(c.right[i]));
  return p;
};
const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-12));

/** Goertzel power of one frequency in [t0, t1) of a mono signal (Hann window). */
function power(x: Float32Array, t0: number, t1: number, freq: number): number {
  const a = Math.floor(t0 * SR); const b = Math.min(x.length, Math.floor(t1 * SR));
  const n = b - a; const w = (2 * Math.PI * freq) / SR; const k = 2 * Math.cos(w);
  let s1 = 0; let s2 = 0;
  for (let i = 0; i < n; i += 1) {
    const s = x[a + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))) + k * s1 - s2;
    s2 = s1; s1 = s;
  }
  return s1 * s1 + s2 * s2 - k * s1 * s2;
}

// Candidate notes: D major pentatonic (D E F# A B) from D4 to D7.
const PENTA = [2, 4, 6, 9, 11];
const CANDIDATES: number[] = [];
for (let midi = 62; midi <= 98; midi += 1) if (PENTA.includes(midi % 12)) CANDIDATES.push(440 * 2 ** ((midi - 69) / 12));
const midiOf = (f: number) => 69 + 12 * Math.log2(f / 440);
/** Strongest in-key note sounding in a window. */
function dominant(x: Float32Array, t0: number, t1: number): number {
  let best = 0; let bestP = -1;
  for (const f of CANDIDATES) { const p = power(x, t0, t1, f); if (p > bestP) { bestP = p; best = f; } }
  return best;
}

/** Radix-2 magnitude spectrum (Hann), zero-padded. */
function spectrum(x: Float32Array): { mag: Float64Array; binHz: number } {
  let n = 1; while (n < x.length) n <<= 1;
  const re = new Float64Array(n); const im = new Float64Array(n);
  for (let i = 0; i < x.length; i += 1) re[i] = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (x.length - 1)));
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len; const wr = Math.cos(ang); const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1; let ci = 0;
      for (let j = 0; j < len / 2; j += 1) {
        const ar = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci;
        const ai = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
        re[i + j + len / 2] = re[i + j] - ar; im[i + j + len / 2] = im[i + j] - ai;
        re[i + j] += ar; im[i + j] += ai;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  const mag = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i += 1) mag[i] = Math.hypot(re[i], im[i]);
  return { mag, binHz: SR / n };
}

function inKeyOrHarmonic(freq: number): boolean {
  for (let h = 1; h <= 6; h += 1) {
    const m = midiOf(freq / h);
    if (Math.abs(m - Math.round(m)) * 100 < 25 && PENTA.includes(((Math.round(m) % 12) + 12) % 12)) return true;
  }
  return false;
}

// ── tests ──────────────────────────────────────────────────────────────────────
describe('sound engine — rendered cues', () => {
  it('renders every cue as a short stereo buffer at the requested rate', () => {
    for (const name of SOUND_NAMES) {
      const c = cue(name);
      expect(c.sampleRate).toBe(SR);
      expect(c.left.length).toBe(c.right.length);
      expect(c.left.length / SR, name).toBeGreaterThan(0.2);
      expect(c.left.length / SR, name).toBeLessThanOrEqual(2.2);
      expect(c.left.every(Number.isFinite) && c.right.every(Number.isFinite), name).toBe(true);
    }
  });

  it('is deterministic — the same cue renders identically every time', () => {
    const again = renderCue('join', SR);
    expect(Array.from(again.left)).toEqual(Array.from(cue('join').left));
  });

  it('variations differ slightly but keep the same loudness and length', () => {
    const a = renderCue('message', SR, 0); const b = renderCue('message', SR, 1);
    expect(Array.from(a.left.slice(0, 4000))).not.toEqual(Array.from(b.left.slice(0, 4000)));
    expect(Math.abs(measureLoudness(a) - measureLoudness(b))).toBeLessThan(0.5);
    expect(Math.abs(a.left.length - b.left.length) / SR).toBeLessThan(0.15);
  });

  it('never clips: true peak stays at or below -1 dBFS', () => {
    for (const name of SOUND_NAMES) expect(db(peak(cue(name))), name).toBeLessThanOrEqual(-1);
  });

  it('is loudness-matched: each cue lands within 1 LU of its tier target', () => {
    for (const name of SOUND_NAMES) {
      const target = SOUND_TIERS[name];
      expect(Math.abs(measureLoudness(cue(name)) - target), name).toBeLessThan(1);
    }
  });

  it('keeps a clear hierarchy: the knock is loudest, toggles and reactions are the quietest', () => {
    const l = (n: SoundName) => measureLoudness(cue(n));
    for (const n of ['join', 'message', 'raiseHand'] as SoundName[]) {
      expect(l('knock')).toBeGreaterThan(l(n) + 1.5);
      expect(l(n)).toBeGreaterThan(l('toggleOn') + 2.5);
      expect(l(n)).toBeGreaterThan(l('reaction') + 2.5);
    }
  });

  it('starts from silence and ends in silence (no clicks)', () => {
    for (const name of SOUND_NAMES) {
      const c = cue(name);
      expect(Math.abs(c.left[0]) + Math.abs(c.right[0]), name).toBeLessThan(1e-3);
      const tail = Math.floor(0.02 * SR);
      let p = 0;
      for (let i = c.left.length - tail; i < c.left.length; i += 1) p = Math.max(p, Math.abs(c.left[i]), Math.abs(c.right[i]));
      expect(db(p), name).toBeLessThan(-60);
    }
  });

  it('has no DC offset and no rumble or harsh top end', () => {
    for (const name of SOUND_NAMES) {
      const x = mono(cue(name));
      const mean = x.reduce((s, v) => s + v, 0) / x.length;
      expect(Math.abs(mean), name).toBeLessThan(1e-3);
      const { mag, binHz } = spectrum(x);
      let total = 0; let low = 0; let high = 0;
      for (let i = 1; i < mag.length; i += 1) {
        const e = mag[i] ** 2; const f = i * binHz;
        total += e; if (f < 120) low += e; if (f > 8000) high += e;
      }
      expect(low / total, `${name} rumble`).toBeLessThan(0.03);
      expect(high / total, `${name} harshness`).toBeLessThan(0.02);
    }
  });

  it('is genuinely stereo but mono-compatible', () => {
    for (const name of SOUND_NAMES) {
      const { left: l, right: r } = cue(name);
      let lr = 0; let ll = 0; let rr = 0;
      for (let i = 0; i < l.length; i += 1) { lr += l[i] * r[i]; ll += l[i] ** 2; rr += r[i] ** 2; }
      const corr = lr / Math.sqrt(ll * rr);
      expect(corr, name).toBeGreaterThan(0.3);
      expect(corr, name).toBeLessThan(0.995);
    }
  });

  it('every prominent tone is in D major pentatonic (or a natural harmonic of one)', () => {
    for (const name of SOUND_NAMES) {
      const { mag, binHz } = spectrum(mono(cue(name)));
      let max = 0;
      for (let i = 0; i < mag.length; i += 1) max = Math.max(max, mag[i]);
      for (let i = 2; i < mag.length - 2; i += 1) {
        const f = i * binHz;
        if (f < 150 || f > 9000) continue;
        if (mag[i] < max * 0.1 || mag[i] < mag[i - 1] || mag[i] < mag[i + 1] || mag[i] < mag[i - 2] || mag[i] < mag[i + 2]) continue;
        expect(inKeyOrHarmonic(f), `${name}: ${f.toFixed(1)} Hz`).toBe(true);
      }
    }
  });

  it('arrivals rise, departures fall', () => {
    const rises = (n: SoundName) => {
      const x = mono(cue(n));
      return midiOf(dominant(x, 0.2, 0.45)) - midiOf(dominant(x, 0, 0.06));
    };
    expect(rises('join')).toBeGreaterThan(0);
    expect(rises('message')).toBeGreaterThan(0);
    expect(rises('raiseHand')).toBeGreaterThan(0);
    expect(rises('leave')).toBeLessThan(0);
  });

  it('hanging up resolves down to the home note D', () => {
    const x = mono(cue('callEnd'));
    const first = dominant(x, 0, 0.1);
    const last = dominant(x, 0.55, 0.95);
    expect(Math.round(midiOf(last)) % 12).toBe(2);
    expect(midiOf(last)).toBeLessThan(midiOf(first));
  });

  it('toggles are short and crisp; mic-on goes up, mic-off comes down', () => {
    for (const n of ['toggleOn', 'toggleOff'] as SoundName[]) expect(cue(n).left.length / SR, n).toBeLessThan(1.0);
    const on = mono(cue('toggleOn')); const off = mono(cue('toggleOff'));
    expect(midiOf(dominant(on, 0.06, 0.2))).toBeGreaterThan(midiOf(dominant(on, 0, 0.035)));
    expect(midiOf(dominant(off, 0.06, 0.2))).toBeLessThan(midiOf(dominant(off, 0, 0.035)));
  });

  it('renders faster than real time, so a cue is ready before it could finish playing', () => {
    for (const name of ['callEnd', 'knock', 'shareStart'] as SoundName[]) {
      const t = performance.now();
      const c = renderCue(name, SR);
      const renderSeconds = (performance.now() - t) / 1000;
      expect(renderSeconds, name).toBeLessThan(c.left.length / SR);
    }
  });

  it('renders at other sample rates too', () => {
    const c = renderCue('message', 44100);
    expect(c.sampleRate).toBe(44100);
    expect(db(peak(c))).toBeLessThanOrEqual(-1);
  });

  // Optional: SOUND_WAV_DIR=/some/dir writes listenable 16-bit stereo WAVs.
  it.runIf(Boolean(process.env.SOUND_WAV_DIR))('writes WAV previews', () => {
    const dir = process.env.SOUND_WAV_DIR!;
    mkdirSync(dir, { recursive: true });
    for (const name of SOUND_NAMES) {
      const { left, right } = cue(name);
      const n = left.length * 2;
      const buf = Buffer.alloc(44 + n * 2);
      buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
      buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24);
      buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
      for (let i = 0; i < left.length; i += 1) {
        buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), 44 + i * 4);
        buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), 46 + i * 4);
      }
      writeFileSync(join(dir, `${name}.wav`), buf);
    }
  });
});

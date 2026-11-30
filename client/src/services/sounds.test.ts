/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ── Minimal fake Web Audio graph that records what each cue schedules ──────────
interface Osc { freq: number; start: number; stop: number }
let oscs: Osc[] = [];
let sources: Array<{ start: number; stop: number }> = [];
let contexts: any[] = [];
let made: Record<string, number> = {};
const param = () => ({
  value: 0,
  setValueAtTime: vi.fn(function set(this: any, v: number) { this.value = v; return this; }),
  linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(),
});
const node = () => ({ connect: vi.fn((n: any) => n), disconnect: vi.fn() });
class FakeCtx {
  currentTime = 0;
  sampleRate = 48000;
  state = 'running';
  destination = node();
  closed = false;
  constructor() { contexts.push(this); }
  createOscillator() {
    const o: any = { ...node(), type: 'sine', frequency: param(), detune: param(), addEventListener: vi.fn() };
    o.start = (t: number) => { o._start = t; };
    o.stop = (t: number) => { oscs.push({ freq: o.frequency.setValueAtTime.mock.calls[0]?.[0] ?? o.frequency.value, start: o._start, stop: t }); };
    return o;
  }
  createBufferSource() {
    const s: any = { ...node(), buffer: null, playbackRate: param(), addEventListener: vi.fn() };
    s.start = (t: number) => { s._start = t; };
    s.stop = (t: number) => { sources.push({ start: s._start, stop: t }); };
    return s;
  }
  createGain() { return { ...node(), gain: param() }; }
  createBiquadFilter() { return { ...node(), type: 'lowpass', frequency: param(), Q: param(), gain: param() }; }
  createStereoPanner() { return { ...node(), pan: param() }; }
  createConvolver() { made.convolver = (made.convolver ?? 0) + 1; return { ...node(), buffer: null }; }
  createDynamicsCompressor() { made.compressor = (made.compressor ?? 0) + 1;
    return this._comp(); }
  _comp() { return { ...node(), threshold: param(), ratio: param(), attack: param(), release: param(), knee: param() }; }
  createBuffer(ch: number, len: number) { const d = Array.from({ length: ch }, () => new Float32Array(len)); return { getChannelData: (i: number) => d[i], length: len, numberOfChannels: ch }; }
  resume() { return Promise.resolve(); }
  close() { this.closed = true; return Promise.resolve(); }
}

// D major pentatonic: D E F# A B.
const PENTATONIC_CLASSES = [2, 4, 6, 9, 11];
function pitchClass(freq: number) {
  const midi = 69 + 12 * Math.log2(freq / 440);
  return { midi, cls: ((Math.round(midi) % 12) + 12) % 12, cents: Math.abs(midi - Math.round(midi)) * 100 };
}
/** True if freq is a pentatonic note, or a whole-number harmonic of one. */
function inKeyOrHarmonic(freq: number) {
  for (let h = 1; h <= 12; h += 1) {
    const { cls, cents } = pitchClass(freq / h);
    if (cents < 8 && PENTATONIC_CLASSES.includes(cls)) return true;
  }
  return false;
}
/** Lowest pitch starting at each onset = the melody line. */
function melody() {
  const byStart = new Map<number, number>();
  for (const o of oscs) {
    const k = Math.round(o.start * 1000);
    byStart.set(k, Math.min(byStart.get(k) ?? Infinity, o.freq));
  }
  return [...byStart.entries()].sort((a, b) => a[0] - b[0]).map(([, f]) => f);
}

let sounds: typeof import('./sounds');
beforeEach(async () => {
  vi.useFakeTimers();
  oscs = []; sources = []; contexts = []; made = {};
  (window as any).AudioContext = FakeCtx;
  localStorage.clear();
  vi.resetModules();
  sounds = await import('./sounds');
});
afterEach(() => vi.useRealTimers());

describe('sound design', () => {
  it('has a distinct cue for every event, including someone asking to join', () => {
    expect([...sounds.SOUND_NAMES].sort()).toEqual(
      ['callEnd', 'join', 'knock', 'leave', 'message', 'raiseHand', 'reaction', 'shareStart', 'shareStop', 'toggleOff', 'toggleOn'].sort(),
    );
  });

  it.each([
    'callEnd', 'join', 'knock', 'leave', 'message', 'raiseHand', 'reaction', 'shareStart', 'shareStop', 'toggleOff', 'toggleOn',
  ] as const)('%s is in key (D major pentatonic) and finishes within 1.6s', (name) => {
    sounds.playSound(name);
    expect(oscs.length).toBeGreaterThan(0);
    for (const o of oscs) expect(inKeyOrHarmonic(o.freq), `${name}: ${o.freq.toFixed(1)} Hz`).toBe(true);
    for (const s of [...oscs, ...sources]) expect(s.stop).toBeLessThanOrEqual(1.6);
  });

  it('arrivals rise, departures fall, and ending the call resolves low', () => {
    sounds.playSound('join');
    const up = melody();
    expect(up.length).toBeGreaterThanOrEqual(3);
    expect(up.at(-1)!).toBeGreaterThan(up[0]);

    oscs = [];
    sounds.playSound('leave');
    const down = melody();
    expect(down.at(-1)!).toBeLessThan(down[0]);

    oscs = [];
    sounds.playSound('callEnd');
    const end = melody();
    expect(Math.min(...end)).toBe(end.at(-1));
    expect(pitchClass(end.at(-1)!).cls).toBe(2); // home note D
  });

  it('runs every cue through a reverb and a compressor', () => {
    sounds.playSound('join');
    sounds.playSound('message');
    // One shared room per context, not one per cue.
    expect(made.convolver).toBe(1);
    expect(made.compressor).toBe(1);
  });

  it('keeps the context open for the reverb tail, then releases the audio device', () => {
    sounds.playSound('message');
    vi.advanceTimersByTime(1800);
    expect(contexts[0].closed).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(contexts[0].closed).toBe(true);
  });

  it('plays nothing when sound effects are off', () => {
    sounds.setSoundEnabled(false);
    sounds.playSound('join');
    expect(contexts).toHaveLength(0);
  });
});

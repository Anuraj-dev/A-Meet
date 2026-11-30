/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Playback is tested against a lightweight stand-in renderer: these tests are
// about what gets played and when, not the DSP (see sound-engine.test.ts).
vi.mock('./sound-engine', async (importActual) => {
  const actual = await importActual<typeof import('./sound-engine')>();
  const fake = (name: string, sampleRate = 48000, variant = 0) => {
    const seed = Array.from(`${name}#${variant}`).reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7);
    const make = (k: number) => Float32Array.from({ length: 4800 }, (_, i) => Math.sin((i + seed) * 0.01 * k) * 0.1);
    return { left: make(1), right: make(1.01), sampleRate };
  };
  return { ...actual, renderCue: vi.fn(fake) };
});

// ── Minimal fake Web Audio context that records what gets played ───────────────
interface Played { left: Float32Array; right: Float32Array; gain: number }
let played: Played[] = [];
let contexts: FakeCtx[] = [];
class FakeCtx {
  sampleRate = 48000;
  state = 'running';
  closed = false;
  destination = { connect: vi.fn() };
  constructor() { contexts.push(this); }
  createBuffer(ch: number, len: number, sr: number) {
    const data = Array.from({ length: ch }, () => new Float32Array(len));
    return { sampleRate: sr, length: len, numberOfChannels: ch, getChannelData: (i: number) => data[i], copyToChannel: (src: Float32Array, i: number) => data[i].set(src) };
  }
  createGain() {
    const g: any = { gain: { value: 1 }, disconnect: vi.fn() };
    g.connect = vi.fn((n: any) => { g.to = n; return n; });
    return g;
  }
  createBufferSource() {
    const s: any = { buffer: null, disconnect: vi.fn(), addEventListener: vi.fn() };
    s.connect = vi.fn((n: any) => { s.to = n; return n; });
    s.start = () => {
      played.push({ left: s.buffer.getChannelData(0), right: s.buffer.getChannelData(1), gain: s.to?.gain?.value ?? 1 });
    };
    return s;
  }
  resume() { return Promise.resolve(); }
  close() { this.closed = true; return Promise.resolve(); }
}

async function load() {
  vi.resetModules();
  const engine = await import('./sound-engine');
  (engine.renderCue as any).mockClear();
  const sounds = await import('./sounds');
  return { engine, sounds };
}

beforeEach(() => {
  played = []; contexts = [];
  localStorage.clear();
  (window as any).AudioContext = FakeCtx;
  vi.useFakeTimers();
});
afterEach(() => { vi.useRealTimers(); });

describe('sounds — playback', () => {
  it('plays the engine-rendered cue', async () => {
    const { engine, sounds } = await load();
    sounds.playSound('join');
    expect(played).toHaveLength(1);
    const expected = engine.renderCue('join', 48000);
    expect(Array.from(played[0].left)).toEqual(Array.from(expected.left));
    expect(Array.from(played[0].right)).toEqual(Array.from(expected.right));
  });

  it('renders each cue once and reuses it', async () => {
    const { engine, sounds } = await load();
    for (let i = 0; i < 3; i += 1) { sounds.playSound('join'); vi.advanceTimersByTime(300); }
    const calls = (engine.renderCue as any).mock.calls.filter((c: unknown[]) => c[0] === 'join');
    expect(calls).toHaveLength(1);
    expect(played).toHaveLength(3);
  });

  it('rotates through subtle variations of frequent cues so repeats never sound robotic', async () => {
    const { sounds } = await load();
    for (let i = 0; i < 4; i += 1) { sounds.playSound('message'); vi.advanceTimersByTime(300); }
    const takes = played.map((p) => Array.from(p.left.slice(0, 4000)).join());
    expect(new Set(takes.slice(0, 3)).size).toBe(3);
    expect(takes[3]).toBe(takes[0]);
  });

  it('collapses a burst of the same cue into one (no stacking)', async () => {
    const { sounds } = await load();
    sounds.playSound('message');
    sounds.playSound('message');
    vi.advanceTimersByTime(50);
    sounds.playSound('message');
    expect(played).toHaveLength(1);
    sounds.playSound('join'); // a different cue still plays
    expect(played).toHaveLength(2);
  });

  it('pre-renders the rest of the set in idle time after the first cue', async () => {
    const { engine, sounds } = await load();
    sounds.playSound('toggleOn');
    await vi.runAllTimersAsync();
    const names = new Set((engine.renderCue as any).mock.calls.map((c: unknown[]) => c[0]));
    expect([...names].sort()).toEqual([...engine.SOUND_NAMES].sort());
  });

  it('keeps the context open while a cue rings, and closes it once idle', async () => {
    const { sounds } = await load();
    sounds.playSound('callEnd');
    expect(contexts).toHaveLength(1);
    vi.advanceTimersByTime(1800);
    expect(contexts[0].closed).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(contexts[0].closed).toBe(true);
    // The next cue opens a fresh context.
    sounds.playSound('join');
    expect(contexts).toHaveLength(2);
  });

  it('does nothing when sound effects are off', async () => {
    const { sounds } = await load();
    sounds.setSoundEnabled(false);
    sounds.playSound('join');
    expect(contexts).toHaveLength(0);
    expect(played).toHaveLength(0);
    expect(localStorage.getItem('ameet:sfx')).toBe('off');
  });

  it('ignores unknown cue names', async () => {
    const { sounds } = await load();
    sounds.playSound('nope' as any);
    expect(played).toHaveLength(0);
  });

  it('plays at the chosen volume, remembered across reloads', async () => {
    let { sounds } = await load();
    expect(sounds.getSoundVolume()).toBe(0.8);
    sounds.setSoundVolume(0.5);
    sounds.playSound('join');
    expect(played[0].gain).toBeCloseTo(0.25, 5); // perceptual (squared) taper

    ({ sounds } = await load());
    expect(sounds.getSoundVolume()).toBe(0.5);
  });

  it('clamps volume to 0..1', async () => {
    const { sounds } = await load();
    expect(sounds.setSoundVolume(3)).toBe(1);
    expect(sounds.setSoundVolume(-1)).toBe(0);
  });

  it('toggleSound flips the preference', async () => {
    const { sounds } = await load();
    expect(sounds.isSoundEnabled()).toBe(true);
    expect(sounds.toggleSound()).toBe(false);
    expect(sounds.toggleSound()).toBe(true);
  });

  it('lets people silence one kind of sound without muting everything', async () => {
    let { sounds } = await load();
    expect(sounds.isCategoryEnabled('chat')).toBe(true);
    sounds.setCategoryEnabled('chat', false);
    sounds.playSound('message');
    expect(played).toHaveLength(0);
    sounds.playSound('join');
    sounds.playSound('knock');
    expect(played).toHaveLength(2);

    ({ sounds } = await load());
    expect(sounds.isCategoryEnabled('chat')).toBe(false);
    expect(sounds.isCategoryEnabled('people')).toBe(true);
  });

  it('softens chat and reactions while you present or speak, but never the knock', async () => {
    const { sounds } = await load();
    sounds.setSoundVolume(1);
    sounds.setFocus({ presenting: true, speaking: false });
    sounds.playSound('message');
    sounds.playSound('knock');
    expect(played[0].gain).toBeCloseTo(0.35, 5);
    expect(played[1].gain).toBeCloseTo(1, 5);
    sounds.setFocus({ presenting: false, speaking: false });
    vi.advanceTimersByTime(300);
    sounds.playSound('message');
    expect(played[2].gain).toBeCloseTo(1, 5);
  });

  it('previews a sound even when its category is off', async () => {
    const { sounds } = await load();
    sounds.setCategoryEnabled('people', false);
    sounds.previewSound('join');
    expect(played).toHaveLength(1);
  });
});

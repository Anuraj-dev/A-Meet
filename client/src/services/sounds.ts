// A-Meet sound effects — playback.
//
// Every cue is generated in code by ./sound-engine (instrument models, room
// reverb, loudness matching, limiting). This module only plays them: it renders
// a cue the first time it is needed, caches it, and pre-renders the rest of the
// set in idle time so later cues start instantly.
//
// Autoplay policy: an AudioContext starts "suspended" until a user gesture.
// The user always reaches the call via a click, so cues resume on demand.
//
// Crucially, the context is fully CLOSED whenever idle: a UI-sound context left
// open holds a second audio-output stream for the whole call, which interferes
// with the WebRTC call audio and crackles (notably on Linux/PipeWire, where
// suspend() does NOT reliably release the output device). We create one
// just-in-time and close() it once the last cue has finished ringing.
//
// Preferences (localStorage): "ameet:sfx" on/off (default on) and
// "ameet:sfxvol" volume 0..1 (default 0.8, perceptual taper), and
// "ameet:sfxcat" per-category on/off (people / chat / social, default all on).
// When a sound plays and how loud is decided by ./sound-policy.

import { SOUND_NAMES, renderCue, type RenderedCue, type SoundName } from './sound-engine';
import { categoryOf, focusGain, type FocusState, type SoundCategory } from './sound-policy';

export { SOUND_NAMES };
export type { SoundName, SoundCategory };

const STORAGE_KEY = 'ameet:sfx';
const VOLUME_KEY = 'ameet:sfxvol';
const CATEGORY_KEY = 'ameet:sfxcat';
const DEFAULT_VOLUME = 0.8;
/** Close the context this long after the last cue starts (longest cue is ~1.5s). */
const IDLE_CLOSE_MS = 3000;
/** The same cue fired again within this window is dropped (no stacking). */
const DEBOUNCE_MS = 120;
/** Frequent cues rotate through this many subtly different takes. */
const ROUND_ROBIN: Partial<Record<SoundName, number>> = { message: 3, reaction: 3 };

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const isSoundName = (name: string): name is SoundName => (SOUND_NAMES as readonly string[]).includes(name);

let ctx: AudioContext | null = null;
let enabled = readEnabled();
let volume = readVolume();
let offCategories = readOffCategories();
let focus: FocusState = { presenting: false, speaking: false };
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let warming = false;
const cache = new Map<string, RenderedCue>();
const lastPlayed = new Map<SoundName, number>();
const takeIndex = new Map<SoundName, number>();

function readEnabled(): boolean {
  try { return localStorage.getItem(STORAGE_KEY) !== 'off'; } catch { return true; }
}

function readVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_KEY);
    const v = raw == null ? NaN : Number(raw);
    return Number.isFinite(v) ? clamp01(v) : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

function readOffCategories(): Set<SoundCategory> {
  try {
    const raw = JSON.parse(localStorage.getItem(CATEGORY_KEY) ?? '[]');
    return new Set(Array.isArray(raw) ? raw : []);
  } catch {
    return new Set();
  }
}

function audioSupported(): boolean {
  return Boolean(typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext));
}

function cue(name: SoundName, sampleRate: number, variant = 0): RenderedCue {
  const key = `${name}@${sampleRate}#${variant}`;
  let c = cache.get(key);
  if (!c) { c = renderCue(name, sampleRate, variant); cache.set(key, c); }
  return c;
}

/** Next round-robin take for a cue (0 for cues without variations). */
function nextTake(name: SoundName): number {
  const n = ROUND_ROBIN[name] ?? 1;
  const i = takeIndex.get(name) ?? 0;
  takeIndex.set(name, (i + 1) % n);
  return i;
}

/** Render the remaining cues one at a time while the main thread is idle. */
function warmUp(sampleRate: number): void {
  if (warming) return;
  warming = true;
  const pending: Array<[SoundName, number]> = [];
  for (const n of SOUND_NAMES) {
    for (let v = 0; v < (ROUND_ROBIN[n] ?? 1); v += 1) {
      if (!cache.has(`${n}@${sampleRate}#${v}`)) pending.push([n, v]);
    }
  }
  const idle: (cb: () => void) => void = typeof window.requestIdleCallback === 'function'
    ? (cb) => { window.requestIdleCallback(cb, { timeout: 2000 }); }
    : (cb) => { setTimeout(cb, 50); };
  const next = () => {
    const item = pending.shift();
    if (!item) { warming = false; return; }
    cue(item[0], sampleRate, item[1]);
    idle(next);
  };
  idle(next);
}

function getCtx(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  // Match WebRTC's 48 kHz output so the OS never has to resample our cues
  // against the live call audio — a rate mismatch crackles on Linux/PipeWire.
  try { ctx = new AC({ latencyHint: 'interactive', sampleRate: 48000 }); }
  catch { ctx = new AC(); }
  return ctx;
}

function scheduleIdleClose(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (ctx) {
      const dying = ctx;
      ctx = null;
      dying.close().catch(() => {});
    }
  }, IDLE_CLOSE_MS);
}

/** Play a named cue. No-op when sounds (or its category) are off, muted, or audio is unsupported. */
export function playSound(name: SoundName): void {
  if (!enabled || !isSoundName(name)) return;
  const category = categoryOf(name);
  if (category && offCategories.has(category)) return;
  const now = Date.now();
  const last = lastPlayed.get(name);
  if (last !== undefined && now - last < DEBOUNCE_MS) return;
  lastPlayed.set(name, now);
  start(name, focusGain(name, focus));
}

/** Play a cue on demand from Settings: ignores category switches and focus. */
export function previewSound(name: SoundName): void {
  if (!isSoundName(name)) return;
  start(name, 1);
}

function start(name: SoundName, extraGain: number): void {
  if (volume <= 0 || !audioSupported()) return;
  try {
    const c = getCtx();
    if (!c) return;
    if (c.state !== 'running') c.resume().catch(() => {});
    const rendered = cue(name, c.sampleRate, nextTake(name));
    const buffer = c.createBuffer(2, rendered.left.length, rendered.sampleRate);
    buffer.copyToChannel(rendered.left as Float32Array<ArrayBuffer>, 0);
    buffer.copyToChannel(rendered.right as Float32Array<ArrayBuffer>, 1);
    const src = c.createBufferSource();
    src.buffer = buffer;
    const gain = c.createGain();
    gain.gain.value = volume * volume * extraGain;
    src.connect(gain);
    gain.connect(c.destination);
    src.addEventListener?.('ended', () => { src.disconnect(); gain.disconnect(); }, { once: true });
    src.start();
    scheduleIdleClose();
    warmUp(c.sampleRate);
  } catch {
    /* audio not available — ignore */
  }
}

/** Tell the player what you're doing, so it can soften distractions. */
export function setFocus(next: FocusState): void {
  focus = { ...next };
}

export function isCategoryEnabled(category: SoundCategory): boolean {
  return !offCategories.has(category);
}

export function setCategoryEnabled(category: SoundCategory, on: boolean): boolean {
  offCategories = new Set(offCategories);
  if (on) offCategories.delete(category); else offCategories.add(category);
  try { localStorage.setItem(CATEGORY_KEY, JSON.stringify([...offCategories])); } catch { /* storage blocked */ }
  return on;
}

export function isSoundEnabled(): boolean {
  return enabled;
}

export function setSoundEnabled(value: boolean): boolean {
  enabled = !!value;
  try { localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off'); } catch { /* storage blocked */ }
  // Don't pre-create a context here: it would hold the audio output device idle
  // against the live call. The next cue lazily creates one and closes it after.
  return enabled;
}

export function toggleSound(): boolean {
  return setSoundEnabled(!enabled);
}

export function getSoundVolume(): number {
  return volume;
}

/** Set the effects volume (0..1). Returns the stored value. */
export function setSoundVolume(value: number): number {
  volume = clamp01(Number.isFinite(value) ? value : DEFAULT_VOLUME);
  try { localStorage.setItem(VOLUME_KEY, String(volume)); } catch { /* storage blocked */ }
  return volume;
}

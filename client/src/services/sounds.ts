// A-Meet sound design — fully synthesized with the Web Audio API.
//
// No audio files are bundled. Every cue is played by one of three small
// instruments — a glass/celesta bell, a wooden mallet and an FM electric piano —
// through a shared room (procedural reverb), gentle stereo placement and a
// soft compressor, so the whole set sounds like one family rather than beeps.
//
// Musical rules: everything is in D major pentatonic (D E F# A B), so any two
// cues that overlap still sound consonant. Arrivals rise, departures fall,
// ending the call resolves down to the home note D. Cues stay short (≤1.6s
// including decay) and quiet, sitting under speech rather than over it.
//
// Autoplay policy: an AudioContext starts "suspended" until a user gesture.
// The user always reaches the call via a click, so cues resume on demand.
//
// Crucially, the context is fully CLOSED whenever idle: a UI-sound context left
// open holds a second audio-output stream for the whole call, which interferes
// with the WebRTC call audio and crackles (notably on Linux/PipeWire, where
// suspend() does NOT reliably release the output device). We create one
// just-in-time and close() it once the last cue (and its reverb tail) is over.
//
// Preference: on/off is persisted in localStorage ("ameet:sfx"), default on.

const STORAGE_KEY = 'ameet:sfx';
/** Close the context this long after the last cue: covers the note + reverb tail. */
const IDLE_CLOSE_MS = 3000;

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}

export const SOUND_NAMES = [
  'join', 'leave', 'knock', 'message', 'reaction', 'raiseHand',
  'toggleOn', 'toggleOff', 'shareStart', 'shareStop', 'callEnd',
] as const;
export type SoundName = (typeof SOUND_NAMES)[number];

let ctx: AudioContext | null = null;
let input: AudioNode | null = null;
let enabled = readEnabled();
let idleTimer: ReturnType<typeof setTimeout> | null = null;

function readEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

function audioSupported(): boolean {
  return Boolean(typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext));
}

// ── The room: dry + reverb → warm low-pass → compressor → speakers ──────────────

/** Procedural stereo impulse response: a small, bright room (~1.3s tail). */
function makeImpulse(c: BaseAudioContext): AudioBuffer {
  const seconds = 1.3;
  const len = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i += 1) {
      const t = i / c.sampleRate;
      // Gently low-passed noise with an exponential decay: soft, not metallic.
      lp += 0.35 * ((Math.random() * 2 - 1) - lp);
      data[i] = lp * Math.exp(-t * 4.2) * (t < 0.008 ? t / 0.008 : 1);
    }
  }
  return buf;
}

/** Build the shared output chain into any (real or offline) context; returns its input. */
export function buildOutput(c: BaseAudioContext): AudioNode {
  const bus = c.createGain();
  bus.gain.value = 1;

  const dry = c.createGain();
  dry.gain.value = 0.9;
  const reverb = c.createConvolver();
  reverb.buffer = makeImpulse(c);
  const wet = c.createGain();
  wet.gain.value = 0.22;

  // Take the edge off the top end so nothing is piercing in headphones.
  const tone = c.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 9000;
  tone.Q.value = 0.5;

  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -20;
  comp.knee.value = 10;
  comp.ratio.value = 4;
  comp.attack.value = 0.003;
  comp.release.value = 0.2;

  const master = c.createGain();
  master.gain.value = 0.85;

  bus.connect(dry);
  bus.connect(reverb);
  reverb.connect(wet);
  dry.connect(tone);
  wet.connect(tone);
  tone.connect(comp);
  comp.connect(master);
  master.connect(c.destination);
  return bus;
}

function getCtx(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  // Match WebRTC's 48 kHz output so the OS never has to resample our cues
  // against the live call audio — a rate mismatch crackles on Linux/PipeWire.
  try { ctx = new AC({ latencyHint: 'interactive', sampleRate: 48000 }); }
  catch { ctx = new AC(); }
  input = buildOutput(ctx);
  return ctx;
}

function scheduleIdleClose(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (ctx) {
      const dying = ctx;
      ctx = null;
      input = null;
      dying.close().catch(() => {});
    }
  }, IDLE_CLOSE_MS);
}

// ── Instruments ────────────────────────────────────────────────────────────────

interface Note { freq: number; at?: number; dur?: number; gain?: number; pan?: number }

/** Route a voice to the room, optionally placed in the stereo field. */
function place(c: BaseAudioContext, out: AudioNode, pan: number): AudioNode {
  if (!pan || typeof c.createStereoPanner !== 'function') return out;
  const p = c.createStereoPanner();
  p.pan.value = pan;
  p.connect(out);
  return p;
}

/** One decaying sine partial with a click-free attack. */
function partial(c: BaseAudioContext, dest: AudioNode, freq: number, t0: number, peak: number, decay: number, attack = 0.004) {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  osc.connect(g);
  g.connect(dest);
  osc.start(t0);
  osc.stop(t0 + attack + decay + 0.02);
  // Free nodes once the voice ends, so long calls don't accumulate dead nodes.
  osc.addEventListener?.('ended', () => { osc.disconnect(); g.disconnect(); }, { once: true });
}

/** Glass / celesta bell: pure harmonic partials, upper ones fading faster. */
function glass(c: BaseAudioContext, out: AudioNode, { freq, at = 0, dur = 0.9, gain = 0.1, pan = 0 }: Note) {
  const t0 = c.currentTime + at;
  const dest = place(c, out, pan);
  partial(c, dest, freq, t0, gain, dur);
  partial(c, dest, freq * 2, t0, gain * 0.32, dur * 0.5);
  partial(c, dest, freq * 3, t0, gain * 0.1, dur * 0.28);
  partial(c, dest, freq * 4, t0, gain * 0.05, dur * 0.16);
}

/** Wooden mallet (marimba-like): warm fundamental plus quick 4th/10th harmonics. */
function mallet(c: BaseAudioContext, out: AudioNode, { freq, at = 0, dur = 0.42, gain = 0.1, pan = 0 }: Note) {
  const t0 = c.currentTime + at;
  const dest = place(c, out, pan);
  partial(c, dest, freq, t0, gain, dur, 0.003);
  partial(c, dest, freq * 4, t0, gain * 0.22, 0.07, 0.002);
  partial(c, dest, freq * 10, t0, gain * 0.05, 0.025, 0.001);
}

/** FM electric piano (Rhodes-like): bright bark on the attack mellowing as it rings. */
function epiano(c: BaseAudioContext, out: AudioNode, { freq, at = 0, dur = 1.0, gain = 0.1, pan = 0 }: Note) {
  const t0 = c.currentTime + at;
  const dest = place(c, out, pan);
  const carrier = c.createOscillator();
  const mod = c.createOscillator();
  const depth = c.createGain();
  const amp = c.createGain();
  carrier.type = 'sine';
  mod.type = 'sine';
  carrier.frequency.setValueAtTime(freq, t0);
  mod.frequency.setValueAtTime(freq, t0); // 1:1 ratio → only harmonic sidebands
  depth.gain.setValueAtTime(freq * 2.4, t0);
  depth.gain.exponentialRampToValueAtTime(freq * 0.25, t0 + Math.min(0.5, dur));
  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.005);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  mod.connect(depth);
  depth.connect(carrier.frequency);
  carrier.connect(amp);
  amp.connect(dest);
  mod.start(t0);
  carrier.start(t0);
  mod.stop(t0 + dur + 0.02);
  carrier.stop(t0 + dur + 0.02);
  carrier.addEventListener?.('ended', () => { carrier.disconnect(); mod.disconnect(); depth.disconnect(); amp.disconnect(); }, { once: true });
}

/** Airy swoosh: band-passed noise sweeping between two frequencies. */
function swoosh(c: BaseAudioContext, out: AudioNode, { at = 0, dur = 0.42, from, to, gain = 0.05 }: { at?: number; dur?: number; from: number; to: number; gain?: number }) {
  const t0 = c.currentTime + at;
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 1.4;
  band.frequency.setValueAtTime(from, t0);
  band.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + dur * 0.55);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(band);
  band.connect(g);
  g.connect(out);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
  src.addEventListener?.('ended', () => { src.disconnect(); band.disconnect(); g.disconnect(); }, { once: true });
}

// ── The palette: D major pentatonic ────────────────────────────────────────────
const D4 = 293.66; const FS4 = 369.99; const A4 = 440.0;
const D5 = 587.33; const E5 = 659.25; const FS5 = 739.99; const A5 = 880.0; const B5 = 987.77;
const D6 = 1174.66; const E6 = 1318.51; const FS6 = 1479.98; const A6 = 1760.0;
void E5; // part of the scale; kept for future cues

const RECIPES: Record<SoundName, (c: BaseAudioContext, out: AudioNode) => void> = {
  // Someone joined: a bright rising triad that blooms into an EP octave.
  join: (c, o) => {
    glass(c, o, { freq: D5, gain: 0.085, pan: -0.35, dur: 0.8 });
    glass(c, o, { freq: FS5, at: 0.075, gain: 0.08, dur: 0.8 });
    glass(c, o, { freq: A5, at: 0.15, gain: 0.08, pan: 0.35, dur: 0.85 });
    epiano(c, o, { freq: D6, at: 0.225, gain: 0.045, dur: 0.9 });
  },
  // Someone left: the same triad, falling and softer.
  leave: (c, o) => {
    glass(c, o, { freq: A5, gain: 0.065, pan: 0.3, dur: 0.75 });
    glass(c, o, { freq: FS5, at: 0.09, gain: 0.06, dur: 0.75 });
    glass(c, o, { freq: D5, at: 0.18, gain: 0.06, pan: -0.3, dur: 0.9 });
  },
  // Someone is asking to join: a polite two-tone doorbell, rung twice.
  knock: (c, o) => {
    glass(c, o, { freq: E6, gain: 0.09, pan: -0.15, dur: 0.8 });
    glass(c, o, { freq: B5, at: 0.16, gain: 0.09, pan: 0.15, dur: 0.85 });
    glass(c, o, { freq: E6, at: 0.56, gain: 0.05, pan: -0.15, dur: 0.6 });
    glass(c, o, { freq: B5, at: 0.72, gain: 0.05, pan: 0.15, dur: 0.75 });
  },
  // New chat message: a quick wooden two-step, up a fourth.
  message: (c, o) => {
    mallet(c, o, { freq: A5, gain: 0.11, pan: -0.1 });
    mallet(c, o, { freq: D6, at: 0.085, gain: 0.08, pan: 0.1, dur: 0.5 });
  },
  // Emoji reaction: a tiny sparkle of high bells across the stereo field.
  reaction: (c, o) => {
    glass(c, o, { freq: D6, gain: 0.04, pan: -0.5, dur: 0.45 });
    glass(c, o, { freq: FS6, at: 0.045, gain: 0.035, pan: 0, dur: 0.45 });
    glass(c, o, { freq: A6, at: 0.09, gain: 0.03, pan: 0.5, dur: 0.55 });
  },
  // A hand went up: an attentive (not alarming) EP "ding-ding" up a fourth.
  raiseHand: (c, o) => {
    epiano(c, o, { freq: A5, gain: 0.085, pan: -0.2, dur: 0.7 });
    epiano(c, o, { freq: D6, at: 0.14, gain: 0.08, pan: 0.2, dur: 1.0 });
  },
  // Mic/camera on: a short wooden up-step. Off: the mirror image, down.
  toggleOn: (c, o) => {
    mallet(c, o, { freq: D5, gain: 0.07, dur: 0.18 });
    mallet(c, o, { freq: A5, at: 0.05, gain: 0.08, dur: 0.24 });
  },
  toggleOff: (c, o) => {
    mallet(c, o, { freq: A5, gain: 0.07, dur: 0.18 });
    mallet(c, o, { freq: D5, at: 0.05, gain: 0.08, dur: 0.24 });
  },
  // Presenting starts: an airy rise that lands on an open fifth.
  shareStart: (c, o) => {
    swoosh(c, o, { from: 320, to: 2600, dur: 0.42, gain: 0.04 });
    glass(c, o, { freq: D5, at: 0.3, gain: 0.07, pan: -0.25, dur: 0.85 });
    glass(c, o, { freq: A5, at: 0.3, gain: 0.06, pan: 0.25, dur: 0.85 });
  },
  // Presenting stops: the swoosh falls back and settles on a low A.
  shareStop: (c, o) => {
    swoosh(c, o, { from: 2600, to: 320, dur: 0.38, gain: 0.035 });
    glass(c, o, { freq: A4, at: 0.24, gain: 0.07, dur: 0.8 });
  },
  // You left the call: a warm EP descent resolving home to D.
  callEnd: (c, o) => {
    epiano(c, o, { freq: A4, gain: 0.09, pan: 0.2, dur: 0.6 });
    epiano(c, o, { freq: FS4, at: 0.16, gain: 0.085, dur: 0.6 });
    epiano(c, o, { freq: D4, at: 0.32, gain: 0.1, pan: -0.1, dur: 1.2 });
    glass(c, o, { freq: D5, at: 0.32, gain: 0.025, dur: 1.0 });
  },
};

/** Schedule a cue into any context's output chain (used by playback and offline rendering). */
export function scheduleSound(c: BaseAudioContext, out: AudioNode, name: SoundName): void {
  RECIPES[name](c, out);
}

/** Play a named cue. No-op when sounds are off or audio is unsupported. */
export function playSound(name: SoundName): void {
  if (!enabled || !audioSupported() || !RECIPES[name]) return;
  try {
    const c = getCtx();
    if (!c || !input) return;
    if (c.state !== 'running') c.resume().catch(() => {});
    scheduleSound(c, input, name);
    scheduleIdleClose();
  } catch {
    /* audio not available — ignore */
  }
}

export function isSoundEnabled(): boolean {
  return enabled;
}

export function setSoundEnabled(value: boolean): boolean {
  enabled = !!value;
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    /* storage blocked — keep in-memory only */
  }
  // Don't pre-create a context here: it would hold the audio output device idle
  // against the live call. The next cue lazily creates one and closes it after.
  return enabled;
}

export function toggleSound(): boolean {
  return setSoundEnabled(!enabled);
}

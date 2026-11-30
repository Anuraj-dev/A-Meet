// A-Meet sound engine — every cue is computed sample by sample, in code.
//
// No audio files and no external services. Each cue is rendered offline into a
// stereo buffer by small physically-inspired instrument models, then run through
// a studio-style chain, the way a sound designer would finish a sample pack:
//
//   instruments ─► feedback-delay-network room ─► tone EQ ─► loudness match ─►
//   look-ahead true-peak limiter ─► click-free trim
//
// Instruments
//   bell     a warm glass/celesta bar: near-harmonic partials, each split into a
//            slowly-beating stereo doublet (the shimmer of a real struck bar),
//            higher partials dying faster, plus a soft felt-mallet strike.
//   marimba  a tuned rosewood bar (overtones tuned 4:1 and 10:1 like a concert
//            marimba), a resonator-tube bloom and a woody "tock".
//   rhodes   a tine electric piano: 1:1 FM whose brightness falls as the note
//            rings, gentle tube-style saturation, stereo tremolo and a tine ping.
//   air      a breathy swoosh: two partly-correlated noise streams through a
//            sweeping state-variable band-pass.
//
// Musical rules: everything sits in D major pentatonic (D E F# A B), so any two
// cues that overlap are consonant. Arrivals rise, departures fall, hanging up
// resolves down to the home note D.
//
// Loudness: each cue is normalised to a target momentary loudness (LUFS, ITU-R
// BS.1770 K-weighting) by tier, so a toggle is always gentler than a knock, and
// two cues in the same tier always sound equally loud — whatever their timbre.
//
// Rendering is deterministic (seeded noise) and takes a few milliseconds.

export const SOUND_NAMES = [
  'join', 'leave', 'knock', 'message', 'reaction', 'raiseHand',
  'toggleOn', 'toggleOff', 'shareStart', 'shareStop', 'callEnd',
] as const;
export type SoundName = (typeof SOUND_NAMES)[number];

export interface RenderedCue {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
}

/** Target loudness (max momentary LUFS) for each cue. */
const ALERT = -20; // someone is waiting for you
const NOTIFY = -23; // something happened
const SUBTLE = -27; // confirmation of your own action
export const SOUND_TIERS: Record<SoundName, number> = {
  knock: ALERT,
  join: NOTIFY, leave: NOTIFY - 1, message: NOTIFY, raiseHand: NOTIFY,
  shareStart: NOTIFY, shareStop: NOTIFY - 1, callEnd: NOTIFY,
  toggleOn: SUBTLE, toggleOff: SUBTLE, reaction: SUBTLE,
};

const TAU = Math.PI * 2;
const CEILING = 10 ** (-1.5 / 20);

// ── canvas + primitives ────────────────────────────────────────────────────────

class Canvas {
  readonly left: Float64Array;
  readonly right: Float64Array;
  private seed: number;
  constructor(readonly sr: number, seconds: number, seed: number, readonly variant = 0) {
    const n = Math.ceil(seconds * sr);
    this.left = new Float64Array(n);
    this.right = new Float64Array(n);
    this.seed = seed;
  }
  /** Deterministic white noise in [-1, 1) (mulberry32). */
  noise(): number {
    this.seed = (this.seed + 0x6d2b79f5) | 0;
    let t = Math.imul(this.seed ^ (this.seed >>> 15), 1 | this.seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  }
}

/** Constant-power pan gains for pan in [-1, 1]. */
function panGains(pan: number): [number, number] {
  const a = ((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4;
  return [Math.cos(a), Math.sin(a)];
}

interface SineSpec { at: number; freq: number; amp: number; t60: number; attack?: number; pan?: number; phase?: number }

/** Add one exponentially decaying sine (t60 = seconds to fall 60 dB). */
function sine(cv: Canvas, { at, freq, amp, t60, attack = 0.002, pan = 0, phase = 0 }: SineSpec): void {
  if (freq <= 0 || freq >= cv.sr * 0.45 || amp <= 0) return;
  const start = Math.round(at * cv.sr);
  const len = Math.min(cv.left.length - start, Math.ceil(t60 * 1.8 * cv.sr));
  const [gl, gr] = panGains(pan);
  const w = (TAU * freq) / cv.sr;
  const cw = Math.cos(w); const sw = Math.sin(w);
  let s = Math.sin(phase); let c = Math.cos(phase);
  const k = 10 ** (-3 / (t60 * cv.sr));
  const atk = Math.max(1, Math.round(attack * cv.sr));
  let env = amp;
  for (let i = 0; i < len; i += 1) {
    const a = i < atk ? 0.5 - 0.5 * Math.cos((Math.PI * i) / atk) : 1;
    const v = s * env * a;
    cv.left[start + i] += v * gl;
    cv.right[start + i] += v * gr;
    const ns = s * cw + c * sw; c = c * cw - s * sw; s = ns;
    env *= k;
  }
}

/** RBJ biquad, direct form I. */
class Biquad {
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
  private constructor(private b0: number, private b1: number, private b2: number, private a1: number, private a2: number) {}
  static make(type: 'lowpass' | 'highpass' | 'bandpass' | 'highshelf', sr: number, f: number, q = Math.SQRT1_2, gainDb = 0): Biquad {
    const w = (TAU * Math.min(f, sr * 0.49)) / sr; const cw = Math.cos(w); const sw = Math.sin(w);
    const alpha = sw / (2 * q);
    let b0: number; let b1: number; let b2: number; let a0: number; let a1: number; let a2: number;
    if (type === 'lowpass') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; }
    else if (type === 'highpass') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; }
    else if (type === 'bandpass') { b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; }
    else {
      const A = 10 ** (gainDb / 40); const sq = 2 * Math.sqrt(A) * alpha;
      b0 = A * ((A + 1) + (A - 1) * cw + sq); b1 = -2 * A * ((A - 1) + (A + 1) * cw); b2 = A * ((A + 1) + (A - 1) * cw - sq);
      a0 = (A + 1) - (A - 1) * cw + sq; a1 = 2 * ((A - 1) - (A + 1) * cw); a2 = (A + 1) - (A - 1) * cw - sq;
    }
    return new Biquad(b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0);
  }
  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
  process(buf: Float64Array): void { for (let i = 0; i < buf.length; i += 1) buf[i] = this.run(buf[i]); }
}

/** A short filtered-noise transient (mallet felt, wood knock). tau = decay constant (s). */
function burst(cv: Canvas, { at, center, q, amp, tau, pan = 0 }: { at: number; center: number; q: number; amp: number; tau: number; pan?: number }): void {
  const start = Math.round(at * cv.sr);
  const len = Math.min(cv.left.length - start, Math.ceil(tau * 7 * cv.sr));
  const bp = Biquad.make('bandpass', cv.sr, center, q);
  const [gl, gr] = panGains(pan);
  const atk = Math.max(1, Math.round(0.0006 * cv.sr));
  for (let i = 0; i < len; i += 1) {
    const a = i < atk ? i / atk : 1;
    const v = bp.run(cv.noise()) * amp * a * Math.exp(-i / (tau * cv.sr));
    cv.left[start + i] += v * gl;
    cv.right[start + i] += v * gr;
  }
}

// ── instruments ────────────────────────────────────────────────────────────────

interface Note { at: number; freq: number; vel?: number; dur?: number; pan?: number }

/**
 * Round-robin "takes": variant 0 is the reference; others nudge each note's
 * velocity (±7%) and timing (±5 ms, never the first note) like a player would.
 */
function humanize<T extends Note>(cv: Canvas, note: T): T {
  if (!cv.variant) return note;
  const vel = Math.min(1, (note.vel ?? 0.8) * (1 + 0.07 * cv.noise()));
  const at = note.at > 0 ? Math.max(0, note.at + 0.005 * cv.noise()) : 0;
  return { ...note, vel, at };
}

// [ratio, relative amplitude, relative decay]
const BELL_PARTIALS: ReadonlyArray<[number, number, number]> = [
  [1, 1, 1], [2, 0.26, 0.55], [3, 0.1, 0.34], [4, 0.05, 0.22], [5.4, 0.025, 0.1],
];

/** Warm glass / celesta bar. */
function bell(cv: Canvas, note: Note): void {
  const { at, freq, vel = 0.8, dur = 1, pan = 0 } = humanize(cv, note);
  // Higher notes ring shorter, as real bars do.
  const pitchDecay = (880 / freq) ** 0.25;
  BELL_PARTIALS.forEach(([ratio, rel, decay], i) => {
    const f = freq * ratio;
    if (f > 8500) return;
    const amp = 0.5 * rel * (i === 0 ? vel : vel ** (1 + i * 0.6));
    const t60 = dur * decay * pitchDecay;
    const beat = 0.55 + i * 0.4; // Hz — slow shimmer between the doublet halves
    sine(cv, { at, freq: f - beat / 2, amp, t60, pan: pan - 0.18, attack: 0.0015, phase: i * 0.7 });
    sine(cv, { at, freq: f + beat / 2, amp, t60, pan: pan + 0.18, attack: 0.0015, phase: i * 1.3 });
  });
  burst(cv, { at, center: Math.min(freq * 3, 6000), q: 1.6, amp: 0.18 * vel, tau: 0.0012, pan });
}

/** Tuned rosewood bar with resonator. */
function marimba(cv: Canvas, note: Note): void {
  const { at, freq, vel = 0.8, dur = 0.5, pan = 0 } = humanize(cv, note);
  sine(cv, { at, freq, amp: 0.62 * vel, t60: dur, attack: 0.0012, pan });
  // Resonator tube: the same pitch blooming a few ms later, ringing a bit longer.
  sine(cv, { at, freq, amp: 0.3 * vel, t60: dur * 1.35, attack: 0.007, pan: -pan * 0.5 });
  sine(cv, { at, freq: freq * 4, amp: 0.2 * vel ** 1.5, t60: Math.min(0.16, dur * 0.35), attack: 0.0008, pan: pan + 0.15 });
  sine(cv, { at, freq: freq * 10, amp: 0.05 * vel ** 2, t60: 0.045, attack: 0.0005, pan: pan - 0.15 });
  burst(cv, { at, center: 1500, q: 0.9, amp: 0.22 * vel, tau: 0.0022, pan });
}

/** Tine electric piano (FM). */
function rhodes(cv: Canvas, note: Note): void {
  const { at, freq, vel = 0.8, dur = 1, pan = 0 } = humanize(cv, note);
  const sr = cv.sr;
  const start = Math.round(at * sr);
  const len = Math.min(cv.left.length - start, Math.ceil(dur * 1.8 * sr));
  const k = 10 ** (-3 / (dur * sr));
  const idxStart = 0.6 + 1.1 * vel; const idxEnd = 0.12; const idxTau = 0.16 * sr;
  const drive = 1 + vel * 0.8; const norm = 1 / Math.tanh(drive);
  const atk = Math.round(0.0015 * sr);
  const wl = (TAU * freq) / sr; const wr = (TAU * freq * 1.0007) / sr; // tiny detune → width
  const trem = (TAU * 4.6) / sr;
  let env = 0.42 * vel;
  for (let i = 0; i < len; i += 1) {
    const a = i < atk ? 0.5 - 0.5 * Math.cos((Math.PI * i) / atk) : 1;
    const I = idxEnd + (idxStart - idxEnd) * Math.exp(-i / idxTau);
    const l = Math.tanh(drive * Math.sin(wl * i + I * Math.sin(wl * i))) * norm;
    const r = Math.tanh(drive * Math.sin(wr * i + I * Math.sin(wr * i))) * norm;
    const p = pan + 0.22 * Math.sin(trem * i);
    const [gl, gr] = panGains(p);
    cv.left[start + i] += l * env * a * gl;
    cv.right[start + i] += r * env * a * gr;
    env *= k;
  }
  // The tine's metallic ping on the attack.
  sine(cv, { at, freq: freq * 7, amp: 0.045 * vel, t60: 0.07, attack: 0.0006, pan });
}

/** Breathy swoosh sweeping between two band centres. */
function air(cv: Canvas, { at, dur, from, to, amp }: { at: number; dur: number; from: number; to: number; amp: number }): void {
  const sr = cv.sr;
  const start = Math.round(at * sr);
  const len = Math.min(cv.left.length - start, Math.ceil(dur * sr));
  // Topology-preserving state-variable band-pass, one per channel.
  const st = [[0, 0], [0, 0]];
  const k = 1 / 1.3;
  for (let i = 0; i < len; i += 1) {
    const u = i / len;
    const fc = from * (to / from) ** u;
    const g = Math.tan((Math.PI * fc) / sr);
    const a1 = 1 / (1 + g * (g + k)); const a2 = g * a1; const a3 = g * a2;
    const shared = cv.noise(); const own = [cv.noise(), cv.noise()];
    const env = Math.sin(Math.PI * u ** 0.75) ** 2 * amp;
    const sweepPan = -0.45 + 0.9 * (to > from ? u : 1 - u);
    const [gl, gr] = panGains(sweepPan);
    for (let ch = 0; ch < 2; ch += 1) {
      const v0 = 0.75 * shared + 0.45 * own[ch];
      const s = st[ch];
      const v3 = v0 - s[1];
      const v1 = a1 * s[0] + a2 * v3;
      const v2 = s[1] + a2 * s[0] + a3 * v3;
      s[0] = 2 * v1 - s[0]; s[1] = 2 * v2 - s[1];
      const out = v1 * env;
      if (ch === 0) cv.left[start + i] += out * gl * 1.4; else cv.right[start + i] += out * gr * 1.4;
    }
  }
}

// ── the room: an 8-line feedback delay network ────────────────────────────────

function room(cv: Canvas, { t60 = 1.1, mix = 0.2, predelay = 0.012 } = {}): void {
  const sr = cv.sr;
  const lens = [29.3, 33.7, 39.1, 44.3, 51.7, 58.1, 63.9, 71.3].map((ms) => Math.round((ms / 1000) * sr));
  const lines = lens.map((l) => new Float64Array(l));
  const idx = new Array(8).fill(0);
  const gain = lens.map((l) => 10 ** ((-3 * l) / (t60 * sr)));
  const lp = new Array(8).fill(0);
  const damp = Math.exp((-TAU * 5200) / sr); // high frequencies decay faster
  const pre = Math.round(predelay * sr);
  const preBuf = new Float64Array(pre + 1); let preIdx = 0;
  const lowCut = Biquad.make('highpass', sr, 260, 0.6);
  const o = new Float64Array(8);
  const n = cv.left.length;
  for (let t = 0; t < n; t += 1) {
    const dry = lowCut.run((cv.left[t] + cv.right[t]) * 0.5);
    const x = preBuf[preIdx]; preBuf[preIdx] = dry; preIdx = (preIdx + 1) % preBuf.length;
    for (let i = 0; i < 8; i += 1) {
      const y = lines[i][idx[i]];
      lp[i] = y * (1 - damp) + lp[i] * damp;
      o[i] = lp[i] * gain[i];
    }
    // Fast Walsh–Hadamard mix (lossless, maximally diffuse).
    for (let h = 1; h < 8; h <<= 1) {
      for (let i = 0; i < 8; i += h << 1) {
        for (let j = i; j < i + h; j += 1) { const a = o[j]; const b = o[j + h]; o[j] = a + b; o[j + h] = a - b; }
      }
    }
    let wl = 0; let wr = 0;
    for (let i = 0; i < 8; i += 1) {
      const y = lines[i][idx[i]];
      if (i & 1) wr += (i & 2 ? -y : y); else wl += (i & 2 ? -y : y);
      lines[i][idx[i]] = o[i] / Math.sqrt(8) + x * (i & 1 ? -0.35 : 0.35);
      idx[i] = (idx[i] + 1) % lines[i].length;
    }
    cv.left[t] += mix * wl * 0.5;
    cv.right[t] += mix * wr * 0.5;
  }
}

// ── mastering ──────────────────────────────────────────────────────────────────

/** Max momentary loudness (400 ms window, BS.1770 K-weighting) in LUFS. */
export function measureLoudness(c: { left: ArrayLike<number>; right: ArrayLike<number>; sampleRate: number }): number {
  const sr = c.sampleRate;
  const kw = (src: ArrayLike<number>) => {
    const shelf = Biquad.make('highshelf', sr, 1681, 0.707, 4);
    const hp = Biquad.make('highpass', sr, 38, 0.5);
    const out = new Float64Array(src.length);
    for (let i = 0; i < src.length; i += 1) out[i] = hp.run(shelf.run(src[i]));
    return out;
  };
  const l = kw(c.left); const r = kw(c.right);
  const win = Math.round(0.4 * sr); const hop = Math.round(0.02 * sr);
  const sq = new Float64Array(l.length + 1);
  for (let i = 0; i < l.length; i += 1) sq[i + 1] = sq[i] + l[i] * l[i] + r[i] * r[i];
  let best = 0;
  for (let s = 0; s < l.length; s += hop) {
    const e = Math.min(l.length, s + win);
    best = Math.max(best, (sq[e] - sq[s]) / win);
  }
  return -0.691 + 10 * Math.log10(Math.max(best, 1e-20));
}

function master(cv: Canvas, targetLufs: number): RenderedCue {
  const sr = cv.sr;
  const { left: L, right: R } = cv;
  // Tone: clear lows for laptop speakers, soften the very top for headphones.
  for (const ch of [L, R]) {
    Biquad.make('highpass', sr, 130, 0.7).process(ch);
    Biquad.make('lowpass', sr, 9500, 0.6).process(ch);
  }
  // Loudness match.
  const g = 10 ** ((targetLufs - measureLoudness({ left: L, right: R, sampleRate: sr })) / 20);
  for (let i = 0; i < L.length; i += 1) { L[i] *= g; R[i] *= g; }
  // Look-ahead limiter: centred min-filter then centred average, so gain is
  // always ≤ what each sample needs, and it moves smoothly (no clicks).
  const n = L.length;
  const rad = Math.round(0.0015 * sr);
  // Only samples over the ceiling need work: spread each one's required gain
  // over its look-ahead window (a centred min-filter, computed sparsely).
  let mins: Float64Array | null = null;
  for (let i = 0; i < n; i += 1) {
    const p = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (p <= CEILING) continue;
    mins ??= new Float64Array(n).fill(1);
    const need = CEILING / p;
    for (let j = Math.max(0, i - rad); j <= Math.min(n - 1, i + rad); j += 1) if (need < mins[j]) mins[j] = need;
  }
  if (mins) {
    // Centred average of the min-filter: always ≤ what each sample needs, and
    // smooth (no clicks); then a 60 ms release back to unity.
    const half = rad >> 1;
    const pre = new Float64Array(n + 1);
    for (let i = 0; i < n; i += 1) pre[i + 1] = pre[i] + mins[i];
    let rel = 1; const relCoef = Math.exp(-1 / (0.06 * sr));
    for (let i = 0; i < n; i += 1) {
      const lo = Math.max(0, i - half); const hi = Math.min(n, i + half + 1);
      const avg = (pre[hi] - pre[lo]) / (hi - lo);
      rel = Math.min(avg, 1 - (1 - rel) * relCoef);
      L[i] *= rel; R[i] *= rel;
    }
  }
  // Trim the inaudible tail and fade the last few ms to true silence.
  const floor = 10 ** (-66 / 20);
  let end = n - 1;
  while (end > 0 && Math.abs(L[end]) < floor && Math.abs(R[end]) < floor) end -= 1;
  end = Math.min(n, end + Math.round(0.03 * sr));
  const fade = Math.round(0.06 * sr);
  const left = new Float32Array(end); const right = new Float32Array(end);
  for (let i = 0; i < end; i += 1) {
    const f = i > end - fade ? 0.5 + 0.5 * Math.cos((Math.PI * (i - (end - fade))) / fade) : 1;
    left[i] = Math.max(-CEILING, Math.min(CEILING, L[i] * f));
    right[i] = Math.max(-CEILING, Math.min(CEILING, R[i] * f));
  }
  return { left, right, sampleRate: sr };
}

// ── the palette: D major pentatonic ────────────────────────────────────────────
const D4 = 293.66; const FS4 = 369.99; const A4 = 440.0;
const D5 = 587.33; const FS5 = 739.99; const A5 = 880.0; const B5 = 987.77;
const D6 = 1174.66; const FS6 = 1479.98; const A6 = 1760.0;

interface Recipe { seconds: number; room?: { t60?: number; mix?: number }; play: (cv: Canvas) => void }

const RECIPES: Record<SoundName, Recipe> = {
  // Someone joined: a bright rising arpeggio that blooms into a bell + EP octave.
  join: {
    seconds: 2.2,
    play: (cv) => {
      bell(cv, { at: 0, freq: D5, vel: 0.7, dur: 0.9, pan: -0.3 });
      bell(cv, { at: 0.085, freq: A5, vel: 0.75, dur: 0.95, pan: 0.1 });
      bell(cv, { at: 0.17, freq: D6, vel: 0.85, dur: 1.2, pan: 0.3 });
      rhodes(cv, { at: 0.17, freq: FS5, vel: 0.45, dur: 1.1, pan: -0.1 });
    },
  },
  // Someone left: the same idea, descending, softer and darker.
  leave: {
    seconds: 2.2,
    play: (cv) => {
      bell(cv, { at: 0, freq: A5, vel: 0.6, dur: 0.85, pan: 0.3 });
      bell(cv, { at: 0.11, freq: FS5, vel: 0.55, dur: 0.85, pan: 0 });
      bell(cv, { at: 0.22, freq: D5, vel: 0.55, dur: 1.15, pan: -0.3 });
    },
  },
  // Someone asks to join: a "ding-dong" doorbell (a falling major third), rung twice.
  knock: {
    seconds: 2.2,
    play: (cv) => {
      bell(cv, { at: 0, freq: FS6, vel: 0.85, dur: 0.9, pan: -0.15 });
      rhodes(cv, { at: 0, freq: FS5, vel: 0.5, dur: 0.6, pan: -0.15 });
      bell(cv, { at: 0.2, freq: D6, vel: 0.85, dur: 1.1, pan: 0.15 });
      rhodes(cv, { at: 0.2, freq: D5, vel: 0.5, dur: 0.8, pan: 0.15 });
      bell(cv, { at: 0.62, freq: FS6, vel: 0.5, dur: 0.7, pan: -0.15 });
      bell(cv, { at: 0.82, freq: D6, vel: 0.5, dur: 0.95, pan: 0.15 });
    },
  },
  // New chat message: a quick wooden "bloop" up a fourth, with a glint on top.
  message: {
    seconds: 1.4,
    room: { mix: 0.16 },
    play: (cv) => {
      marimba(cv, { at: 0, freq: A5, vel: 0.8, dur: 0.4, pan: -0.12 });
      marimba(cv, { at: 0.075, freq: D6, vel: 0.85, dur: 0.55, pan: 0.12 });
      bell(cv, { at: 0.075, freq: D6, vel: 0.3, dur: 0.6, pan: 0.12 });
    },
  },
  // Emoji reaction: a tiny sparkle of high bells across the stereo field.
  reaction: {
    seconds: 1.4,
    play: (cv) => {
      bell(cv, { at: 0, freq: D6, vel: 0.55, dur: 0.5, pan: -0.5 });
      bell(cv, { at: 0.04, freq: FS6, vel: 0.5, dur: 0.5, pan: 0 });
      bell(cv, { at: 0.08, freq: A6, vel: 0.5, dur: 0.6, pan: 0.5 });
    },
  },
  // A hand went up: an attentive, friendly EP "ding-ding" up a fourth.
  raiseHand: {
    seconds: 2.0,
    play: (cv) => {
      rhodes(cv, { at: 0, freq: A5, vel: 0.7, dur: 0.7, pan: -0.2 });
      rhodes(cv, { at: 0.13, freq: D6, vel: 0.75, dur: 1.0, pan: 0.2 });
      bell(cv, { at: 0.13, freq: D6, vel: 0.35, dur: 0.8, pan: 0.2 });
    },
  },
  // Mic/camera on: a crisp wooden up-step. Off: the mirror image.
  toggleOn: {
    seconds: 0.9,
    room: { mix: 0.12, t60: 0.6 },
    play: (cv) => {
      marimba(cv, { at: 0, freq: D5, vel: 0.65, dur: 0.16, pan: -0.3 });
      marimba(cv, { at: 0.045, freq: A5, vel: 0.8, dur: 0.24, pan: 0.3 });
    },
  },
  toggleOff: {
    seconds: 0.9,
    room: { mix: 0.12, t60: 0.6 },
    play: (cv) => {
      marimba(cv, { at: 0, freq: A5, vel: 0.65, dur: 0.16, pan: 0.3 });
      marimba(cv, { at: 0.045, freq: D5, vel: 0.8, dur: 0.24, pan: -0.3 });
    },
  },
  // Presenting starts: an airy rise landing on an open fifth.
  shareStart: {
    seconds: 2.0,
    play: (cv) => {
      air(cv, { at: 0, dur: 0.4, from: 450, to: 3200, amp: 0.05 });
      bell(cv, { at: 0.28, freq: D5, vel: 0.7, dur: 1.0, pan: -0.25 });
      bell(cv, { at: 0.28, freq: A5, vel: 0.6, dur: 1.0, pan: 0.25 });
      rhodes(cv, { at: 0.28, freq: D6, vel: 0.35, dur: 0.9 });
    },
  },
  // Presenting stops: the swoosh falls back and settles on a low A.
  shareStop: {
    seconds: 1.8,
    play: (cv) => {
      air(cv, { at: 0, dur: 0.36, from: 3200, to: 450, amp: 0.045 });
      bell(cv, { at: 0.24, freq: A5, vel: 0.5, dur: 0.7, pan: 0.2 });
      rhodes(cv, { at: 0.24, freq: A4, vel: 0.6, dur: 0.9, pan: -0.1 });
    },
  },
  // You left the call: a warm EP descent resolving home to D.
  callEnd: {
    seconds: 2.4,
    play: (cv) => {
      rhodes(cv, { at: 0, freq: A4, vel: 0.7, dur: 0.6, pan: 0.2 });
      rhodes(cv, { at: 0.17, freq: FS4, vel: 0.65, dur: 0.6, pan: 0 });
      rhodes(cv, { at: 0.34, freq: D4, vel: 0.75, dur: 1.3, pan: -0.15 });
      bell(cv, { at: 0.34, freq: D5, vel: 0.3, dur: 1.1, pan: 0.15 });
      void B5;
    },
  },
};

/** Render one cue (optionally a round-robin variant) to a finished, mastered stereo buffer. */
export function renderCue(name: SoundName, sampleRate = 48000, variant = 0): RenderedCue {
  const recipe = RECIPES[name];
  const seed = Array.from(`${name}#${variant}`).reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261);
  const cv = new Canvas(sampleRate, recipe.seconds, seed, variant);
  recipe.play(cv);
  room(cv, recipe.room);
  return master(cv, SOUND_TIERS[name]);
}

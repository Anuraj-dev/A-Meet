import type { VideoEffect } from '../hooks/useMediasoup';

// Background blur: MediaPipe selfie segmentation on each camera frame, then a
// 2D-canvas composite (blurred frame underneath, the person masked on top).
// Everything is self-hosted (model in /models, wasm in /mediapipe) and lazily
// loaded the first time someone turns blur on.

const WASM_BASE = '/mediapipe';
const MODEL_URL = '/models/selfie_segmenter.tflite';
const EDGE_LOW = 0.3;
const EDGE_HIGH = 0.7;

/** Confidence mask → RGBA mask (white, alpha = person) with a feathered edge. */
export function maskToAlpha(mask: Float32Array, out: Uint8ClampedArray) {
  const span = EDGE_HIGH - EDGE_LOW;
  for (let i = 0, j = 0; i < mask.length; i += 1, j += 4) {
    const t = (mask[i] - EDGE_LOW) / span;
    out[j] = 255; out[j + 1] = 255; out[j + 2] = 255;
    out[j + 3] = t <= 0 ? 0 : t >= 1 ? 255 : Math.round(t * 255);
  }
}

/** Cover-fit an iw×ih image into a w×h frame (centred, cropped). */
export function coverRect(iw: number, ih: number, w: number, h: number) {
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale; const dh = ih * scale;
  return { x: (w - dw) / 2, y: (h - dh) / 2, w: dw, h: dh };
}

/** Built-in backgrounds, painted procedurally (no image assets to license). */
export const BACKGROUND_PRESETS: ReadonlyArray<{
  id: string; label: string; paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}> = [
  {
    id: 'dusk', label: 'Dusk',
    paint(ctx, w, h) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#1e1b4b'); g.addColorStop(0.55, '#7c3aed'); g.addColorStop(1, '#f97316');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    },
  },
  {
    id: 'ocean', label: 'Ocean',
    paint(ctx, w, h) {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#0f766e'); g.addColorStop(1, '#1e3a8a');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      const r = ctx.createRadialGradient(w * 0.8, h * 0.2, 0, w * 0.8, h * 0.2, w * 0.6);
      r.addColorStop(0, 'rgba(255,255,255,0.25)'); r.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = r; ctx.fillRect(0, 0, w, h);
    },
  },
  {
    id: 'studio', label: 'Studio',
    paint(ctx, w, h) {
      const r = ctx.createRadialGradient(w / 2, h * 0.45, h * 0.05, w / 2, h * 0.45, w * 0.75);
      r.addColorStop(0, '#4b5563'); r.addColorStop(1, '#0b0f17');
      ctx.fillStyle = r; ctx.fillRect(0, 0, w, h);
    },
  },
  {
    id: 'office', label: 'Office',
    paint(ctx, w, h) {
      ctx.fillStyle = '#e7e2d8'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#cfc6b6';
      for (let i = 0; i < 6; i += 1) ctx.fillRect((i * w) / 6 + w / 30, h * 0.12, w / 10, h * 0.5);
      ctx.fillStyle = '#8b6f4e'; ctx.fillRect(0, h * 0.78, w, h * 0.22);
    },
  },
  {
    id: 'forest', label: 'Forest',
    paint(ctx, w, h) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#bbf7d0'); g.addColorStop(0.5, '#15803d'); g.addColorStop(1, '#052e16');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(5,46,22,0.55)';
      for (let i = 0; i < 9; i += 1) {
        const x = (i / 8) * w; const tw = w / 9;
        ctx.beginPath(); ctx.moveTo(x, h * 0.25); ctx.lineTo(x - tw, h); ctx.lineTo(x + tw, h); ctx.fill();
      }
    },
  },
];

export type BackgroundOptions =
  | { mode: 'blur'; blurPx?: number }
  | { mode: 'image'; image: CanvasImageSource & { width: number; height: number } };

/** Render a preset to an off-screen canvas usable as a background image. */
export function renderPreset(id: string, w = 1280, h = 720) {
  const preset = BACKGROUND_PRESETS.find((p) => p.id === id);
  if (!preset) return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  preset.paint(ctx, w, h);
  return c;
}

type Segmenter = import('@mediapipe/tasks-vision').ImageSegmenter;
let segmenterPromise: Promise<Segmenter> | null = null;

async function loadSegmenter(): Promise<Segmenter> {
  const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
  const make = (delegate: 'GPU' | 'CPU') => ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'VIDEO',
    outputCategoryMask: false,
    outputConfidenceMasks: true,
  });
  try { return await make('GPU'); } catch { return make('CPU'); }
}

export function isBackgroundBlurSupported() {
  return typeof window !== 'undefined'
    && typeof (window as { WebAssembly?: unknown }).WebAssembly !== 'undefined'
    && typeof HTMLCanvasElement !== 'undefined'
    && typeof HTMLCanvasElement.prototype.captureStream === 'function';
}

type Canvas2D = HTMLCanvasElement | OffscreenCanvas;
function makeCanvas(w: number, h: number): Canvas2D {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
const ctx2d = (c: Canvas2D) => c.getContext('2d') as CanvasRenderingContext2D;

/** One frame compositor, sized lazily to the incoming frames. */
function createCompositor(segmenter: Segmenter, opts: BackgroundOptions) {
  const blurPx = opts.mode === 'blur' ? opts.blurPx ?? 12 : 0;
  let w = 0; let h = 0;
  let out: Canvas2D; let person: Canvas2D; let small: Canvas2D; let maskC: Canvas2D | null = null;
  let maskData: ImageData | null = null;
  let lastTs = 0;
  const supportsFilter = (() => {
    try { const c = ctx2d(makeCanvas(1, 1)); return typeof c.filter === 'string'; } catch { return false; }
  })();

  function resize(nw: number, nh: number) {
    w = nw; h = nh;
    out = makeCanvas(w, h);
    person = makeCanvas(w, h);
    small = makeCanvas(Math.max(1, Math.round(w / 12)), Math.max(1, Math.round(h / 12)));
  }

  return {
    get canvas() { return out; },
    draw(source: CanvasImageSource & TexImageSource, sw: number, sh: number) {
      if (!sw || !sh) return false;
      if (sw !== w || sh !== h) resize(sw, sh);
      const ts = Math.max(performance.now(), lastTs + 1);
      lastTs = ts;
      const result = segmenter.segmentForVideo(source, ts);
      try {
        const mask = result.confidenceMasks?.[0];
        if (!mask) return false;
        if (!maskC || maskC.width !== mask.width || maskC.height !== mask.height) {
          maskC = makeCanvas(mask.width, mask.height);
          maskData = new ImageData(mask.width, mask.height);
        }
        maskToAlpha(mask.getAsFloat32Array(), maskData!.data);
        ctx2d(maskC).putImageData(maskData!, 0, 0);
      } finally {
        result.close();
      }

      const o = ctx2d(out);
      if (opts.mode === 'image') {
        const r = coverRect(opts.image.width, opts.image.height, w, h);
        o.drawImage(opts.image, r.x, r.y, r.w, r.h);
      } else if (supportsFilter) {
        o.filter = `blur(${blurPx}px)`;
        // Overdraw so the blur doesn't pull dark edges in.
        o.drawImage(source, -blurPx, -blurPx, w + 2 * blurPx, h + 2 * blurPx);
        o.filter = 'none';
      } else {
        const sctx = ctx2d(small);
        sctx.imageSmoothingEnabled = true;
        sctx.drawImage(source, 0, 0, small.width, small.height);
        o.imageSmoothingEnabled = true;
        o.drawImage(small, 0, 0, w, h);
      }
      const p = ctx2d(person);
      p.globalCompositeOperation = 'copy';
      p.drawImage(maskC!, 0, 0, w, h);
      p.globalCompositeOperation = 'source-in';
      p.drawImage(source, 0, 0, w, h);
      p.globalCompositeOperation = 'source-over';
      o.drawImage(person, 0, 0);
      return true;
    },
  };
}

interface Pipeline { track: MediaStreamTrack; stop: () => void }

// Chromium: insertable streams keep processing in background tabs.
function insertablePipeline(raw: MediaStreamTrack, segmenter: Segmenter, opts: BackgroundOptions): Pipeline | null {
  const W = window as unknown as {
    MediaStreamTrackProcessor?: new (o: { track: MediaStreamTrack }) => { readable: ReadableStream<VideoFrame> };
    MediaStreamTrackGenerator?: new (o: { kind: 'video' }) => MediaStreamTrack & { writable: WritableStream<VideoFrame> };
  };
  if (!W.MediaStreamTrackProcessor || !W.MediaStreamTrackGenerator || typeof VideoFrame === 'undefined' || typeof OffscreenCanvas === 'undefined') return null;
  const processor = new W.MediaStreamTrackProcessor({ track: raw });
  const generator = new W.MediaStreamTrackGenerator({ kind: 'video' });
  const comp = createCompositor(segmenter, opts);
  const abort = new AbortController();
  // Copy each camera frame onto our own canvas and close it at once: camera
  // capture has a small frame pool, and any frame held downstream (e.g. inside
  // the segmenter) stalls the camera. We only ever hand MediaPipe our canvas.
  let input: OffscreenCanvas | null = null;
  const transform = new TransformStream<VideoFrame, VideoFrame>({
    transform(frame, controller) {
      const w = frame.displayWidth; const h = frame.displayHeight; const timestamp = frame.timestamp;
      if (!input || input.width !== w || input.height !== h) input = new OffscreenCanvas(w, h);
      try {
        (input.getContext('2d') as OffscreenCanvasRenderingContext2D).drawImage(frame, 0, 0, w, h);
      } finally {
        frame.close();
      }
      const source = input as unknown as CanvasImageSource & TexImageSource;
      const ok = (() => { try { return comp.draw(source, w, h); } catch { return false; } })();
      // A failed or maskless segmentation drops the frame: the receiver keeps
      // the last processed frame. Never fall back to the raw camera image —
      // that would expose the room behind the user while an effect is selected.
      if (ok) controller.enqueue(new VideoFrame(comp.canvas as OffscreenCanvas, { timestamp }));
    },
  });
  processor.readable.pipeThrough(transform, { signal: abort.signal }).pipeTo(generator.writable, { signal: abort.signal }).catch(() => {});
  return { track: generator, stop: () => { abort.abort(); generator.stop(); } };
}

// Everywhere else: hidden <video> → canvas → captureStream.
function canvasPipeline(raw: MediaStreamTrack, segmenter: Segmenter, opts: BackgroundOptions): Pipeline {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = new MediaStream([raw]);
  void video.play().catch(() => {});
  const visible = document.createElement('canvas');
  const vctx = visible.getContext('2d')!;
  const comp = createCompositor(segmenter, opts);
  const settings = raw.getSettings();
  visible.width = settings.width ?? 640;
  visible.height = settings.height ?? 480;
  const out = visible.captureStream(30).getVideoTracks()[0];
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = () => {
    if (stopped) return;
    try {
      if (video.readyState >= 2 && comp.draw(video, video.videoWidth, video.videoHeight)) {
        if (visible.width !== video.videoWidth) { visible.width = video.videoWidth; visible.height = video.videoHeight; }
        vctx.drawImage(comp.canvas, 0, 0);
      }
    } catch { /* drop the frame */ }
    timer = setTimeout(tick, 33);
  };
  tick();
  return {
    track: out,
    stop: () => { stopped = true; clearTimeout(timer); out.stop(); video.srcObject = null; },
  };
}

/** Load the model (once) and return a VideoEffect for useMediasoup. */
export async function createBackgroundBlur({ blurPx = 12 }: { blurPx?: number } = {}): Promise<VideoEffect> {
  return createBackgroundEffect({ mode: 'blur', blurPx });
}

/** Blur or replace the background. */
export async function createBackgroundEffect(opts: BackgroundOptions): Promise<VideoEffect> {
  segmenterPromise ??= loadSegmenter().catch((err) => { segmenterPromise = null; throw err; });
  const segmenter = await segmenterPromise;
  let current: Pipeline | null = null;
  return {
    apply(raw) {
      current?.stop();
      current = insertablePipeline(raw, segmenter, opts) ?? canvasPipeline(raw, segmenter, opts);
      return current.track;
    },
    detach() {
      current?.stop();
      current = null;
    },
  };
}

import type { WbStroke } from '@a-meet/contracts';

/** Line widths are authored against a 1000px-wide board and scale with it. */
export const WB_REFERENCE_WIDTH = 1000;
export const WB_ASPECT = 16 / 9;

export function drawStroke(ctx: CanvasRenderingContext2D, stroke: WbStroke, w: number, h: number) {
  const pts = stroke.points;
  if (pts.length < 2) return;
  ctx.save();
  ctx.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out' : 'source-over';
  ctx.globalAlpha = stroke.tool === 'highlighter' ? 0.35 : 1;
  const width = (stroke.width * w) / WB_REFERENCE_WIDTH * (stroke.tool === 'highlighter' ? 3 : 1);
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (pts.length === 2) {
    ctx.beginPath();
    ctx.arc(pts[0] * w, pts[1] * h, width / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(pts[0] * w, pts[1] * h);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i] * w, pts[i + 1] * h);
    ctx.stroke();
  }
  ctx.restore();
}

export function renderBoard(ctx: CanvasRenderingContext2D, strokes: WbStroke[], w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  for (const s of strokes) drawStroke(ctx, s, w, h);
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function normalizePoint(clientX: number, clientY: number, rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>): [number, number] {
  return [clamp01((clientX - rect.left) / rect.width), clamp01((clientY - rect.top) / rect.height)];
}

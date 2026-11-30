import { describe, expect, it, vi } from 'vitest';
import type { WbStroke } from '@a-meet/contracts';
import { drawStroke, normalizePoint, renderBoard } from './whiteboard';

function fakeCtx() {
  return {
    save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(),
    lineCap: '', lineJoin: '', lineWidth: 0, strokeStyle: '', fillStyle: '', globalAlpha: 1,
    globalCompositeOperation: 'source-over',
  };
}
const stroke = (extra: Partial<WbStroke> = {}): WbStroke => ({
  id: 's', authorId: 'u', color: '#ff0000', width: 4, tool: 'pen', points: [0, 0, 0.5, 0.5, 1, 1], ...extra,
});

describe('whiteboard drawing', () => {
  it('scales normalized points to canvas pixels', () => {
    const ctx = fakeCtx();
    drawStroke(ctx as unknown as CanvasRenderingContext2D, stroke(), 200, 100);
    expect(ctx.moveTo).toHaveBeenCalledWith(0, 0);
    expect(ctx.lineTo).toHaveBeenCalledWith(100, 50);
    expect(ctx.lineTo).toHaveBeenCalledWith(200, 100);
    expect(ctx.strokeStyle).toBe('#ff0000');
  });

  it('scales the line width with the board width (1000px reference)', () => {
    const ctx = fakeCtx();
    drawStroke(ctx as unknown as CanvasRenderingContext2D, stroke({ width: 10 }), 500, 281);
    expect(ctx.lineWidth).toBe(5);
  });

  it('draws a single point as a dot', () => {
    const ctx = fakeCtx();
    drawStroke(ctx as unknown as CanvasRenderingContext2D, stroke({ points: [0.5, 0.5] }), 100, 100);
    expect(ctx.arc).toHaveBeenCalled();
    expect(ctx.fill).toHaveBeenCalled();
  });

  it('erases with destination-out and highlights translucently', () => {
    const eraser = fakeCtx();
    drawStroke(eraser as unknown as CanvasRenderingContext2D, stroke({ tool: 'eraser' }), 100, 100);
    expect(eraser.globalCompositeOperation).toBe('destination-out');

    const hl = fakeCtx();
    drawStroke(hl as unknown as CanvasRenderingContext2D, stroke({ tool: 'highlighter' }), 100, 100);
    expect(hl.globalAlpha).toBeLessThan(1);
  });

  it('renderBoard clears then draws every stroke', () => {
    const ctx = fakeCtx();
    renderBoard(ctx as unknown as CanvasRenderingContext2D, [stroke(), stroke({ id: 't' })], 100, 100);
    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 100, 100);
    expect(ctx.stroke).toHaveBeenCalledTimes(2);
  });

  it('normalizePoint maps client coordinates into [0,1] board space', () => {
    const rect = { left: 10, top: 20, width: 200, height: 100 } as DOMRect;
    expect(normalizePoint(110, 70, rect)).toEqual([0.5, 0.5]);
    expect(normalizePoint(-50, 500, rect)).toEqual([0, 1]);
  });
});

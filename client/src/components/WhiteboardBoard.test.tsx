import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import theme from '../theme/theme';
import { WB_LIMITS } from '@a-meet/contracts';
import WhiteboardBoard, { type WhiteboardBoardProps } from './WhiteboardBoard';

beforeAll(() => {
  // jsdom has no PointerEvent; MouseEvent carries clientX/Y which is all we read.
  if (!('PointerEvent' in window)) {
    // @ts-expect-error test polyfill
    window.PointerEvent = class extends MouseEvent { pointerId = 1; };
  }
  HTMLCanvasElement.prototype.setPointerCapture = vi.fn();
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never;
  HTMLCanvasElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 225, right: 400, bottom: 225, x: 0, y: 0, toJSON() {} });
});

function renderBoard(overrides: Partial<WhiteboardBoardProps> = {}) {
  const props: WhiteboardBoardProps = {
    strokes: { current: [] }, version: 0, canManage: false, openedByName: 'Alice',
    onDraw: vi.fn(), onUndo: vi.fn(async () => null), onClear: vi.fn(async () => null),
    onCloseForEveryone: vi.fn(async () => null), onHide: vi.fn(),
    ...overrides,
  };
  render(<ThemeProvider theme={theme}><WhiteboardBoard {...props} /></ThemeProvider>);
  return props;
}

describe('WhiteboardBoard', () => {
  it('drawing sends normalized stroke chunks with the selected color', () => {
    const props = renderBoard();
    fireEvent.click(screen.getByRole('button', { name: /color #1a73e8/i }));
    const canvas = screen.getByLabelText(/whiteboard canvas/i);

    fireEvent.pointerDown(canvas, { clientX: 100, clientY: 45, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: 200, clientY: 90 });
    fireEvent.pointerUp(canvas, { clientX: 200, clientY: 90 });

    const chunks = vi.mocked(props.onDraw).mock.calls.map(([c]) => c);
    expect(chunks.length).toBeGreaterThan(0);
    expect(new Set(chunks.map((c) => c.id)).size).toBe(1);
    expect(chunks[0]).toMatchObject({ color: '#1a73e8', tool: 'pen' });
    expect(chunks.flatMap((c) => c.points)).toEqual([0.25, 0.2, 0.5, 0.4]);
  });

  it('switches to the eraser tool', () => {
    const props = renderBoard();
    fireEvent.click(screen.getByRole('button', { name: /eraser/i }));
    const canvas = screen.getByLabelText(/whiteboard canvas/i);
    fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10, button: 0 });
    fireEvent.pointerUp(canvas, { clientX: 10, clientY: 10 });
    expect(vi.mocked(props.onDraw).mock.calls[0][0].tool).toBe('eraser');
  });

  it('undo and hide are available to everyone', () => {
    const props = renderBoard();
    fireEvent.click(screen.getByRole('button', { name: /undo/i }));
    fireEvent.click(screen.getByRole('button', { name: /hide whiteboard/i }));
    expect(props.onUndo).toHaveBeenCalled();
    expect(props.onHide).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /clear board/i })).not.toBeInTheDocument();
  });

  it('managers can clear and close for everyone', () => {
    const props = renderBoard({ canManage: true });
    fireEvent.click(screen.getByRole('button', { name: /clear board/i }));
    fireEvent.click(screen.getByRole('button', { name: /stop whiteboard for everyone/i }));
    expect(props.onClear).toHaveBeenCalled();
    expect(props.onCloseForEveryone).toHaveBeenCalled();
  });

  it('Ctrl+Z undoes', () => {
    const props = renderBoard();
    fireEvent.keyDown(screen.getByLabelText(/whiteboard canvas/i), { key: 'z', ctrlKey: true });
    expect(props.onUndo).toHaveBeenCalled();
  });
});

describe('WhiteboardBoard eraser', () => {
  it('keeps the largest eraser within the shared width limit so peers apply it too', () => {
    const props = renderBoard();
    fireEvent.click(screen.getByRole('button', { name: /eraser/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Size 20' }));
    const canvas = screen.getByLabelText(/whiteboard canvas/i);
    fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10, button: 0 });
    fireEvent.pointerUp(canvas, { clientX: 10, clientY: 10 });

    const { width } = vi.mocked(props.onDraw).mock.calls[0][0];
    expect(width).toBeLessThanOrEqual(WB_LIMITS.maxWidth);
    expect(width).toBeGreaterThanOrEqual(WB_LIMITS.minWidth);
  });
});

describe('WhiteboardBoard multi-touch', () => {
  const points = (props: WhiteboardBoardProps) => vi.mocked(props.onDraw).mock.calls.flatMap(([c]) => c.points);
  const ids = (props: WhiteboardBoardProps) => new Set(vi.mocked(props.onDraw).mock.calls.map(([c]) => c.id));

  it('ignores a second finger while a stroke is in progress', () => {
    const props = renderBoard();
    const canvas = screen.getByLabelText(/whiteboard canvas/i);

    fireEvent.pointerDown(canvas, { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 45 });
    fireEvent.pointerDown(canvas, { pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 180 });
    fireEvent.pointerMove(canvas, { pointerId: 2, pointerType: 'touch', clientX: 320, clientY: 200 });
    fireEvent.pointerUp(canvas, { pointerId: 2, pointerType: 'touch', clientX: 320, clientY: 200 });
    fireEvent.pointerMove(canvas, { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 90 });
    fireEvent.pointerUp(canvas, { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 90 });

    expect(ids(props).size).toBe(1);
    expect(points(props)).toEqual([0.25, 0.2, 0.5, 0.4]);
  });

  it('ends the stroke when pointer capture is lost', () => {
    const props = renderBoard();
    const canvas = screen.getByLabelText(/whiteboard canvas/i);

    fireEvent.pointerDown(canvas, { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 45 });
    fireEvent.pointerMove(canvas, { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 90 });
    fireEvent.lostPointerCapture(canvas, { pointerId: 1, pointerType: 'touch' });
    expect(points(props)).toEqual([0.25, 0.2, 0.5, 0.4]);

    fireEvent.pointerMove(canvas, { pointerId: 1, pointerType: 'touch', clientX: 300, clientY: 180 });
    fireEvent.pointerUp(canvas, { pointerId: 1, pointerType: 'touch', clientX: 300, clientY: 180 });
    expect(points(props)).toEqual([0.25, 0.2, 0.5, 0.4]);
  });

  it('stops flushing a stroke once the board unmounts', () => {
    vi.useFakeTimers();
    try {
      const onDraw = vi.fn();
      const { unmount } = render(
        <ThemeProvider theme={theme}>
          <WhiteboardBoard strokes={{ current: [] }} version={0} canManage={false} onDraw={onDraw}
            onUndo={vi.fn(async () => null)} onClear={vi.fn(async () => null)}
            onCloseForEveryone={vi.fn(async () => null)} onHide={vi.fn()} />
        </ThemeProvider>,
      );
      const canvas = screen.getByLabelText(/whiteboard canvas/i);
      fireEvent.pointerDown(canvas, { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 45 });
      fireEvent.pointerDown(canvas, { pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 180 });
      unmount();
      vi.advanceTimersByTime(500);
      expect(onDraw).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('WhiteboardBoard errors', () => {
  it('shows an error returned by a board action', async () => {
    renderBoard({ canManage: true, onClear: vi.fn(async () => 'Only the opener can clear') });
    fireEvent.click(screen.getByRole('button', { name: /clear board/i }));
    expect(await screen.findByText('Only the opener can clear')).toBeInTheDocument();
  });
});

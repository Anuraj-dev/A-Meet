import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import {
  Alert, Box, Divider, IconButton, Stack, Tooltip, Typography,
} from '@mui/material';
import {
  Brush as PenIcon,
  BorderColor as HighlighterIcon,
  Close as StopIcon,
  DeleteSweep as ClearIcon,
  Download as DownloadIcon,
  Undo as UndoIcon,
  VisibilityOff as HideIcon,
} from '@mui/icons-material';
import { WB_LIMITS, type WbStroke, type WbStrokeChunk, type WbTool } from '@a-meet/contracts';
import { WB_ASPECT, normalizePoint, renderBoard } from '../utils/whiteboard';

export interface WhiteboardBoardProps {
  strokes: RefObject<WbStroke[]>;
  version: number;
  canManage: boolean;
  openedByName?: string | null;
  onDraw: (chunk: WbStrokeChunk) => void;
  onUndo: () => Promise<string | null>;
  onClear: () => Promise<string | null>;
  onCloseForEveryone: () => Promise<string | null>;
  onHide: () => void;
}

const COLORS = ['#202124', '#1a73e8', '#d93025', '#188038', '#f9ab00', '#a142f4', '#ffffff'];
const WIDTHS = [2, 5, 10, 20];
const FLUSH_MS = 40;
// The eraser is drawn wider than the pen, but never past the server's limit
// (a wider chunk would be dropped and erase only on this screen).
const ERASER_SCALE = 3;
const strokeWidth = (tool: WbTool, w: number) => (
  tool === 'eraser' ? Math.min(w * ERASER_SCALE, WB_LIMITS.maxWidth) : w
);
const MIN_STEP = 0.0015;
// Leave headroom under the server cap; a long stroke continues under a new id.
const STROKE_SPLIT_AT = (WB_LIMITS.maxPointsPerStroke - WB_LIMITS.maxPointsPerChunk) * 2;

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export default function WhiteboardBoard({
  strokes, version, canManage, openedByName, onDraw, onUndo, onClear, onCloseForEveryone, onHide,
}: WhiteboardBoardProps) {
  const [tool, setTool] = useState<WbTool>('pen');
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(WIDTHS[1]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [error, setError] = useState('');
  const run = (action: () => Promise<string | null>) => { void action().then((err) => setError(err ?? '')); };
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // In-progress stroke bookkeeping (mutable, pointer-rate).
  const drawing = useRef<{
    id: string; pointerId: number; pending: number[]; sent: number; last: [number, number]; timer?: ReturnType<typeof setInterval>;
  } | null>(null);
  const style = useRef({ tool, color, width });
  useEffect(() => { style.current = { tool, color, width }; }, [tool, color, width]);

  // Fit a 16:9 board inside the available area.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([entry]) => {
      const { width: cw, height: ch } = entry.contentRect;
      const w = Math.min(cw, ch * WB_ASPECT);
      setSize({ w: Math.floor(w), h: Math.floor(w / WB_ASPECT) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Repaint whenever strokes change or the board resizes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size.w) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderBoard(ctx, strokes.current ?? [], size.w, size.h);
  }, [version, size, strokes]);

  const flush = useCallback(() => {
    const d = drawing.current;
    if (!d || !d.pending.length) return;
    const { tool: t, color: c, width: w } = style.current;
    onDraw({ id: d.id, tool: t, color: t === 'eraser' ? '#000000' : c, width: strokeWidth(t, w), points: d.pending });
    d.sent += d.pending.length;
    d.pending = [];
    if (d.sent >= STROKE_SPLIT_AT) {
      // Continue seamlessly as a new stroke starting at the last point.
      d.id = newId();
      d.sent = 0;
      d.pending = [...d.last];
    }
  }, [onDraw]);

  const addPoint = (e: PointerEvent<HTMLCanvasElement>, force = false) => {
    const d = drawing.current;
    const canvas = canvasRef.current;
    if (!d || !canvas || e.pointerId !== d.pointerId) return;
    const p = normalizePoint(e.clientX, e.clientY, canvas.getBoundingClientRect());
    if (!force && Math.hypot(p[0] - d.last[0], p[1] - d.last[1]) < MIN_STEP) return;
    d.pending.push(p[0], p[1]);
    d.last = p;
    if (d.pending.length >= WB_LIMITS.maxPointsPerChunk * 2) flush();
  };

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    // One stroke at a time: a second finger can't take over the active one.
    if (drawing.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture?.(e.pointerId);
    canvas.focus();
    const p = normalizePoint(e.clientX, e.clientY, canvas.getBoundingClientRect());
    drawing.current = { id: newId(), pointerId: e.pointerId, pending: [p[0], p[1]], sent: 0, last: p };
    drawing.current.timer = setInterval(flush, FLUSH_MS);
  };

  const finishStroke = (e: PointerEvent<HTMLCanvasElement>, withFinalPoint: boolean) => {
    if (!drawing.current || e.pointerId !== drawing.current.pointerId) return;
    if (withFinalPoint) addPoint(e);
    flush();
    clearInterval(drawing.current.timer);
    drawing.current = null;
  };
  const endStroke = (e: PointerEvent<HTMLCanvasElement>) => finishStroke(e, true);
  // Capture loss carries no meaningful position; just close the stroke.
  const onLostCapture = (e: PointerEvent<HTMLCanvasElement>) => finishStroke(e, false);

  useEffect(() => () => {
    clearInterval(drawing.current?.timer);
    drawing.current = null;
  }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); void onUndo(); }
  };

  const download = () => {
    const src = canvasRef.current;
    if (!src) return;
    const out = document.createElement('canvas');
    out.width = src.width; out.height = src.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, 0, 0);
    const a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = `whiteboard-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`;
    a.click();
  };

  const toolBtn = (t: WbTool, label: string, icon: React.ReactNode) => (
    <Tooltip title={label}>
      <IconButton aria-label={label} aria-pressed={tool === t} onClick={() => setTool(t)}
        sx={{ color: tool === t ? 'primary.main' : 'text.secondary', bgcolor: tool === t ? 'action.selected' : 'transparent' }}>
        {icon}
      </IconButton>
    </Tooltip>
  );

  return (
    <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', p: { xs: 1, sm: 1.5 }, pt: { xs: 7, sm: 8 }, gap: 1 }}>
      <Stack
        direction="row"
        role="toolbar"
        aria-label="Whiteboard tools"
        sx={{
          alignSelf: 'center', alignItems: 'center', gap: 0.5, px: 1, py: 0.5, borderRadius: 999,
          bgcolor: 'control.surface', backdropFilter: 'blur(12px)', flexWrap: 'wrap', justifyContent: 'center', maxWidth: '100%',
        }}
      >
        {toolBtn('pen', 'Pen', <PenIcon fontSize="small" />)}
        {toolBtn('highlighter', 'Highlighter', <HighlighterIcon fontSize="small" />)}
        {toolBtn('eraser', 'Eraser', <Box component="span" sx={{ fontSize: 16, lineHeight: 1 }} aria-hidden>⌫</Box>)}
        <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
        {COLORS.map((c) => (
          <IconButton key={c} aria-label={`Color ${c}`} aria-pressed={color === c && tool !== 'eraser'}
            onClick={() => { setColor(c); if (tool === 'eraser') setTool('pen'); }} sx={{ p: 0.5 }}>
            <Box sx={{
              width: 18, height: 18, borderRadius: '50%', bgcolor: c,
              border: '2px solid', borderColor: color === c && tool !== 'eraser' ? 'primary.main' : 'rgba(255,255,255,0.3)',
              boxShadow: color === c && tool !== 'eraser' ? '0 0 0 2px rgba(26,115,232,0.4)' : 'none',
            }} />
          </IconButton>
        ))}
        <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
        {WIDTHS.map((w) => (
          <IconButton key={w} aria-label={`Size ${w}`} aria-pressed={width === w} onClick={() => setWidth(w)} sx={{ p: 0.75 }}>
            <Box sx={{ width: Math.min(4 + w, 20), height: Math.min(4 + w, 20), borderRadius: '50%', bgcolor: width === w ? 'primary.main' : 'text.secondary' }} />
          </IconButton>
        ))}
        <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
        <Tooltip title="Undo (Ctrl+Z)"><IconButton aria-label="Undo" onClick={() => run(onUndo)}><UndoIcon fontSize="small" /></IconButton></Tooltip>
        <Tooltip title="Download as PNG"><IconButton aria-label="Download whiteboard" onClick={download}><DownloadIcon fontSize="small" /></IconButton></Tooltip>
        {canManage && (
          <Tooltip title="Clear board for everyone"><IconButton aria-label="Clear board" onClick={() => run(onClear)}><ClearIcon fontSize="small" /></IconButton></Tooltip>
        )}
        <Tooltip title="Hide whiteboard (just for me)"><IconButton aria-label="Hide whiteboard" onClick={onHide}><HideIcon fontSize="small" /></IconButton></Tooltip>
        {canManage && (
          <Tooltip title="Stop whiteboard for everyone"><IconButton aria-label="Stop whiteboard for everyone" onClick={() => run(onCloseForEveryone)} sx={{ color: 'error.main' }}><StopIcon fontSize="small" /></IconButton></Tooltip>
        )}
      </Stack>
      {error && (
        <Alert severity="error" onClose={() => setError('')} sx={{ alignSelf: 'center', py: 0 }}>{error}</Alert>
      )}
      <Box ref={wrapRef} sx={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pb: { sm: 11 } }}>
        <Box sx={{ position: 'relative', width: size.w || '100%', height: size.h || '100%', borderRadius: 2, overflow: 'hidden', bgcolor: '#ffffff', boxShadow: '0 8px 32px rgba(0,0,0,0.45)' }}>
          <canvas
            ref={canvasRef}
            aria-label="Whiteboard canvas"
            role="img"
            tabIndex={0}
            onKeyDown={onKeyDown}
            onPointerDown={onPointerDown}
            onPointerMove={(e) => addPoint(e)}
            onPointerUp={endStroke}
            onPointerCancel={endStroke}
            onLostPointerCapture={onLostCapture}
            style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none', cursor: tool === 'eraser' ? 'cell' : 'crosshair', outline: 'none' }}
          />
          {openedByName && (
            <Typography variant="caption" sx={{ position: 'absolute', left: 10, bottom: 6, color: 'rgba(0,0,0,0.45)', pointerEvents: 'none' }}>
              Whiteboard · started by {openedByName}
            </Typography>
          )}
        </Box>
      </Box>
    </Box>
  );
}

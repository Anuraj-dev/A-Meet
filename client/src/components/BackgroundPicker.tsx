import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography,
} from '@mui/material';
import { AddPhotoAlternate as UploadIcon, Block as NoneIcon, BlurOn as BlurIcon } from '@mui/icons-material';
import { BACKGROUND_PRESETS } from '../services/background-blur';
import { sameChoice, type BackgroundChoice } from '../utils/background-choice';

interface Props {
  open: boolean;
  value: BackgroundChoice;
  onChange: (choice: BackgroundChoice) => void;
  onClose: () => void;
}

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

function PresetThumb({ id }: { id: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext?.('2d');
    if (ctx) BACKGROUND_PRESETS.find((p) => p.id === id)?.paint(ctx, 160, 90);
  }, [id]);
  return <canvas ref={ref} width={160} height={90} style={{ width: '100%', height: '100%', display: 'block' }} />;
}

function Tile({ label, pressed, onClick, children }: { label: string; pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      <Box
        component="button"
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        title={label}
        onClick={onClick}
        sx={{
          p: 0, border: '2px solid', borderColor: pressed ? 'primary.main' : 'rgba(255,255,255,0.08)', borderRadius: '12px',
          overflow: 'hidden', cursor: 'pointer', aspectRatio: '16 / 9', bgcolor: 'rgba(255,255,255,0.05)', color: 'text.primary',
          display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative',
          boxShadow: pressed ? '0 0 0 3px rgba(232,98,61,0.28)' : 'none',
          transition: 'transform 0.15s ease, border-color 0.15s ease',
          '&:hover': { transform: 'translateY(-2px)', borderColor: pressed ? 'primary.main' : 'rgba(255,255,255,0.22)' },
          '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
        }}
      >
        {children}
      </Box>
      <Typography aria-hidden variant="caption" noWrap sx={{ textAlign: 'center', color: pressed ? 'text.primary' : 'text.secondary', fontWeight: pressed ? 700 : 500 }}>
        {label === 'Upload a background image' ? 'Upload' : label}
      </Typography>
    </Box>
  );
}

export default function BackgroundPicker({ open, value, onChange, onClose }: Props) {
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);
  // Bumped by every new choice, close and unmount: a file read that finishes
  // after any of them is stale and must not override the user's choice.
  const readToken = useRef(0);
  useEffect(() => {
    if (!open) readToken.current += 1;
  }, [open]);
  useEffect(() => () => { readToken.current += 1; }, []);

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Choose an image file (JPEG, PNG, WebP…)'); return; }
    if (file.size > MAX_UPLOAD_BYTES) { setError('That image is larger than 8 MB'); return; }
    setError('');
    readToken.current += 1;
    const token = readToken.current;
    const reader = new FileReader();
    reader.onload = () => {
      if (token !== readToken.current) return;
      if (typeof reader.result === 'string') onChange({ kind: 'custom', dataUrl: reader.result });
    };
    reader.onerror = () => { if (token === readToken.current) setError("Couldn't read that image"); };
    reader.readAsDataURL(file);
  };

  const pick = (c: BackgroundChoice) => { readToken.current += 1; onChange(c); };
  const is = (c: BackgroundChoice) => sameChoice(value, c);

  return (
    <Dialog open={open} onClose={onClose} aria-labelledby="bg-title" maxWidth="sm" fullWidth>
      <DialogTitle id="bg-title">Backgrounds and effects</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Applied in your browser before your video leaves your device.
        </Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 1.25 }}>
          <Tile label="No effect" pressed={is({ kind: 'none' })} onClick={() => pick({ kind: 'none' })}><NoneIcon /></Tile>
          <Tile label="Slightly blur" pressed={is({ kind: 'blur', strength: 'light' })} onClick={() => pick({ kind: 'blur', strength: 'light' })}>
            <BlurIcon sx={{ opacity: 0.6 }} />
          </Tile>
          <Tile label="Blur" pressed={is({ kind: 'blur', strength: 'strong' })} onClick={() => pick({ kind: 'blur', strength: 'strong' })}>
            <BlurIcon />
          </Tile>
          {BACKGROUND_PRESETS.map((p) => (
            <Tile key={p.id} label={p.label} pressed={is({ kind: 'preset', id: p.id })} onClick={() => pick({ kind: 'preset', id: p.id })}>
              <PresetThumb id={p.id} />
            </Tile>
          ))}
          {value.kind === 'custom' && (
            <Tile label="Your image" pressed onClick={() => {}}>
              <Box component="img" src={value.dataUrl} alt="" sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            </Tile>
          )}
          <Tile label="Upload a background image" pressed={false} onClick={() => fileRef.current?.click()}>
            <UploadIcon />
          </Tile>
        </Box>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          aria-label="Upload a background image file"
          onChange={onFile}
          style={{ display: 'none' }}
        />
        {error && <Alert severity="error" sx={{ mt: 1.5 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button variant="contained" onClick={onClose}>Done</Button>
      </DialogActions>
    </Dialog>
  );
}

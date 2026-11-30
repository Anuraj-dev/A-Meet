import {
  Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, Slider, Stack, Switch, Tooltip, Typography, Box,
} from '@mui/material';
import {
  Keyboard as KeyboardIcon, PlayArrowRounded as PlayIcon, VolumeDown as QuietIcon, VolumeUp as LoudIcon,
} from '@mui/icons-material';
import type { SoundCategory } from '../services/sound-policy';
import type { SoundName } from '../services/sound-engine';

export interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  receiveVideo: boolean;
  onReceiveVideoChange: (on: boolean) => void;
  showSelf: boolean;
  onShowSelfChange: (on: boolean) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  /** Effects volume 0..1. `commit` is true when the user lets go (play a preview then). */
  soundVolume?: number;
  onSoundVolumeChange?: (volume: number, commit: boolean) => void;
  soundCategories?: Record<SoundCategory, boolean>;
  onSoundCategoryChange?: (category: SoundCategory, on: boolean) => void;
  onPreviewSound?: (name: SoundName) => void;
  onShowShortcuts: () => void;
}

function Row({ label, hint, checked, onChange, dense }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; dense?: boolean }) {
  return (
    <FormControlLabel
      label={<Box sx={{ minWidth: 0, pr: 1.5 }}><Typography variant={dense ? 'body2' : 'body1'}>{label}</Typography>{hint && <Typography variant="caption" color="text.secondary">{hint}</Typography>}</Box>}
      labelPlacement="start"
      sx={{ justifyContent: 'space-between', mx: 0, py: dense ? 0.25 : 0.5, width: '100%' }}
      control={<Switch sx={{ flexShrink: 0 }} checked={checked} onChange={(e) => onChange(e.target.checked)} slotProps={{ input: { role: 'switch', 'aria-label': label } }} />}
    />
  );
}

const CATEGORY_ROWS: ReadonlyArray<{ category: SoundCategory; label: string; hint?: string; sample: SoundName }> = [
  { category: 'people', label: 'People joining or leaving', hint: 'Quiet in meetings over 10 people', sample: 'join' },
  { category: 'chat', label: 'Chat messages', hint: 'Softer while you present or talk', sample: 'message' },
  { category: 'social', label: 'Reactions and raised hands', sample: 'raiseHand' },
];

/** Personal, rarely-changed preferences — kept out of the main menu. */
export default function SettingsDialog(props: SettingsDialogProps) {
  const { open, onClose } = props;
  return (
    <Dialog open={open} onClose={onClose} aria-labelledby="settings-title" maxWidth="xs" fullWidth>
      <DialogTitle id="settings-title">Settings</DialogTitle>
      <DialogContent>
        <Stack>
          <Row label="Show incoming video" hint="Turn off to save data on slow connections" checked={props.receiveVideo} onChange={props.onReceiveVideoChange} />
          <Row label="Show my own tile" hint="Others still see you" checked={props.showSelf} onChange={props.onShowSelfChange} />
          <Row label="Sound effects" hint="Join, leave and chat chimes" checked={props.soundEnabled} onChange={() => props.onToggleSound()} />
          {props.soundEnabled && props.onSoundVolumeChange && (
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', pl: 0.5, pr: 1, pb: 0.5 }}>
              <QuietIcon fontSize="small" sx={{ color: 'text.secondary' }} aria-hidden />
              <Slider
                size="small"
                min={0}
                max={100}
                step={5}
                value={Math.round((props.soundVolume ?? 0.8) * 100)}
                onChange={(_, v) => props.onSoundVolumeChange?.((v as number) / 100, false)}
                onChangeCommitted={(_, v) => props.onSoundVolumeChange?.((v as number) / 100, true)}
                valueLabelDisplay="auto"
                valueLabelFormat={(v) => `${v}%`}
                slotProps={{ input: { 'aria-label': 'Sound effects volume' } }}
              />
              <LoudIcon fontSize="small" sx={{ color: 'text.secondary' }} aria-hidden />
            </Stack>
          )}
          {props.soundEnabled && props.soundCategories && props.onSoundCategoryChange && (
            <Stack sx={{ pl: 1, mb: 0.5, borderLeft: 2, borderColor: 'divider' }}>
              {CATEGORY_ROWS.map(({ category, label, hint, sample }) => (
                <Stack key={category} direction="row" sx={{ alignItems: 'center' }}>
                  {props.onPreviewSound && (
                    <Tooltip title="Preview">
                      <IconButton size="small" aria-label={`Preview ${label.toLowerCase()}`} onClick={() => props.onPreviewSound?.(sample)}>
                        <PlayIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                  <Box sx={{ flex: 1 }}>
                    <Row dense label={label} hint={hint} checked={props.soundCategories![category]} onChange={(on) => props.onSoundCategoryChange?.(category, on)} />
                  </Box>
                </Stack>
              ))}
            </Stack>
          )}
        </Stack>
        <Button startIcon={<KeyboardIcon />} sx={{ mt: 1.5 }} onClick={() => { onClose(); props.onShowShortcuts(); }}>
          Keyboard shortcuts
        </Button>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button variant="contained" onClick={onClose}>Done</Button>
      </DialogActions>
    </Dialog>
  );
}

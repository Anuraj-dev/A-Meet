import {
  Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Slider, Stack, Switch, Typography, Box,
} from '@mui/material';
import { Keyboard as KeyboardIcon, VolumeDown as QuietIcon, VolumeUp as LoudIcon } from '@mui/icons-material';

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
  onShowShortcuts: () => void;
}

function Row({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <FormControlLabel
      label={<Box><Typography>{label}</Typography>{hint && <Typography variant="caption" color="text.secondary">{hint}</Typography>}</Box>}
      labelPlacement="start"
      sx={{ justifyContent: 'space-between', mx: 0, py: 0.5 }}
      control={<Switch checked={checked} onChange={(e) => onChange(e.target.checked)} slotProps={{ input: { role: 'switch', 'aria-label': label } }} />}
    />
  );
}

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

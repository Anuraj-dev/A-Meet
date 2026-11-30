import {
  Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Switch, Typography, Box,
} from '@mui/material';
import { Keyboard as KeyboardIcon } from '@mui/icons-material';

export interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  receiveVideo: boolean;
  onReceiveVideoChange: (on: boolean) => void;
  showSelf: boolean;
  onShowSelfChange: (on: boolean) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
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

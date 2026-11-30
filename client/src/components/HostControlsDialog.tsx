import {
  Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Switch, Typography,
} from '@mui/material';
import type { RoomPolicyDto } from '@a-meet/contracts';

interface Props {
  open: boolean;
  onClose: () => void;
  policy: RoomPolicyDto;
  onChange: (patch: Partial<RoomPolicyDto>) => void;
}

const ROWS: Array<{ key: keyof RoomPolicyDto; label: string }> = [
  { key: 'allowChat', label: 'Send chat messages' },
  { key: 'allowScreenShare', label: 'Share their screen' },
  { key: 'allowReactions', label: 'Send reactions' },
];

export default function HostControlsDialog({ open, onClose, policy, onChange }: Props) {
  return (
    <Dialog open={open} onClose={onClose} aria-labelledby="host-controls-title" maxWidth="xs" fullWidth>
      <DialogTitle id="host-controls-title">Host controls</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Let everyone:</Typography>
        <Stack>
          {ROWS.map(({ key, label }) => (
            <FormControlLabel
              key={key}
              label={label}
              labelPlacement="start"
              sx={{ justifyContent: 'space-between', ml: 0 }}
              control={<Switch checked={policy[key]} onChange={(e) => onChange({ [key]: e.target.checked })} slotProps={{ input: { role: 'switch' } }} />}
            />
          ))}
        </Stack>
        <Typography variant="caption" color="text.secondary">The meeting admin can always do all of these.</Typography>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button variant="contained" onClick={onClose}>Done</Button>
      </DialogActions>
    </Dialog>
  );
}

import type { ReactNode } from 'react';
import {
  Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Switch, Typography,
} from '@mui/material';
import {
  FactCheck as AttendanceIcon,
  MeetingRoom as BreakoutIcon,
  MicOff as MuteAllIcon,
} from '@mui/icons-material';
import type { RoomPolicyDto } from '@a-meet/contracts';

export interface HostToolsDialogProps {
  open: boolean;
  onClose: () => void;
  policy: RoomPolicyDto;
  onPolicyChange: (patch: Partial<RoomPolicyDto>) => void;
  locked: boolean;
  onToggleLock: () => void;
  /** Number of breakout rooms currently open (0 = none). */
  breakoutsOpen: number;
  onOpenBreakouts: () => void;
  onDownloadAttendance: () => void;
  onMuteAll: () => void;
}

const PERMISSIONS: Array<{ key: keyof RoomPolicyDto; label: string }> = [
  { key: 'allowChat', label: 'Send chat messages' },
  { key: 'allowScreenShare', label: 'Share their screen' },
  { key: 'allowReactions', label: 'Send reactions' },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Stack sx={{ mt: 2.5, '&:first-of-type': { mt: 0 } }}>
      <Typography variant="overline" sx={{ display: 'block', color: 'text.secondary', fontSize: 11 }}>{title}</Typography>
      {children}
    </Stack>
  );
}

const switchRow = { justifyContent: 'space-between', ml: 0, mr: 0, py: 0.25 } as const;

/** Everything the meeting admin controls, in one place (instead of five menu items). */
export default function HostToolsDialog(props: HostToolsDialogProps) {
  const { open, onClose, policy, onPolicyChange, locked, onToggleLock, breakoutsOpen } = props;
  const toolButton = { justifyContent: 'flex-start', color: 'text.primary', borderColor: 'divider', py: 1.1, borderRadius: '12px' } as const;
  return (
    <Dialog open={open} onClose={onClose} aria-labelledby="host-tools-title" maxWidth="xs" fullWidth>
      <DialogTitle id="host-tools-title">Host tools</DialogTitle>
      <DialogContent>
        <Section title="Let everyone">
          {PERMISSIONS.map(({ key, label }) => (
            <FormControlLabel
              key={key}
              label={label}
              labelPlacement="start"
              sx={switchRow}
              control={<Switch checked={policy[key]} onChange={(e) => onPolicyChange({ [key]: e.target.checked })} slotProps={{ input: { role: 'switch' } }} />}
            />
          ))}
        </Section>
        <Section title="Access">
          <FormControlLabel
            label={<Box><Typography>Lock meeting</Typography><Typography variant="caption" color="text.secondary">New people must ask to join</Typography></Box>}
            labelPlacement="start"
            sx={switchRow}
            control={<Switch checked={locked} onChange={onToggleLock} slotProps={{ input: { role: 'switch', 'aria-label': 'Lock meeting' } }} />}
          />
        </Section>
        <Section title="Tools">
          <Stack spacing={1} sx={{ mt: 0.5 }}>
            <Button variant="outlined" startIcon={<BreakoutIcon />} sx={toolButton} onClick={() => { onClose(); props.onOpenBreakouts(); }}>
              Breakout rooms{breakoutsOpen ? ` · ${breakoutsOpen} open` : ''}
            </Button>
            <Button variant="outlined" startIcon={<AttendanceIcon />} sx={toolButton} onClick={props.onDownloadAttendance}>
              Download attendance
            </Button>
            <Button variant="outlined" startIcon={<MuteAllIcon />} sx={toolButton} onClick={props.onMuteAll}>
              Mute everyone
            </Button>
          </Stack>
        </Section>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button variant="contained" onClick={onClose}>Done</Button>
      </DialogActions>
    </Dialog>
  );
}

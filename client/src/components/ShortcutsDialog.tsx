import {
  Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography,
} from '@mui/material';
import { CALL_SHORTCUTS } from '../hooks/useCallShortcuts';

interface ShortcutsDialogProps { open: boolean; onClose: () => void }

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export default function ShortcutsDialog({ open, onClose }: ShortcutsDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} aria-labelledby="shortcuts-title" maxWidth="xs" fullWidth>
      <DialogTitle id="shortcuts-title">Keyboard shortcuts</DialogTitle>
      <DialogContent>
        <Stack spacing={1.25}>
          {CALL_SHORTCUTS.map((s) => (
            <Stack key={s.keys} direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
              <Typography variant="body2">{s.label}</Typography>
              <Box
                component="kbd"
                sx={{
                  fontFamily: 'monospace', fontSize: 12, px: 1, py: 0.25, borderRadius: 1,
                  bgcolor: 'action.hover', border: '1px solid', borderColor: 'divider', whiteSpace: 'nowrap',
                }}
              >
                {isMac ? s.keys.replace('Ctrl', '⌘').replace('Alt', '⌥') : s.keys}
              </Box>
            </Stack>
          ))}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} variant="contained">Done</Button>
      </DialogActions>
    </Dialog>
  );
}

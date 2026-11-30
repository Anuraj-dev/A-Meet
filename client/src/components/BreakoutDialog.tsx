import { useState, type FormEvent } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography,
} from '@mui/material';
import { BREAKOUT_LIMITS, type BreakoutStateDto } from '@a-meet/contracts';

export interface BreakoutDialogProps {
  open: boolean;
  onClose: () => void;
  /** Everyone who would be sent to a room (excludes the host). */
  people: Array<{ id: string; name: string }>;
  state: BreakoutStateDto | null;
  currentRoomId: string;
  onOpenRooms: (count: number, assignments: Record<string, number>) => Promise<string | null>;
  onBroadcast: (text: string) => Promise<string | null>;
  onCloseAll: () => Promise<string | null>;
  onJoinRoom: (roomId: string) => void;
}

export default function BreakoutDialog({
  open, onClose, people, state, currentRoomId, onOpenRooms, onBroadcast, onCloseAll, onJoinRoom,
}: BreakoutDialogProps) {
  const [count, setCount] = useState(() => Math.min(BREAKOUT_LIMITS.maxRooms, Math.max(1, Math.ceil(people.length / 3))));
  const [manual, setManual] = useState<Record<string, number>>({});
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = Boolean(state?.active);

  const run = async (action: () => Promise<string | null>, after?: () => void) => {
    setBusy(true);
    const err = await action();
    setBusy(false);
    setError(err ?? '');
    if (!err) after?.();
  };

  const openRooms = () => {
    const picks = Object.fromEntries(Object.entries(manual).filter(([, i]) => i < count));
    void run(() => onOpenRooms(count, picks));
  };

  const send = (e: FormEvent) => {
    e.preventDefault();
    if (message.trim()) void run(() => onBroadcast(message.trim()), () => setMessage(''));
  };

  return (
    <Dialog open={open} onClose={onClose} aria-labelledby="breakout-title" maxWidth="sm" fullWidth>
      <DialogTitle id="breakout-title">Breakout rooms</DialogTitle>
      <DialogContent>
        {!active ? (
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">
              Split the meeting into smaller rooms. People are shuffled evenly unless you place them.
            </Typography>
            <TextField
              type="number"
              label="Number of rooms"
              size="small"
              value={count}
              onChange={(e) => setCount(Math.max(1, Math.min(BREAKOUT_LIMITS.maxRooms, Number(e.target.value) || 1)))}
              slotProps={{ htmlInput: { min: 1, max: BREAKOUT_LIMITS.maxRooms } }}
              sx={{ width: 180 }}
            />
            {people.length > 0 ? (
              <Box>
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>Placement</Typography>
                <Stack spacing={0.75} sx={{ mt: 0.5, maxHeight: 260, overflowY: 'auto' }}>
                  {people.map((p) => (
                    <Stack key={p.id} direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                      <Typography variant="body2" noWrap>{p.name}</Typography>
                      <TextField
                        select
                        size="small"
                        value={manual[p.id] !== undefined && manual[p.id] < count ? String(manual[p.id] + 1) : 'auto'}
                        onChange={(e) => setManual((prev) => {
                          const next = { ...prev };
                          if (e.target.value === 'auto') delete next[p.id];
                          else next[p.id] = Number(e.target.value) - 1;
                          return next;
                        })}
                        slotProps={{ select: { native: true }, htmlInput: { 'aria-label': `Room for ${p.name}` } }}
                        sx={{ width: 130 }}
                      >
                        <option value="auto">Auto</option>
                        {Array.from({ length: count }, (_, i) => <option key={i} value={String(i + 1)}>Room {i + 1}</option>)}
                      </TextField>
                    </Stack>
                  ))}
                </Stack>
              </Box>
            ) : (
              <Typography variant="body2" color="text.secondary">Nobody else is here yet — rooms will start empty.</Typography>
            )}
          </Stack>
        ) : (
          <Stack spacing={2}>
            {currentRoomId !== state?.parentRoomId && state?.parentRoomId && (
              <Button variant="outlined" onClick={() => onJoinRoom(state.parentRoomId!)}>Back to main room</Button>
            )}
            <Stack component="ul" spacing={1} sx={{ p: 0, m: 0 }}>
              {state!.rooms.map((r) => (
                <Box
                  component="li"
                  key={r.roomId}
                  aria-label={r.name}
                  sx={{ listStyle: 'none', p: 1.25, borderRadius: 2, border: '1px solid', borderColor: r.roomId === currentRoomId ? 'primary.main' : 'divider' }}
                >
                  <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                    <Typography sx={{ fontWeight: 700 }}>{r.name}</Typography>
                    {r.roomId === currentRoomId ? (
                      <Chip size="small" color="primary" label="You're here" />
                    ) : (
                      <Button size="small" aria-label={`Join ${r.name}`} onClick={() => onJoinRoom(r.roomId)}>Join</Button>
                    )}
                  </Stack>
                  <Typography variant="body2" color="text.secondary">
                    {r.members.length ? r.members.map((m) => m.name).join(', ') : 'Empty'}
                  </Typography>
                </Box>
              ))}
            </Stack>
            <Box component="form" onSubmit={send} sx={{ display: 'flex', gap: 1 }}>
              <TextField
                size="small"
                fullWidth
                label="Message every room"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                slotProps={{ htmlInput: { maxLength: BREAKOUT_LIMITS.messageMax } }}
              />
              <Button type="submit" variant="outlined" disabled={busy || !message.trim()}>Send</Button>
            </Box>
          </Stack>
        )}
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button color="inherit" onClick={onClose}>{active ? 'Done' : 'Cancel'}</Button>
        {active ? (
          <Button color="error" variant="contained" disabled={busy} onClick={() => void run(onCloseAll, onClose)}>Close all rooms</Button>
        ) : (
          <Button variant="contained" disabled={busy} onClick={openRooms}>Open rooms</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

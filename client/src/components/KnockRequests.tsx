import { useState } from 'react';
import { Avatar, Box, Button, Stack, Typography } from '@mui/material';
import type { KnockDto } from '@a-meet/contracts';

interface Props {
  knocks: KnockDto[];
  /** Resolves true once the server confirms the answer, false if it failed. */
  onRespond: (socketId: string, admit: boolean) => Promise<boolean>;
}

// Host-only card: people asking to join a locked meeting. A guest stays
// listed until the server confirms the answer, so a failed or rate-limited
// request never makes a still-waiting guest vanish from the list.
export default function KnockRequests({ knocks, onRespond }: Props) {
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set());

  const respond = async (socketId: string, admit: boolean) => {
    setPending((prev) => new Set(prev).add(socketId));
    const ok = await onRespond(socketId, admit);
    setPending((prev) => { const next = new Set(prev); next.delete(socketId); return next; });
    if (ok) setAnswered((prev) => new Set(prev).add(socketId));
  };

  const visible = knocks.filter((k) => !answered.has(k.socketId));

  // One request at a time keeps a large batch under the server's rate limit.
  const admitAll = async () => {
    const ids = visible.filter((k) => !pending.has(k.socketId)).map((k) => k.socketId);
    setPending((prev) => new Set([...prev, ...ids]));
    for (const id of ids) await respond(id, true);
  };

  if (!visible.length) return null;
  return (
    <Box
      role="region"
      aria-label="Join requests"
      sx={{
        position: 'absolute', top: { xs: 64, sm: 72 }, right: { xs: 8, sm: 16 }, zIndex: 30,
        width: { xs: 'calc(100% - 16px)', sm: 340 }, p: 2, borderRadius: 3,
        bgcolor: 'control.surface', backdropFilter: 'blur(16px)', boxShadow: '0 10px 32px rgba(0,0,0,0.5)',
        border: '1px solid rgba(255,255,255,0.08)',
      }}
    >
      <Typography sx={{ fontWeight: 700, mb: 1 }}>
        {visible.length === 1 ? 'Someone wants to join' : `${visible.length} people want to join`}
      </Typography>
      <Stack spacing={1} sx={{ maxHeight: 240, overflowY: 'auto' }}>
        {visible.map((k) => {
          const busy = pending.has(k.socketId);
          return (
            <Stack key={k.socketId} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Avatar src={k.user.avatar} alt="" sx={{ width: 30, height: 30, fontSize: 13 }}>{k.user.name?.[0]}</Avatar>
              <Typography variant="body2" noWrap sx={{ flex: 1, fontWeight: 600 }}>{k.user.name}</Typography>
              <Button size="small" color="inherit" aria-label={`Deny ${k.user.name}`} disabled={busy} onClick={() => { void respond(k.socketId, false); }}>Deny</Button>
              <Button size="small" variant="contained" aria-label={`Admit ${k.user.name}`} disabled={busy} onClick={() => { void respond(k.socketId, true); }}>Admit</Button>
            </Stack>
          );
        })}
      </Stack>
      {visible.length > 1 && (
        <Button fullWidth size="small" sx={{ mt: 1.25 }} disabled={visible.every((k) => pending.has(k.socketId))} onClick={() => { void admitAll(); }}>
          Admit all
        </Button>
      )}
    </Box>
  );
}

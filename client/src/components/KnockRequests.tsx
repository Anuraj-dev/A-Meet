import { Avatar, Box, Button, Stack, Typography } from '@mui/material';
import type { KnockDto } from '@a-meet/contracts';

interface Props { knocks: KnockDto[]; onRespond: (socketId: string, admit: boolean) => void }

// Host-only card: people asking to join a locked meeting.
export default function KnockRequests({ knocks, onRespond }: Props) {
  if (!knocks.length) return null;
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
        {knocks.length === 1 ? 'Someone wants to join' : `${knocks.length} people want to join`}
      </Typography>
      <Stack spacing={1} sx={{ maxHeight: 240, overflowY: 'auto' }}>
        {knocks.map((k) => (
          <Stack key={k.socketId} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Avatar src={k.user.avatar} alt="" sx={{ width: 30, height: 30, fontSize: 13 }}>{k.user.name?.[0]}</Avatar>
            <Typography variant="body2" noWrap sx={{ flex: 1, fontWeight: 600 }}>{k.user.name}</Typography>
            <Button size="small" color="inherit" aria-label={`Deny ${k.user.name}`} onClick={() => onRespond(k.socketId, false)}>Deny</Button>
            <Button size="small" variant="contained" aria-label={`Admit ${k.user.name}`} onClick={() => onRespond(k.socketId, true)}>Admit</Button>
          </Stack>
        ))}
      </Stack>
      {knocks.length > 1 && (
        <Button fullWidth size="small" sx={{ mt: 1.25 }} onClick={() => knocks.forEach((k) => onRespond(k.socketId, true))}>
          Admit all
        </Button>
      )}
    </Box>
  );
}

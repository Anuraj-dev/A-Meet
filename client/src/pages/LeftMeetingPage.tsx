import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { Box, Button, Stack, Typography } from '@mui/material';
import {
  CallEnd as LeftIcon,
  EventBusy as EndedIcon,
  PersonRemove as RemovedIcon,
  Replay as RejoinIcon,
} from '@mui/icons-material';
import { formatDuration } from '../hooks/useTalkTime';
import { DK } from '../theme/theme';

interface LeftState { reason?: 'left' | 'ended' | 'removed'; durationMs?: number; audioOn?: boolean; videoOn?: boolean }
const AUTO_HOME_SECONDS = 60;

const COPY = {
  left: { title: 'You left the meeting', Icon: LeftIcon },
  ended: { title: 'The meeting has ended', Icon: EndedIcon },
  removed: { title: 'You were removed from the meeting', Icon: RemovedIcon },
} as const;

/** Post-call screen (Meet-style): what happened, how long, and a way back in. */
export default function LeftMeetingPage() {
  const { roomId = '' } = useParams();
  const navigate = useNavigate();
  const state = (useLocation().state ?? {}) as LeftState;
  const reason = state.reason ?? 'left';
  const { title, Icon } = COPY[reason];
  const [secondsLeft, setSecondsLeft] = useState(AUTO_HOME_SECONDS);

  useEffect(() => {
    const id = setInterval(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (secondsLeft <= 0) navigate('/', { replace: true });
  }, [secondsLeft, navigate]);

  const rejoin = () => navigate(`/room/${roomId}`, {
    state: { fromLobby: true, startAudioOn: Boolean(state.audioOn), startVideoOn: Boolean(state.videoOn) },
  });

  return (
    <Box sx={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', px: 3,
      bgcolor: DK.bg,
      backgroundImage: 'radial-gradient(900px 500px at 50% -10%, rgba(232,98,61,0.12), transparent 60%)',
    }}
    >
      <Stack spacing={2.5} sx={{ alignItems: 'center', textAlign: 'center', maxWidth: 460, animation: 'ameet-fade-in 0.4s ease-out' }}>
        <Box sx={{
          width: 72, height: 72, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
          bgcolor: reason === 'left' ? DK.emberSoft : 'rgba(255,255,255,0.06)', color: reason === 'left' ? DK.ember : DK.dim,
          border: `1px solid ${DK.line}`,
        }}
        >
          <Icon sx={{ fontSize: 32 }} />
        </Box>
        <Typography variant="h4" component="h1" sx={{ fontFamily: DK.display, fontWeight: 800, color: DK.ink, letterSpacing: '-0.02em' }}>
          {title}
        </Typography>
        {typeof state.durationMs === 'number' && state.durationMs >= 1000 && (
          <Typography sx={{ color: DK.dim, fontFamily: DK.font }}>
            You were in the call for {formatDuration(state.durationMs)}
          </Typography>
        )}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} sx={{ pt: 1, width: { xs: '100%', sm: 'auto' } }}>
          {reason === 'left' && (
            <Button variant="contained" size="large" startIcon={<RejoinIcon />} onClick={rejoin} sx={{ borderRadius: 999, px: 3.5 }}>
              Rejoin
            </Button>
          )}
          <Button
            variant="outlined"
            size="large"
            onClick={() => navigate('/', { replace: true })}
            sx={{ borderRadius: 999, px: 3.5, color: DK.ink, borderColor: DK.line2 }}
          >
            Return to home screen
          </Button>
        </Stack>
        <Typography variant="caption" sx={{ color: DK.faint, fontFamily: DK.font }} aria-live="off">
          Returning to the home screen in {Math.max(0, secondsLeft)} seconds
        </Typography>
      </Stack>
    </Box>
  );
}

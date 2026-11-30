import { Box, Typography } from '@mui/material';
import {
  AutoAwesome, BlurOn, Draw, FiberManualRecord, HowToVote, Lock, MeetingRoom, QuestionAnswer,
} from '@mui/icons-material';
import type { SvgIconComponent } from '@mui/icons-material';
import { DK } from '../theme/theme';

// eslint-disable-next-line react-refresh/only-export-components
export const FEATURES: ReadonlyArray<{ label: string; Icon: SvgIconComponent }> = [
  { label: 'Live polls', Icon: HowToVote },
  { label: 'Q&A', Icon: QuestionAnswer },
  { label: 'Whiteboard', Icon: Draw },
  { label: 'Breakout rooms', Icon: MeetingRoom },
  { label: 'AI notes', Icon: AutoAwesome },
  { label: 'Background blur', Icon: BlurOn },
  { label: 'Recording', Icon: FiberManualRecord },
  { label: 'Ask to join', Icon: Lock },
];

/** Landing-page strip of headline in-call features (staggered fade-in). */
export default function FeatureStrip() {
  return (
    <Box
      component="ul"
      aria-label="What's inside"
      sx={{
        listStyle: 'none', p: 0, m: 0, mt: { xs: 4, md: 5 },
        display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 1, maxWidth: 720,
      }}
    >
      {FEATURES.map(({ label, Icon }, i) => (
        <Box
          component="li"
          key={label}
          sx={{
            display: 'inline-flex', alignItems: 'center', gap: 0.75,
            px: 1.5, py: 0.75, borderRadius: 999,
            border: `1px solid ${DK.line}`,
            background: 'linear-gradient(180deg, rgba(255,255,255,0.06), rgba(255,255,255,0.02))',
            backdropFilter: 'blur(8px)',
            opacity: 0,
            animation: `ameet-fade-in 0.5s ${0.5 + i * 0.06}s ease-out forwards`,
            transition: 'border-color 0.2s ease, transform 0.2s ease',
            '&:hover': { borderColor: DK.line2, transform: 'translateY(-2px)' },
          }}
        >
          <Icon sx={{ fontSize: 15, color: i % 2 ? DK.sage : DK.ember }} />
          <Typography component="span" sx={{ fontSize: 13, fontWeight: 600, color: DK.dim, fontFamily: DK.font }}>
            {label}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

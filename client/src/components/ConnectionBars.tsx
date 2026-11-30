import { Box, Tooltip } from '@mui/material';
import type { Quality, QualitySample } from '../utils/connection-quality';

const LEVEL: Record<Exclude<Quality, 'unknown'>, { bars: number; color: string; label: string }> = {
  good: { bars: 3, color: '#34d399', label: 'Connection: good' },
  fair: { bars: 2, color: '#fbbf24', label: 'Connection: fair' },
  poor: { bars: 1, color: '#f87171', label: 'Connection: poor — video may freeze' },
};

export default function ConnectionBars({ quality, sample }: { quality: Quality; sample: QualitySample }) {
  if (quality === 'unknown') return null;
  const { bars, color, label } = LEVEL[quality];
  const detail = [
    sample.rttMs !== null ? `${sample.rttMs} ms round trip` : null,
    sample.lossPct !== null ? `${sample.lossPct.toFixed(1)}% packet loss` : null,
  ].filter(Boolean).join(' · ');
  return (
    <Tooltip title={detail ? `${label} (${detail})` : label}>
      <Box role="img" aria-label={label} sx={{ display: 'inline-flex', alignItems: 'flex-end', gap: '2px', height: 14, px: 0.5 }}>
        {[1, 2, 3].map((i) => (
          <Box key={i} sx={{ width: 3, height: 4 + i * 3, borderRadius: 1, bgcolor: i <= bars ? color : 'rgba(255,255,255,0.2)' }} />
        ))}
      </Box>
    </Tooltip>
  );
}

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Avatar, Box, Button, Chip, IconButton, Stack, Tooltip, Typography,
} from '@mui/material';
import type { MeetingSummaryDto } from '@a-meet/contracts';
import { summaryToMarkdown } from '../utils/transcript';
import {
  AutoAwesome as SparkleIcon,
  Close as CloseIcon,
  ContentCopy as CopyIcon,
  Download as DownloadIcon,
  GraphicEq as ListeningIcon,
  Notes as NotesIcon,
  StopCircleOutlined as StopIcon,
} from '@mui/icons-material';

interface TranscriptSpeaker { name?: string; avatar?: string }
interface TranscriptEntry {
  id: string;
  speaker?: TranscriptSpeaker;
  ts: string | number | Date;
  text: string;
}
interface TranscriptPanelProps {
  open: boolean;
  entries: TranscriptEntry[];
  active: boolean;
  contributorError?: string;
  isHost: boolean;
  canContribute: boolean;
  onEnableContribution: () => void;
  onStop: () => void;
  onDownload: () => void;
  onClose: () => void;
  summary?: MeetingSummaryDto | null;
  summarizing?: boolean;
  summaryError?: string;
  /** Host-only; omitted when AI notes are unavailable. */
  onSummarize?: () => void;
}

function NotesList({ title, items }: { title: string; items: ReactNode[] }) {
  if (!items.length) return null;
  return (
    <Box sx={{ mt: 1.25 }}>
      <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase', letterSpacing: 0.4 }}>{title}</Typography>
      <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.25 }}>
        {items.map((item, i) => <Typography key={i} component="li" variant="body2" sx={{ mb: 0.25 }}>{item}</Typography>)}
      </Box>
    </Box>
  );
}

function formatTime(ts: string | number | Date): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export default function TranscriptPanel({
  open,
  entries,
  active,
  contributorError,
  isHost,
  canContribute,
  onEnableContribution,
  onStop,
  onDownload,
  onClose,
  summary = null,
  summarizing = false,
  summaryError = '',
  onSummarize,
}: TranscriptPanelProps) {
  const [copied, setCopied] = useState(false);
  const stale = Boolean(summary && entries.length > summary.entryCount);
  const showNotes = Boolean(summary || (isHost && onSummarize && entries.length));
  const bottomRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (open) bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [open, entries.length]);

  if (!open) return null;

  return (
    <Box
      component="aside"
      aria-label="Meeting transcript"
      sx={{
        position: { xs: 'absolute', sm: 'relative' },
        inset: { xs: '64px 0 0', sm: 'auto' },
        zIndex: 20,
        width: { xs: '100%', sm: 372 },
        minWidth: { sm: 372 },
        height: { xs: 'calc(100% - 64px)', sm: 'auto' },
        m: { xs: 0, sm: 1 },
        ml: { sm: 0 },
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        overflow: 'hidden',
        bgcolor: { xs: 'panel.sheet', sm: 'background.paper' },
        borderRadius: { xs: '20px 20px 0 0', sm: 3 },
        border: { sm: '1px solid rgba(255,255,255,0.06)' },
        backdropFilter: 'blur(22px)',
        animation: 'ameet-fade-in 0.22s ease-out',
      }}
    >
      <Box sx={{ px: 2.25, pt: 2, pb: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Box sx={{ textAlign: 'left' }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Typography sx={{ fontFamily: '"Bricolage Grotesque", system-ui, sans-serif', fontWeight: 650, fontSize: 18 }}>
                Meeting transcript
              </Typography>
              <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: active ? 'error.main' : 'text.disabled' }} />
            </Stack>
            <Typography variant="caption" color="text.secondary">
              One shared transcript · English
            </Typography>
          </Box>
          <Stack direction="row" spacing={0.25}>
            <Tooltip title={entries.length ? 'Download shared transcript' : 'Nothing to download yet'}>
              <span>
                <IconButton aria-label="Download transcript" onClick={onDownload} disabled={!entries.length}>
                  <DownloadIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
            <IconButton aria-label="Close transcript" onClick={onClose}><CloseIcon /></IconButton>
          </Stack>
        </Stack>

        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 1.5, flexWrap: 'wrap', rowGap: 1 }}>
          <Chip
            size="small"
            icon={<ListeningIcon />}
            label={active ? 'Live' : 'Stopped'}
            color={active ? 'error' : 'default'}
            variant={active ? 'filled' : 'outlined'}
          />
          {isHost && active ? (
            <Button size="small" color="inherit" startIcon={<StopIcon />} onClick={onStop} sx={{ ml: 'auto !important' }}>
              Stop for everyone
            </Button>
          ) : null}
        </Stack>
      </Box>

      {active && !canContribute ? (
        <Box sx={{ mx: 2, mt: 1.5, p: 1.5, borderRadius: 2, bgcolor: 'rgba(42,180,160,0.08)', border: '1px solid rgba(42,180,160,0.22)', textAlign: 'left' }}>
          <Typography variant="body2" sx={{ fontWeight: 650 }}>Your microphone is not contributing yet</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', my: 0.75 }}>
            Allow English speech recognition so your words can be added to the shared transcript.
          </Typography>
          <Button size="small" variant="contained" onClick={onEnableContribution}>Enable my transcription</Button>
        </Box>
      ) : null}

      {contributorError ? (
        <Typography variant="caption" color="error.light" sx={{ px: 2.25, pt: 1.25, textAlign: 'left' }}>
          {contributorError}
        </Typography>
      ) : null}

      {showNotes ? (
        <Box role="region" aria-label="AI notes" sx={{ mx: 2, mt: 1.5, p: 1.5, borderRadius: 2, bgcolor: 'rgba(161,66,244,0.08)', border: '1px solid rgba(161,66,244,0.28)', textAlign: 'left', maxHeight: '45%', overflowY: 'auto', flexShrink: 0 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <SparkleIcon sx={{ fontSize: 18, color: '#c58af9' }} />
            <Typography variant="body2" sx={{ fontWeight: 700, flex: 1 }}>AI notes</Typography>
            {summary ? (
              <Tooltip title={copied ? 'Copied' : 'Copy notes as Markdown'}>
                <IconButton
                  size="small"
                  aria-label="Copy AI notes"
                  onClick={() => {
                    void navigator.clipboard?.writeText(summaryToMarkdown(summary)).then(() => setCopied(true), () => {});
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  <CopyIcon sx={{ fontSize: 16 }} />
                </IconButton>
              </Tooltip>
            ) : null}
            {isHost && onSummarize && (!summary || stale || summarizing) ? (
              <Button size="small" variant="outlined" onClick={onSummarize} disabled={summarizing} sx={{ borderColor: 'rgba(197,138,249,0.5)', color: '#c58af9' }}>
                {summarizing ? 'Generating…' : summary ? 'Update AI notes' : 'Generate AI notes'}
              </Button>
            ) : null}
          </Stack>
          {summaryError ? <Typography variant="caption" color="error.light" sx={{ display: 'block', mt: 0.75 }}>{summaryError}</Typography> : null}
          {summary ? (
            <>
              <Typography variant="body2" sx={{ mt: 1, lineHeight: 1.55 }}>{summary.summary}</Typography>
              <NotesList title="Key points" items={summary.keyPoints} />
              <NotesList title="Decisions" items={summary.decisions} />
              <NotesList
                title="Action items"
                items={summary.actionItems.map((a) => (a.owner ? <><strong>{a.owner}</strong> — {a.task}</> : a.task))}
              />
              <Typography variant="caption" color="text.disabled" sx={{ display: 'block', mt: 1 }}>
                Generated by {summary.generatedBy} from {summary.entryCount} transcript lines{stale ? ' · transcript has grown since' : ''}
              </Typography>
            </>
          ) : !summaryError ? (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
              Summarize the conversation into key points, decisions and action items — shared with everyone.
            </Typography>
          ) : null}
        </Box>
      ) : null}

      <Box sx={{ flex: 1, overflowY: 'auto', px: 2.25, py: 2, contentVisibility: 'auto' }}>
        {!entries.length ? (
          <Stack sx={{ alignItems: 'center', justifyContent: 'center', minHeight: 260, color: 'text.secondary', textAlign: 'center', px: 3 }}>
            <NotesIcon sx={{ fontSize: 36, mb: 1.5, opacity: 0.5 }} />
            <Typography sx={{ fontWeight: 650, color: 'text.primary' }}>The conversation will appear here</Typography>
            <Typography variant="body2" sx={{ mt: 0.5 }}>
              Finalized speech from every participating microphone is merged by the server.
            </Typography>
          </Stack>
        ) : null}

        <Stack spacing={2.25}>
          {entries.map((entry) => (
            <Box key={entry.id} sx={{ display: 'flex', gap: 1.25, textAlign: 'left' }}>
              <Avatar src={entry.speaker?.avatar} alt="" sx={{ width: 30, height: 30, fontSize: 12 }}>
                {entry.speaker?.name?.[0] || '?'}
              </Avatar>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', justifyContent: 'space-between' }}>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>{entry.speaker?.name || 'Participant'}</Typography>
                  <Typography variant="caption" color="text.disabled">{formatTime(entry.ts)}</Typography>
                </Stack>
                <Typography variant="body2" sx={{ color: 'text.secondary', lineHeight: 1.55, mt: 0.35, wordBreak: 'break-word' }}>
                  {entry.text}
                </Typography>
              </Box>
            </Box>
          ))}
        </Stack>
        <div ref={bottomRef} />
      </Box>
    </Box>
  );
}

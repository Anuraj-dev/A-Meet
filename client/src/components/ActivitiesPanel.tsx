import { useRef, useState, type FormEvent } from 'react';
import {
  Alert, Avatar, Box, Button, Chip, FormControlLabel, IconButton, LinearProgress, Stack,
  Switch, Tab, Tabs, TextField, Tooltip, Typography,
} from '@mui/material';
import {
  Add as AddIcon,
  CheckCircle as AnsweredIcon,
  CheckCircleOutlined as MarkAnsweredIcon,
  Close as CloseIcon,
  DeleteOutlined as DeleteIcon,
  HowToVote as PollIcon,
  PushPin as PinIcon,
  PushPinOutlined as UnpinnedIcon,
  QuestionAnswer as QaIcon,
  ThumbUp as UpvotedIcon,
  ThumbUpOutlined as UpvoteIcon,
} from '@mui/icons-material';
import { POLL_LIMITS, QA_LIMITS, type PollCreatePayload, type PollDto, type QuestionDto } from '@a-meet/contracts';
import { usePanelDialog } from '../hooks/usePanelDialog';

type Action<A extends unknown[]> = (...args: A) => Promise<string | null>;

export interface ActivitiesPanelProps {
  polls: PollDto[];
  questions: QuestionDto[];
  isHost: boolean;
  currentUserId?: string;
  createPoll: Action<[PollCreatePayload]>;
  vote: Action<[string, string]>;
  closePoll: Action<[string]>;
  ask: Action<[string, boolean]>;
  upvote: Action<[string]>;
  markAnswered: Action<[string, boolean]>;
  pin: Action<[string, boolean]>;
  deleteQuestion: Action<[string]>;
  onClose: () => void;
  initialTab?: 'polls' | 'qa';
}

const pct = (votes: number, total: number) => (total ? Math.round((votes / total) * 100) : 0);

function PollComposer({ onCreate, onCancel }: { onCreate: ActivitiesPanelProps['createPoll']; onCancel: () => void }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [anonymous, setAnonymous] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const filled = options.map((o) => o.trim()).filter(Boolean);
    const err = await onCreate({ question: question.trim(), options: filled, anonymous });
    setBusy(false);
    if (err) { setError(err); return; }
    onCancel();
  }

  return (
    <Box component="form" onSubmit={submit} sx={{ p: 2, borderRadius: 2, bgcolor: 'rgba(255,255,255,0.04)', border: '1px solid', borderColor: 'divider' }}>
      <Stack spacing={1.5}>
        <TextField
          label="Question" size="small" autoFocus value={question}
          onChange={(e) => setQuestion(e.target.value)}
          slotProps={{ htmlInput: { maxLength: POLL_LIMITS.questionMax } }}
        />
        {options.map((opt, i) => (
          <Stack key={i} direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
            <TextField
              label={`Option ${i + 1}`} size="small" fullWidth value={opt}
              onChange={(e) => setOptions((prev) => prev.map((o, j) => (j === i ? e.target.value : o)))}
              slotProps={{ htmlInput: { maxLength: POLL_LIMITS.optionMax } }}
            />
            {options.length > POLL_LIMITS.minOptions && (
              <IconButton aria-label={`Remove option ${i + 1}`} size="small" onClick={() => setOptions((prev) => prev.filter((_, j) => j !== i))}>
                <CloseIcon fontSize="small" />
              </IconButton>
            )}
          </Stack>
        ))}
        {options.length < POLL_LIMITS.maxOptions && (
          <Button size="small" startIcon={<AddIcon />} onClick={() => setOptions((prev) => [...prev, ''])} sx={{ alignSelf: 'flex-start' }}>
            Add option
          </Button>
        )}
        <FormControlLabel
          control={<Switch size="small" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />}
          label={<Typography variant="body2">Anonymous votes</Typography>}
        />
        {error && <Alert severity="error" sx={{ py: 0 }}>{error}</Alert>}
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
          <Button size="small" color="inherit" onClick={onCancel}>Cancel</Button>
          <Button size="small" type="submit" variant="contained" disabled={busy}>Launch</Button>
        </Stack>
      </Stack>
    </Box>
  );
}

function PollCard({ poll, canClose, onVote, onClose }: {
  poll: PollDto; canClose: boolean; onVote: (optionId: string) => void; onClose: () => void;
}) {
  const showResults = poll.closed || poll.myVote !== null;
  return (
    <Box component="li" sx={{ listStyle: 'none', p: 1.75, borderRadius: 2, bgcolor: 'rgba(255,255,255,0.04)', border: '1px solid', borderColor: 'divider' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <Typography sx={{ fontWeight: 650, wordBreak: 'break-word' }}>{poll.question}</Typography>
        {poll.closed && <Chip size="small" label="Ended" />}
      </Stack>
      <Typography variant="caption" color="text.secondary">
        {poll.createdBy.name}{poll.anonymous ? ' · Anonymous' : ''}
      </Typography>
      <Stack spacing={1} sx={{ mt: 1.25 }}>
        {poll.options.map((o) => {
          const mine = poll.myVote === o.id;
          const share = pct(o.votes, poll.totalVotes);
          const body = (
            <Box sx={{ width: '100%', textAlign: 'left' }}>
              <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: mine ? 700 : 500, wordBreak: 'break-word' }}>
                  {o.text}{mine ? ' ✓' : ''}
                </Typography>
                {showResults && <Typography variant="body2" sx={{ fontWeight: 600 }}>{share}%</Typography>}
              </Stack>
              {showResults && (
                <LinearProgress variant="determinate" value={share} sx={{ mt: 0.5, height: 6, borderRadius: 3 }} color={mine ? 'primary' : 'inherit'} />
              )}
            </Box>
          );
          const voters = o.voters?.map((v) => v.name).join(', ');
          if (poll.closed) {
            return <Tooltip key={o.id} title={voters || ''}><Box sx={{ px: 1.5, py: 1 }}>{body}</Box></Tooltip>;
          }
          return (
            <Tooltip key={o.id} title={showResults && voters ? voters : ''}>
              <Button
                aria-label={`Vote for ${o.text}`}
                aria-pressed={mine}
                variant={mine ? 'contained' : 'outlined'}
                color={mine ? 'primary' : 'inherit'}
                onClick={() => onVote(o.id)}
                sx={{ textTransform: 'none', justifyContent: 'flex-start', borderColor: 'divider', py: 1 }}
              >
                {body}
              </Button>
            </Tooltip>
          );
        })}
      </Stack>
      <Stack direction="row" sx={{ mt: 1, alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography variant="caption" color="text.secondary">
          {poll.totalVotes} {poll.totalVotes === 1 ? 'vote' : 'votes'}
        </Typography>
        {canClose && !poll.closed && (
          <Button size="small" color="inherit" onClick={onClose}>End poll</Button>
        )}
      </Stack>
    </Box>
  );
}

function QuestionItem({ q, isHost, onUpvote, onAnswer, onPin, onDelete }: {
  q: QuestionDto; isHost: boolean;
  onUpvote: () => void; onAnswer: () => void; onPin: () => void; onDelete: () => void;
}) {
  return (
    <Box
      component="li"
      sx={{
        listStyle: 'none', p: 1.5, borderRadius: 2, display: 'flex', gap: 1.25,
        bgcolor: q.pinned ? 'rgba(42,180,160,0.10)' : 'rgba(255,255,255,0.04)',
        border: '1px solid', borderColor: q.pinned ? 'primary.main' : 'divider',
        opacity: q.answered ? 0.65 : 1,
      }}
    >
      <Avatar src={q.author?.avatar} alt="" sx={{ width: 28, height: 28, fontSize: 12 }}>
        {q.author?.name?.[0] ?? '?'}
      </Avatar>
      <Box sx={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography variant="caption" sx={{ fontWeight: 700 }}>{q.author?.name ?? 'Anonymous'}</Typography>
          {q.pinned && <Chip size="small" color="primary" label="Pinned" sx={{ height: 18 }} />}
          {q.answered && <Chip size="small" icon={<AnsweredIcon />} label="Answered" sx={{ height: 18 }} />}
        </Stack>
        <Typography variant="body2" sx={{ mt: 0.25, wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>{q.text}</Typography>
        <Stack direction="row" spacing={0.25} sx={{ mt: 0.5, alignItems: 'center' }}>
          <Button
            size="small"
            aria-label={q.upvotedByMe ? 'Remove upvote' : 'Upvote'}
            aria-pressed={q.upvotedByMe}
            color={q.upvotedByMe ? 'primary' : 'inherit'}
            startIcon={q.upvotedByMe ? <UpvotedIcon fontSize="small" /> : <UpvoteIcon fontSize="small" />}
            onClick={onUpvote}
            sx={{ minWidth: 0, px: 1 }}
          >
            {q.upvotes}
          </Button>
          <Box sx={{ flex: 1 }} />
          {isHost && (
            <Tooltip title={q.pinned ? 'Unpin' : 'Pin to top'}>
              <IconButton size="small" aria-label={q.pinned ? 'Unpin question' : 'Pin question'} onClick={onPin}>
                {q.pinned ? <PinIcon fontSize="small" /> : <UnpinnedIcon fontSize="small" />}
              </IconButton>
            </Tooltip>
          )}
          {isHost && (
            <Tooltip title={q.answered ? 'Mark unanswered' : 'Mark answered'}>
              <IconButton size="small" aria-label={q.answered ? 'Mark unanswered' : 'Mark answered'} onClick={onAnswer}>
                {q.answered ? <AnsweredIcon fontSize="small" /> : <MarkAnsweredIcon fontSize="small" />}
              </IconButton>
            </Tooltip>
          )}
          {(isHost || q.mine) && (
            <Tooltip title="Delete">
              <IconButton size="small" aria-label="Delete question" onClick={onDelete}>
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
        </Stack>
      </Box>
    </Box>
  );
}

export default function ActivitiesPanel(props: ActivitiesPanelProps) {
  const { polls, questions, isHost, currentUserId, onClose } = props;
  const [tab, setTab] = useState<'polls' | 'qa'>(props.initialTab ?? 'polls');
  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);
  const askingRef = useRef(false);
  const { initialFocusRef, panelRef, onKeyDown } = usePanelDialog<HTMLHeadingElement>(onClose);

  const report = (p: Promise<string | null>) => { void p.then((err) => setError(err ?? '')); };

  async function submitQuestion(e: FormEvent) {
    e.preventDefault();
    // Synchronous guard: a second Enter before the re-render must not repost.
    if (!draft.trim() || askingRef.current) return;
    const submitted = draft;
    askingRef.current = true;
    setAsking(true);
    try {
      const err = await props.ask(submitted.trim(), anonymous);
      if (err) { setError(err); return; }
      setError('');
      // Only clear the draft that was posted, not one typed while waiting.
      setDraft((current) => (current === submitted ? '' : current));
    } finally {
      askingRef.current = false;
      setAsking(false);
    }
  }

  const newestFirst = [...polls].reverse();

  return (
    <Box
      component="aside"
      aria-label="Activities"
      ref={panelRef}
      onKeyDown={onKeyDown}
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
      <Box sx={{ px: 2.25, pt: 2, borderBottom: '1px solid', borderColor: 'divider' }}>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography ref={initialFocusRef} tabIndex={-1} component="h2" sx={{ fontFamily: '"Bricolage Grotesque", system-ui, sans-serif', fontWeight: 650, fontSize: 18, outline: 'none' }}>
            Activities
          </Typography>
          <IconButton aria-label="Close activities" onClick={onClose}><CloseIcon /></IconButton>
        </Stack>
        <Tabs value={tab} onChange={(_, v) => { setTab(v); setError(''); }} variant="fullWidth">
          <Tab value="polls" icon={<PollIcon fontSize="small" />} iconPosition="start" label={`Polls${polls.length ? ` (${polls.length})` : ''}`} sx={{ minHeight: 48 }} />
          <Tab value="qa" icon={<QaIcon fontSize="small" />} iconPosition="start" label={`Q&A${questions.length ? ` (${questions.length})` : ''}`} sx={{ minHeight: 48 }} />
        </Tabs>
      </Box>

      {error && <Alert severity="error" onClose={() => setError('')} sx={{ mx: 2, mt: 1.5 }}>{error}</Alert>}

      <Box sx={{ flex: 1, overflowY: 'auto', px: 2, py: 2 }}>
        {tab === 'polls' ? (
          <Stack spacing={1.5}>
            {composing ? (
              <PollComposer onCreate={props.createPoll} onCancel={() => setComposing(false)} />
            ) : (
              <Button variant="contained" startIcon={<AddIcon />} onClick={() => setComposing(true)}>
                Start a poll
              </Button>
            )}
            {!polls.length && !composing && (
              <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 4 }}>
                No polls yet. Ask the room a quick question and see results live.
              </Typography>
            )}
            <Stack component="ul" spacing={1.5} sx={{ p: 0, m: 0 }}>
              {newestFirst.map((p) => (
                <PollCard
                  key={p.id}
                  poll={p}
                  canClose={isHost || p.createdBy.id === currentUserId}
                  onVote={(optionId) => report(props.vote(p.id, optionId))}
                  onClose={() => report(props.closePoll(p.id))}
                />
              ))}
            </Stack>
          </Stack>
        ) : (
          <Stack spacing={1.5}>
            <Box component="form" onSubmit={submitQuestion}>
              <TextField
                label="Ask a question" fullWidth multiline maxRows={4} size="small"
                value={draft} onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submitQuestion(e); } }}
                slotProps={{ htmlInput: { maxLength: QA_LIMITS.questionMax } }}
              />
              <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mt: 0.5 }}>
                <FormControlLabel
                  control={<Switch size="small" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />}
                  label={<Typography variant="body2">Ask anonymously</Typography>}
                />
                <Button type="submit" size="small" variant="contained" disabled={!draft.trim() || asking}>Post</Button>
              </Stack>
            </Box>
            {!questions.length && (
              <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 4 }}>
                No questions yet. Upvote the ones you want answered.
              </Typography>
            )}
            <Stack component="ul" spacing={1} sx={{ p: 0, m: 0 }}>
              {questions.map((q) => (
                <QuestionItem
                  key={q.id}
                  q={q}
                  isHost={isHost}
                  onUpvote={() => report(props.upvote(q.id))}
                  onAnswer={() => report(props.markAnswered(q.id, !q.answered))}
                  onPin={() => report(props.pin(q.id, !q.pinned))}
                  onDelete={() => report(props.deleteQuestion(q.id))}
                />
              ))}
            </Stack>
          </Stack>
        )}
      </Box>
    </Box>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Avatar, Box, Button, Stack, Typography } from '@mui/material';
import type { KnockDto } from '@a-meet/contracts';

/**
 * The server's verdict on an answer. `retryAfterMs` marks a rate-limited
 * answer that was dropped and can be sent again after that wait.
 */
export type KnockAnswer = { ok: true } | { ok: false; retryAfterMs?: number };

interface Props {
  knocks: KnockDto[];
  /** Settles once the server confirmed the answer, or why it did not. */
  onRespond: (knock: KnockDto, admit: boolean) => Promise<KnockAnswer>;
}

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

// Host-only card: people asking to join a locked meeting. A guest stays
// listed until the server confirms the answer, so a failed or rate-limited
// request never makes a still-waiting guest vanish from the list. Rows are
// keyed by request id: a guest who asks again (even from the same
// connection) is a new request and shows up again.
export default function KnockRequests({ knocks, onRespond }: Props) {
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set());
  const listed = useRef(knocks);
  const mounted = useRef(true);
  useEffect(() => { listed.current = knocks; });
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const stillWaiting = (requestId: string) => mounted.current && listed.current.some((k) => k.requestId === requestId);

  // A rate-limited answer is sent again once the server's wait has passed,
  // for as long as the guest is still waiting.
  const respond = async (knock: KnockDto, admit: boolean) => {
    const id = knock.requestId;
    setPending((prev) => new Set(prev).add(id));
    let answer = await onRespond(knock, admit);
    while (!answer.ok && answer.retryAfterMs !== undefined) {
      await wait(answer.retryAfterMs);
      if (!stillWaiting(id)) break;
      answer = await onRespond(knock, admit);
    }
    if (!mounted.current) return;
    setPending((prev) => { const next = new Set(prev); next.delete(id); return next; });
    if (answer.ok) setAnswered((prev) => new Set(prev).add(id));
  };

  const visible = knocks.filter((k) => !answered.has(k.requestId));

  // One request at a time keeps a large batch under the server's rate limit.
  const admitAll = async () => {
    const batch = visible.filter((k) => !pending.has(k.requestId));
    setPending((prev) => new Set([...prev, ...batch.map((k) => k.requestId)]));
    for (const knock of batch) {
      if (!stillWaiting(knock.requestId)) {
        setPending((prev) => { const next = new Set(prev); next.delete(knock.requestId); return next; });
        continue;
      }
      await respond(knock, true);
    }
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
          const busy = pending.has(k.requestId);
          return (
            <Stack key={k.requestId} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Avatar src={k.user.avatar} alt="" sx={{ width: 30, height: 30, fontSize: 13 }}>{k.user.name?.[0]}</Avatar>
              <Typography variant="body2" noWrap sx={{ flex: 1, fontWeight: 600 }}>{k.user.name}</Typography>
              <Button size="small" color="inherit" aria-label={`Deny ${k.user.name}`} disabled={busy} onClick={() => { void respond(k, false); }}>Deny</Button>
              <Button size="small" variant="contained" aria-label={`Admit ${k.user.name}`} disabled={busy} onClick={() => { void respond(k, true); }}>Admit</Button>
            </Stack>
          );
        })}
      </Stack>
      {visible.length > 1 && (
        <Button fullWidth size="small" sx={{ mt: 1.25 }} disabled={visible.every((k) => pending.has(k.requestId))} onClick={() => { void admitAll(); }}>
          Admit all
        </Button>
      )}
    </Box>
  );
}

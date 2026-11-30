import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PollCreatePayload, PollDto, QuestionDto } from '@a-meet/contracts';
import type { AppSocket } from '../services/socket';
import { KnownIds } from '../utils/known-ids';

type AckLike = { error?: string } | undefined;
const ACK_TIMEOUT_MS = 8000;

function sortQuestions(list: QuestionDto[]) {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.answered !== b.answered) return a.answered ? 1 : -1;
    if (a.upvotes !== b.upvotes) return b.upvotes - a.upvotes;
    return a.createdAt - b.createdAt;
  });
}

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx === -1) return [...list, item];
  const next = list.slice();
  next[idx] = item;
  return next;
}

/** Room polls + Q&A state, kept in sync with the server over the socket. */
export function useCollab(socket: AppSocket) {
  const [polls, setPolls] = useState<PollDto[]>([]);
  const [rawQuestions, setQuestions] = useState<QuestionDto[]>([]);
  const [unseen, setUnseen] = useState(0);
  const knownPolls = useRef(new KnownIds());
  const knownQuestions = useRef(new KnownIds());

  useEffect(() => {
    const noteNew = (known: KnownIds, id: string) => {
      if (known.noteNew(id)) setUnseen((n) => n + 1);
    };
    const onPollSnapshot = (list: PollDto[]) => { knownPolls.current.reset(list.map((p) => p.id)); setPolls(list); };
    const onPollUpdate = (p: PollDto) => { noteNew(knownPolls.current, p.id); setPolls((prev) => upsert(prev, p)); };
    const onQaSnapshot = (list: QuestionDto[]) => { knownQuestions.current.reset(list.map((q) => q.id)); setQuestions(list); };
    const onQaUpdate = (q: QuestionDto) => { noteNew(knownQuestions.current, q.id); setQuestions((prev) => upsert(prev, q)); };
    const onQaRemoved = ({ id }: { id: string }) => {
      knownQuestions.current.forget(id);
      setQuestions((prev) => prev.filter((q) => q.id !== id));
    };

    socket.on('poll-snapshot', onPollSnapshot);
    socket.on('poll-update', onPollUpdate);
    socket.on('qa-snapshot', onQaSnapshot);
    socket.on('qa-update', onQaUpdate);
    socket.on('qa-removed', onQaRemoved);
    return () => {
      socket.off('poll-snapshot', onPollSnapshot);
      socket.off('poll-update', onPollUpdate);
      socket.off('qa-snapshot', onQaSnapshot);
      socket.off('qa-update', onQaUpdate);
      socket.off('qa-removed', onQaRemoved);
    };
  }, [socket]);

  // Emit with an ack timeout; resolve to an error message or null on success.
  const request = useCallback((event: string, payload: unknown) => new Promise<string | null>((resolve) => {
    // Event names are typed at each call site below; the dynamic emit is safe.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (socket.timeout(ACK_TIMEOUT_MS) as any).emit(event, payload, (err: unknown, response: AckLike) => {
      if (err || !response) return resolve("Couldn't reach the server — try again");
      return resolve(response.error ?? null);
    });
  }), [socket]);

  const questions = useMemo(() => sortQuestions(rawQuestions), [rawQuestions]);

  return {
    polls,
    questions,
    unseen,
    markSeen: useCallback(() => setUnseen(0), []),
    createPoll: useCallback((payload: PollCreatePayload) => request('poll-create', payload), [request]),
    vote: useCallback((pollId: string, optionId: string) => request('poll-vote', { pollId, optionId }), [request]),
    closePoll: useCallback((pollId: string) => request('poll-close', { pollId }), [request]),
    ask: useCallback((text: string, anonymous: boolean) => request('qa-ask', { text, anonymous }), [request]),
    upvote: useCallback((id: string) => request('qa-upvote', { id }), [request]),
    markAnswered: useCallback((id: string, answered: boolean) => request('qa-answer', { id, answered }), [request]),
    pin: useCallback((id: string, pinned: boolean) => request('qa-pin', { id, pinned }), [request]),
    deleteQuestion: useCallback((id: string) => request('qa-delete', { id }), [request]),
  };
}

export type CollabApi = ReturnType<typeof useCollab>;

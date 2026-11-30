import { useCallback, useEffect, useState } from 'react';
import type { MeetingSummaryDto } from '@a-meet/contracts';
import type { AppSocket } from '../services/socket';

/** The later of two sets of notes, by transcript revision, then generation time. */
export function newerNotes(current: MeetingSummaryDto | null, incoming: MeetingSummaryDto): MeetingSummaryDto {
  if (!current) return incoming;
  const rev = (s: MeetingSummaryDto) => s.transcriptRevision ?? -1;
  if (rev(incoming) !== rev(current)) return rev(incoming) > rev(current) ? incoming : current;
  return incoming.generatedAt >= current.generatedAt ? incoming : current;
}

/**
 * AI meeting notes for the current room. Notes arrive both as the reply to our
 * own request and as broadcasts; whichever order they land in, the newest
 * transcript revision wins. Notes belong to the room they were made in.
 */
export function useMeetingNotes(socket: AppSocket, roomId: string) {
  // `stale`: the socket reconnected, possibly to a restarted server whose
  // transcript revisions start over, so the next notes win regardless.
  const [stored, setStored] = useState<{ roomId: string; summary: MeetingSummaryDto; stale?: boolean } | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState('');

  const apply = useCallback((forRoom: string, incoming: MeetingSummaryDto) => {
    setStored((prev) => {
      const current = prev?.roomId === forRoom ? prev.summary : null;
      const next = prev?.roomId === forRoom && prev.stale ? incoming : newerNotes(current, incoming);
      return next === current ? prev : { roomId: forRoom, summary: next };
    });
  }, []);

  useEffect(() => {
    const onSummary = (s: MeetingSummaryDto) => apply(roomId, s);
    const onConnect = () => setStored((prev) => (prev ? { ...prev, stale: true } : prev));
    socket.on('transcript-summary', onSummary);
    socket.on('connect', onConnect);
    return () => {
      socket.off('transcript-summary', onSummary);
      socket.off('connect', onConnect);
    };
  }, [socket, roomId, apply]);

  const requestSummary = useCallback(() => {
    setSummarizing(true);
    setSummaryError('');
    const forRoom = roomId;
    // Model calls can take a while on long meetings.
    socket.timeout(90_000).emit('transcript-summarize', {}, (err, response) => {
      setSummarizing(false);
      if (err || !response) { setSummaryError("Couldn't reach the server — try again"); return; }
      if ('error' in response && response.error) { setSummaryError(response.error); return; }
      if ('summary' in response) apply(forRoom, response.summary);
    });
  }, [socket, roomId, apply]);

  const summary = stored?.roomId === roomId ? stored.summary : null;
  return { summary, summarizing, summaryError, requestSummary };
}

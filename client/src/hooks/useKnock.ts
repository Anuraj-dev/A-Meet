import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppSocket } from '../services/socket';

type KnockStatus = 'idle' | 'checking' | 'waiting' | 'denied';

interface Attempt { id: number; roomId: string; requestId?: string }

const CONNECTION_LOST = 'Connection lost. Ask to join again.';

/**
 * "Ask to join" for locked meetings. Open meetings admit immediately. If the
 * check itself fails we let the user through — join-room enforces the lock.
 *
 * Each request is an attempt. Cancelling, leaving the lobby, switching rooms
 * or losing the connection ends the attempt, so a late acknowledgement or
 * admission from it can never navigate the user.
 */
export function useKnock(socket: AppSocket, roomId: string, onAdmitted: () => void) {
  const [status, setStatus] = useState<KnockStatus>('idle');
  const [error, setError] = useState('');
  const admittedRef = useRef(onAdmitted);
  useEffect(() => { admittedRef.current = onAdmitted; });

  // The attempt in flight (checking or waiting), or null. `requestId` is set
  // once the server says the request is waiting for the host.
  const activeAttempt = useRef<Attempt | null>(null);
  const attemptCounter = useRef(0);

  /** Ends the current attempt; returns it if one was in flight. */
  const endAttempt = useCallback(() => {
    const ended = activeAttempt.current;
    activeAttempt.current = null;
    return ended;
  }, []);

  useEffect(() => {
    // Only the host's answer to this very request (room and request id) counts.
    const onResult = ({ admitted, roomId: forRoom, requestId }: { admitted: boolean; roomId: string; requestId: string }) => {
      const current = activeAttempt.current;
      if (!current?.requestId || current.requestId !== requestId || current.roomId !== forRoom) return;
      endAttempt();
      if (admitted) { setStatus('idle'); admittedRef.current(); return; }
      setStatus('denied');
      socket.disconnect();
    };
    // The server drops a knock when its socket disconnects, so a waiting
    // guest would otherwise be stranded. Return to a retryable state.
    const onDisconnect = () => {
      if (!endAttempt()) return;
      setStatus('idle');
      setError(CONNECTION_LOST);
    };
    socket.on('knock-result', onResult);
    socket.on('disconnect', onDisconnect);
    return () => {
      socket.off('knock-result', onResult);
      socket.off('disconnect', onDisconnect);
    };
  }, [socket, endAttempt]);

  /** Tell the server to drop the request, naming it once it has an id. */
  const sendCancel = useCallback((attempt: Attempt | null) => {
    if (attempt?.requestId) socket.emit('knock-cancel', { requestId: attempt.requestId });
    else socket.emit('knock-cancel');
  }, [socket]);

  /** Abandon any request in flight (leaving the lobby) without disconnecting. */
  const withdraw = useCallback(() => {
    const ended = endAttempt();
    if (ended) sendCancel(ended);
    setStatus('idle');
  }, [endAttempt, sendCancel]);

  // Leaving the lobby or switching rooms withdraws any request in flight.
  useEffect(() => withdraw, [withdraw, roomId]);

  const askToJoin = useCallback(() => new Promise<void>((resolve) => {
    attemptCounter.current += 1;
    const attempt: Attempt = { id: attemptCounter.current, roomId };
    activeAttempt.current = attempt;
    setError('');
    setStatus('checking');
    if (!socket.connected) socket.connect();
    socket.timeout(10_000).emit('knock', { roomId }, (err, response) => {
      if (activeAttempt.current !== attempt) return resolve();
      if (err || !response) { endAttempt(); setStatus('idle'); admittedRef.current(); return resolve(); }
      if ('error' in response && response.error) { endAttempt(); setStatus('idle'); setError(response.error); return resolve(); }
      if ('status' in response && response.status === 'waiting') {
        attempt.requestId = response.requestId;
        setStatus('waiting');
        return resolve();
      }
      endAttempt();
      setStatus('idle');
      admittedRef.current();
      return resolve();
    });
  }), [socket, roomId, endAttempt]);

  const cancel = useCallback(() => {
    sendCancel(endAttempt());
    socket.disconnect();
    setStatus('idle');
  }, [socket, endAttempt, sendCancel]);

  return { status, error, askToJoin, cancel, withdraw };
}

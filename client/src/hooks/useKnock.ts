import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppSocket } from '../services/socket';

type KnockStatus = 'idle' | 'checking' | 'waiting' | 'denied';

/**
 * "Ask to join" for locked meetings. Open meetings admit immediately. If the
 * check itself fails we let the user through — join-room enforces the lock.
 */
export function useKnock(socket: AppSocket, roomId: string, onAdmitted: () => void) {
  const [status, setStatus] = useState<KnockStatus>('idle');
  const [error, setError] = useState('');
  const admittedRef = useRef(onAdmitted);
  useEffect(() => { admittedRef.current = onAdmitted; });

  useEffect(() => {
    const onResult = ({ admitted }: { admitted: boolean }) => {
      if (admitted) { setStatus('idle'); admittedRef.current(); return; }
      setStatus('denied');
      socket.disconnect();
    };
    socket.on('knock-result', onResult);
    return () => { socket.off('knock-result', onResult); };
  }, [socket]);

  const askToJoin = useCallback(() => new Promise<void>((resolve) => {
    setError('');
    setStatus('checking');
    if (!socket.connected) socket.connect();
    socket.timeout(10_000).emit('knock', { roomId }, (err, response) => {
      if (err || !response) { setStatus('idle'); admittedRef.current(); return resolve(); }
      if ('error' in response && response.error) { setStatus('idle'); setError(response.error); return resolve(); }
      if ('status' in response && response.status === 'waiting') { setStatus('waiting'); return resolve(); }
      setStatus('idle');
      admittedRef.current();
      return resolve();
    });
  }), [socket, roomId]);

  const cancel = useCallback(() => {
    socket.emit('knock-cancel');
    socket.disconnect();
    setStatus('idle');
  }, [socket]);

  return { status, error, askToJoin, cancel };
}

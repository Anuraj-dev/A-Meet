import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { BreakoutStateDto } from '@a-meet/contracts';
import type { AppSocket } from '../services/socket';

const ACK_TIMEOUT_MS = 8000;
const NO_RESPONSE = "The server didn't respond. Please try again.";

interface MediaSnapshot { audioOn: boolean; videoOn: boolean; videoDeviceId?: string; audioDeviceId?: string }
interface Options {
  navigate: (to: string, opts: { state: Record<string, unknown> }) => void;
  onMessage: (text: string) => void;
  /** Current mic/camera choices, carried into the next room. */
  media: RefObject<MediaSnapshot>;
}

/** Breakout rooms: follow assignments/closures, host overview + actions. */
export function useBreakouts(socket: AppSocket, { navigate, onMessage, media }: Options) {
  const [state, setState] = useState<BreakoutStateDto | null>(null);
  const opts = useRef({ navigate, onMessage });
  useEffect(() => { opts.current = { navigate, onMessage }; });

  useEffect(() => {
    const go = (roomId: string) => {
      const m = media.current;
      opts.current.navigate(`/room/${roomId}`, {
        state: {
          fromLobby: true,
          startAudioOn: m?.audioOn ?? false,
          startVideoOn: m?.videoOn ?? false,
          videoDeviceId: m?.videoDeviceId,
          audioDeviceId: m?.audioDeviceId,
        },
      });
    };
    const onAssigned = ({ roomId, name }: { roomId: string; name: string }) => {
      opts.current.onMessage(`Moving you to breakout ${name}`);
      go(roomId);
    };
    const onClosed = ({ parentRoomId }: { parentRoomId: string }) => {
      opts.current.onMessage('Breakout rooms have ended — returning to the main room');
      go(parentRoomId);
    };
    const onBroadcast = ({ from, text }: { from: string; text: string }) => opts.current.onMessage(`${from}: ${text}`);
    socket.on('breakout-state', setState);
    socket.on('breakout-assigned', onAssigned);
    socket.on('breakout-closed', onClosed);
    socket.on('breakout-message', onBroadcast);
    return () => {
      socket.off('breakout-state', setState);
      socket.off('breakout-assigned', onAssigned);
      socket.off('breakout-closed', onClosed);
      socket.off('breakout-message', onBroadcast);
    };
  }, [socket, media]);

  // A lost acknowledgement (dropped connection, rate-limited event) resolves
  // to an error after a timeout, so callers never stay busy forever.
  const request = useCallback(<P,>(event: 'breakout-open' | 'breakout-broadcast' | 'breakout-close', payload: P) =>
    new Promise<string | null>((resolve) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (socket.timeout(ACK_TIMEOUT_MS).emit as any)(event, payload, (err: unknown, response: { error?: string } | undefined) =>
        resolve(err ? NO_RESPONSE : response?.error ?? null));
    }), [socket]);

  return {
    state,
    open: useCallback((count: number, assignments?: Record<string, number>) =>
      request('breakout-open', assignments ? { count, assignments } : { count }), [request]),
    broadcast: useCallback((text: string) => request('breakout-broadcast', { text }), [request]),
    close: useCallback(() => request('breakout-close', {}), [request]),
  };
}

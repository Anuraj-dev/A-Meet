import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

/** The installed app's "New meeting" shortcut opens /?new=1. */
export function useNewMeetingShortcut(signedIn: boolean, start: () => void) {
  const { search } = useLocation();
  const fired = useRef(false);
  const startRef = useRef(start);
  useEffect(() => { startRef.current = start; });
  useEffect(() => {
    if (fired.current || !signedIn || new URLSearchParams(search).get('new') !== '1') return;
    fired.current = true;
    startRef.current();
  }, [signedIn, search]);
}

import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';

/**
 * The installed app's "New meeting" shortcut opens /?new=1. The flag is
 * removed from the history entry before the meeting starts, so going Back
 * from the new room lands on a plain landing page instead of creating
 * another meeting.
 */
export function useNewMeetingShortcut(signedIn: boolean, start: () => void) {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const fired = useRef(false);
  const startRef = useRef(start);
  useEffect(() => { startRef.current = start; });
  useEffect(() => {
    const params = new URLSearchParams(search);
    if (fired.current || !signedIn || params.get('new') !== '1') return;
    fired.current = true;
    params.delete('new');
    const rest = params.toString();
    void navigate({ pathname, search: rest ? `?${rest}` : '', hash }, { replace: true });
    startRef.current();
  }, [signedIn, pathname, search, hash, navigate]);
}

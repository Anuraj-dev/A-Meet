import { useEffect, useRef } from 'react';

const KEY = 'ameet:first-run-tip';

/** One-time onboarding nudge on someone's first call in this browser. */
export function useFirstRunTip(ready: boolean, show: () => void) {
  const showRef = useRef(show);
  useEffect(() => { showRef.current = show; });
  useEffect(() => {
    if (!ready) return;
    try {
      if (localStorage.getItem(KEY)) return;
      localStorage.setItem(KEY, '1');
    } catch { return; }
    showRef.current();
  }, [ready]);
}

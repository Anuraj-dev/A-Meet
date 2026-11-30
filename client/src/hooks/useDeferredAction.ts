import { useCallback, useEffect, useMemo, useRef } from 'react';

/**
 * One pending delayed action owned by a component. Scheduling replaces any
 * earlier pending action, and unmounting cancels it, so a delayed redirect
 * can never fire after the user has already left the page.
 */
export function useDeferredAction() {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
  }, []);

  const schedule = useCallback((action: () => void, delayMs: number) => {
    cancel();
    timer.current = setTimeout(() => {
      timer.current = undefined;
      action();
    }, delayMs);
  }, [cancel]);

  useEffect(() => cancel, [cancel]);

  return useMemo(() => ({ schedule, cancel }), [schedule, cancel]);
}

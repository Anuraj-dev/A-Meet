import { useCallback, useEffect, useRef } from 'react';

export interface CallShortcutHandlers {
  /** Current mic state — push-to-talk only engages while muted. */
  audioOn: boolean;
  onToggleAudio: () => void;
  onToggleVideo: () => void;
  onToggleChat: () => void;
  onTogglePeople: () => void;
  onToggleHand: () => void;
  onShowHelp: () => void;
  onOpenPalette?: () => void;
  /** Hold Space to talk while muted. Defaults to on. */
  pushToTalk?: boolean;
}

/** Shortcut list rendered by the help dialog — single source of truth. */
export const CALL_SHORTCUTS: ReadonlyArray<{ keys: string; label: string }> = [
  { keys: 'Ctrl + D', label: 'Turn microphone on / off' },
  { keys: 'Ctrl + E', label: 'Turn camera on / off' },
  { keys: 'Hold Space', label: 'Push to talk while muted' },
  { keys: 'Ctrl + Alt + C', label: 'Show / hide chat' },
  { keys: 'Ctrl + Alt + P', label: 'Show / hide people' },
  { keys: 'Ctrl + Alt + H', label: 'Raise / lower hand' },
  { keys: 'Ctrl + K', label: 'Search all actions' },
  { keys: '?', label: 'Show keyboard shortcuts' },
];

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

// Space activates buttons, checkboxes, sliders... — never steal it from them.
function isInteractive(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (isEditable(target)) return true;
  if (target.closest('button, a[href], [role="button"], [role="menuitem"], [role="slider"], [role="checkbox"], [role="switch"], [role="tab"], [role="option"]')) return true;
  return false;
}

/**
 * Meet-compatible in-call keyboard shortcuts plus hold-Space push-to-talk.
 * Handlers are read through a ref, so callers may pass fresh closures each render.
 */
export function useCallShortcuts(handlers: CallShortcutHandlers) {
  const ref = useRef(handlers);
  useEffect(() => { ref.current = handlers; });
  const pttActive = useRef(false);

  useEffect(() => {
    const releasePtt = () => {
      if (!pttActive.current) return;
      pttActive.current = false;
      if (ref.current.audioOn) ref.current.onToggleAudio();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const h = ref.current;
      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.altKey) {
        const map: Record<string, () => void> = {
          KeyC: h.onToggleChat,
          KeyP: h.onTogglePeople,
          KeyH: h.onToggleHand,
        };
        const action = map[e.code] ?? map[`Key${e.key.toUpperCase()}`];
        if (action) { e.preventDefault(); action(); }
        return;
      }

      if (mod && !e.shiftKey && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'd') { e.preventDefault(); h.onToggleAudio(); return; }
        if (key === 'e') { e.preventDefault(); h.onToggleVideo(); return; }
        if (key === 'k' && h.onOpenPalette) { e.preventDefault(); h.onOpenPalette(); return; }
        return;
      }

      if (mod || e.altKey) return;

      if (e.key === '?' && !isEditable(e.target)) {
        e.preventDefault();
        h.onShowHelp();
        return;
      }

      if ((e.code === 'Space' || e.key === ' ') && (h.pushToTalk ?? true) && !isInteractive(e.target)) {
        e.preventDefault();
        if (e.repeat || pttActive.current) return;
        if (h.audioOn) return;
        pttActive.current = true;
        h.onToggleAudio();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === ' ') releasePtt();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releasePtt);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releasePtt);
    };
  }, []);

  // While Space is held the mic is live only transiently; anything that
  // persists the mic choice (room moves, Rejoin) must treat it as muted.
  const isPushToTalkHeld = useCallback(() => pttActive.current, []);
  return { isPushToTalkHeld };
}

import { renderHook } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useCallShortcuts, type CallShortcutHandlers } from './useCallShortcuts';

function handlers(overrides: Partial<CallShortcutHandlers> = {}): CallShortcutHandlers {
  return {
    audioOn: false,
    onToggleAudio: vi.fn(),
    onToggleVideo: vi.fn(),
    onToggleChat: vi.fn(),
    onTogglePeople: vi.fn(),
    onToggleHand: vi.fn(),
    onShowHelp: vi.fn(),
    ...overrides,
  };
}

afterEach(() => { document.body.innerHTML = ''; });

describe('useCallShortcuts', () => {
  it('Ctrl+D toggles the microphone and Ctrl+E toggles the camera', () => {
    const h = handlers();
    renderHook(() => useCallShortcuts(h));

    fireEvent.keyDown(window, { key: 'd', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'e', ctrlKey: true });

    expect(h.onToggleAudio).toHaveBeenCalledTimes(1);
    expect(h.onToggleVideo).toHaveBeenCalledTimes(1);
  });

  it('Cmd works in place of Ctrl (macOS)', () => {
    const h = handlers();
    renderHook(() => useCallShortcuts(h));

    fireEvent.keyDown(window, { key: 'd', metaKey: true });

    expect(h.onToggleAudio).toHaveBeenCalledTimes(1);
  });

  it('prevents the browser default (bookmark) for Ctrl+D', () => {
    renderHook(() => useCallShortcuts(handlers()));
    const event = new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, cancelable: true });

    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
  });

  it('Ctrl+Alt+C / P / H open chat, people and raise hand', () => {
    const h = handlers();
    renderHook(() => useCallShortcuts(h));

    fireEvent.keyDown(window, { key: 'c', code: 'KeyC', ctrlKey: true, altKey: true });
    fireEvent.keyDown(window, { key: 'p', code: 'KeyP', ctrlKey: true, altKey: true });
    fireEvent.keyDown(window, { key: 'h', code: 'KeyH', ctrlKey: true, altKey: true });

    expect(h.onToggleChat).toHaveBeenCalledTimes(1);
    expect(h.onTogglePeople).toHaveBeenCalledTimes(1);
    expect(h.onToggleHand).toHaveBeenCalledTimes(1);
  });

  it('matches Ctrl+Alt shortcuts by physical key so macOS Option characters still work', () => {
    const h = handlers();
    renderHook(() => useCallShortcuts(h));

    // Option+C on a Mac produces "ç" as the key value.
    fireEvent.keyDown(window, { key: 'ç', code: 'KeyC', ctrlKey: true, altKey: true });

    expect(h.onToggleChat).toHaveBeenCalledTimes(1);
  });

  it('Ctrl/Cmd+K opens the command palette, even while typing', () => {
    const onOpenPalette = vi.fn();
    renderHook(() => useCallShortcuts(handlers({ onOpenPalette })));
    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    fireEvent.keyDown(input, { key: 'k', metaKey: true });
    expect(onOpenPalette).toHaveBeenCalledTimes(2);
  });

  it('"?" opens the shortcut help', () => {
    const h = handlers();
    renderHook(() => useCallShortcuts(h));

    fireEvent.keyDown(window, { key: '?', shiftKey: true });

    expect(h.onShowHelp).toHaveBeenCalledTimes(1);
  });

  it('ignores single-key shortcuts while typing in a text field', () => {
    const h = handlers();
    renderHook(() => useCallShortcuts(h));
    const input = document.createElement('input');
    document.body.appendChild(input);

    fireEvent.keyDown(input, { key: '?', shiftKey: true });
    fireEvent.keyDown(input, { key: ' ', code: 'Space' });

    expect(h.onShowHelp).not.toHaveBeenCalled();
    expect(h.onToggleAudio).not.toHaveBeenCalled();
  });

  it('still honours Ctrl+D while typing (matches Meet)', () => {
    const h = handlers();
    renderHook(() => useCallShortcuts(h));
    const textarea = document.createElement('textarea');
    document.body.appendChild(textarea);

    fireEvent.keyDown(textarea, { key: 'd', ctrlKey: true });

    expect(h.onToggleAudio).toHaveBeenCalledTimes(1);
  });

  describe('push-to-talk', () => {
    it('holding Space while muted unmutes, releasing mutes again', () => {
      const h = handlers({ audioOn: false });
      const { rerender } = renderHook((props: CallShortcutHandlers) => useCallShortcuts(props), { initialProps: h });

      fireEvent.keyDown(window, { key: ' ', code: 'Space' });
      expect(h.onToggleAudio).toHaveBeenCalledTimes(1);

      // Parent re-renders with the mic now live.
      rerender({ ...h, audioOn: true });
      // Key auto-repeat must not toggle again.
      fireEvent.keyDown(window, { key: ' ', code: 'Space', repeat: true });
      expect(h.onToggleAudio).toHaveBeenCalledTimes(1);

      fireEvent.keyUp(window, { key: ' ', code: 'Space' });
      expect(h.onToggleAudio).toHaveBeenCalledTimes(2);
    });

    it('does nothing when the mic is already live', () => {
      const h = handlers({ audioOn: true });
      renderHook(() => useCallShortcuts(h));

      fireEvent.keyDown(window, { key: ' ', code: 'Space' });
      fireEvent.keyUp(window, { key: ' ', code: 'Space' });

      expect(h.onToggleAudio).not.toHaveBeenCalled();
    });

    it('does not hijack Space on a focused button (keyboard activation)', () => {
      const h = handlers({ audioOn: false });
      renderHook(() => useCallShortcuts(h));
      const button = document.createElement('button');
      document.body.appendChild(button);

      fireEvent.keyDown(button, { key: ' ', code: 'Space' });

      expect(h.onToggleAudio).not.toHaveBeenCalled();
    });

    it('re-mutes if the window loses focus mid-hold', () => {
      const h = handlers({ audioOn: false });
      const { rerender } = renderHook((props: CallShortcutHandlers) => useCallShortcuts(props), { initialProps: h });

      fireEvent.keyDown(window, { key: ' ', code: 'Space' });
      rerender({ ...h, audioOn: true });
      fireEvent.blur(window);

      expect(h.onToggleAudio).toHaveBeenCalledTimes(2);
    });

    it('reports the mic as held by push-to-talk only while Space is down', () => {
      const h = handlers({ audioOn: false });
      const { result, rerender } = renderHook((props: CallShortcutHandlers) => useCallShortcuts(props), { initialProps: h });
      expect(result.current.isPushToTalkHeld()).toBe(false);

      fireEvent.keyDown(window, { key: ' ', code: 'Space' });
      rerender({ ...h, audioOn: true });
      // The mic is live, but only transiently: the user's real choice is muted.
      expect(result.current.isPushToTalkHeld()).toBe(true);

      fireEvent.keyUp(window, { key: ' ', code: 'Space' });
      expect(result.current.isPushToTalkHeld()).toBe(false);
    });

    it('stops reporting a hold once focus is lost', () => {
      const h = handlers({ audioOn: false });
      const { result, rerender } = renderHook((props: CallShortcutHandlers) => useCallShortcuts(props), { initialProps: h });
      fireEvent.keyDown(window, { key: ' ', code: 'Space' });
      rerender({ ...h, audioOn: true });
      fireEvent.blur(window);
      expect(result.current.isPushToTalkHeld()).toBe(false);
    });

    it('is disabled when pushToTalk is false', () => {
      const h = handlers({ audioOn: false, pushToTalk: false });
      renderHook(() => useCallShortcuts(h));

      fireEvent.keyDown(window, { key: ' ', code: 'Space' });

      expect(h.onToggleAudio).not.toHaveBeenCalled();
    });
  });

  it('removes listeners on unmount', () => {
    const h = handlers();
    const { unmount } = renderHook(() => useCallShortcuts(h));
    unmount();

    fireEvent.keyDown(window, { key: 'd', ctrlKey: true });

    expect(h.onToggleAudio).not.toHaveBeenCalled();
  });
});

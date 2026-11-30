import { afterEach, describe, expect, it } from 'vitest';
import {
  CHAT_REACTIONS, clearChatExtras, getPinned, pinMessage, recordMessage, toggleReaction,
} from '../src/socket/chat-extras.js';

const ROOM = 'chat-x';
const ada = { id: 'u-ada', name: 'Ada' };
const bob = { id: 'u-bob', name: 'Bob' };
afterEach(() => clearChatExtras(ROOM));

const msg = (id, extra = {}) => ({ id, kind: 'text', sender: ada, text: `t-${id}`, sentAt: 1, ...extra });

describe('chat reactions', () => {
  it('toggles a person\'s reaction and reports who reacted with what', () => {
    recordMessage(ROOM, msg('m1'), null);
    expect(toggleReaction(ROOM, bob, 'm1', '👍')).toMatchObject({ reactions: { '👍': [{ id: 'u-bob', name: 'Bob' }] }, audience: null });
    toggleReaction(ROOM, ada, 'm1', '👍');
    expect(toggleReaction(ROOM, bob, 'm1', '👍').reactions).toEqual({ '👍': [{ id: 'u-ada', name: 'Ada' }] });
    expect(toggleReaction(ROOM, ada, 'm1', '👍').reactions).toEqual({});
  });

  it('rejects unknown messages and emoji outside the set', () => {
    recordMessage(ROOM, msg('m1'), null);
    expect(toggleReaction(ROOM, bob, 'nope', '👍').error).toMatch(/not found/i);
    expect(toggleReaction(ROOM, bob, 'm1', '💩').error).toMatch(/reaction/i);
    expect(CHAT_REACTIONS).toContain('👍');
  });

  it('keeps a private message\'s audience so reactions stay private', () => {
    recordMessage(ROOM, msg('p1', { to: { id: 'u-bob', name: 'Bob' } }), ['u-ada', 'u-bob']);
    expect(toggleReaction(ROOM, bob, 'p1', '❤️').audience).toEqual(['u-ada', 'u-bob']);
    expect(toggleReaction(ROOM, { id: 'u-eve', name: 'Eve' }, 'p1', '❤️').error).toMatch(/not found/i);
  });

  it('forgets old messages beyond the cap', () => {
    for (let i = 0; i < 520; i += 1) recordMessage(ROOM, msg(`m${i}`), null);
    expect(toggleReaction(ROOM, bob, 'm0', '👍').error).toMatch(/not found/i);
    expect(toggleReaction(ROOM, bob, 'm519', '👍').reactions).toBeTruthy();
  });
});

describe('pinned message', () => {
  it('pins a public message and unpins with null', () => {
    recordMessage(ROOM, msg('m1'), null);
    expect(pinMessage(ROOM, 'm1').pinned).toMatchObject({ id: 'm1', text: 't-m1' });
    expect(getPinned(ROOM)?.id).toBe('m1');
    expect(pinMessage(ROOM, null).pinned).toBeNull();
    expect(getPinned(ROOM)).toBeNull();
  });

  it('refuses to pin a private message', () => {
    recordMessage(ROOM, msg('p1', { to: { id: 'u-bob', name: 'Bob' } }), ['u-ada', 'u-bob']);
    expect(pinMessage(ROOM, 'p1').error).toMatch(/private/i);
  });
});

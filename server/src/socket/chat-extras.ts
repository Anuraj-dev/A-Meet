import type { ChatMessagePayload } from '@a-meet/contracts';

// Chat reactions + a pinned message. Messages themselves are never persisted;
// we remember the last N per room (with their audience) only so reactions can
// be validated and routed to the same people who could see the message.

export const CHAT_REACTIONS = ['👍', '❤️', '😂', '😮', '🎉', '🙏'] as const;
const MAX_TRACKED = 500;

interface Tracked { message: ChatMessagePayload; audience: string[] | null; reactions: Map<string, Map<string, string>> }
const rooms = new Map<string, Map<string, Tracked>>();
const pinned = new Map<string, ChatMessagePayload>();

export function recordMessage(roomId: string, message: ChatMessagePayload, audience: string[] | null) {
  const room = rooms.get(roomId) ?? new Map<string, Tracked>();
  room.set(message.id, { message, audience, reactions: new Map() });
  while (room.size > MAX_TRACKED) room.delete(room.keys().next().value as string);
  rooms.set(roomId, room);
}

type Reactions = Record<string, Array<{ id: string; name: string }>>;
function view(t: Tracked): Reactions {
  const out: Reactions = {};
  for (const [emoji, people] of t.reactions) {
    if (people.size) out[emoji] = [...people].map(([id, name]) => ({ id, name }));
  }
  return out;
}

export function toggleReaction(roomId: string, user: { id: string; name: string }, messageId: unknown, emoji: unknown):
  { reactions: Reactions; audience: string[] | null; error?: never } | { error: string } {
  const t = typeof messageId === 'string' ? rooms.get(roomId)?.get(messageId) : undefined;
  if (!t || (t.audience && !t.audience.includes(user.id))) return { error: 'Message not found' };
  if (typeof emoji !== 'string' || !(CHAT_REACTIONS as readonly string[]).includes(emoji)) return { error: 'Unsupported reaction' };
  const people = t.reactions.get(emoji) ?? new Map<string, string>();
  if (people.has(user.id)) people.delete(user.id); else people.set(user.id, user.name);
  t.reactions.set(emoji, people);
  return { reactions: view(t), audience: t.audience };
}

export function pinMessage(roomId: string, messageId: unknown): { pinned: ChatMessagePayload | null; error?: never } | { error: string } {
  if (messageId === null) { pinned.delete(roomId); return { pinned: null }; }
  const t = typeof messageId === 'string' ? rooms.get(roomId)?.get(messageId) : undefined;
  if (!t) return { error: 'Message not found' };
  if (t.audience) return { error: 'Private messages cannot be pinned' };
  pinned.set(roomId, t.message);
  return { pinned: t.message };
}

export function getPinned(roomId: string): ChatMessagePayload | null {
  return pinned.get(roomId) ?? null;
}

export function clearChatExtras(roomId: string) {
  rooms.delete(roomId);
  pinned.delete(roomId);
}

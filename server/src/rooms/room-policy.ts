import { DEFAULT_ROOM_POLICY, type RoomPolicyDto } from '@a-meet/contracts';

// Host controls: what non-admin participants may do in a room (in memory).
const policies = new Map<string, RoomPolicyDto>();

export function getPolicy(roomId: string): RoomPolicyDto {
  return policies.get(roomId) ?? { ...DEFAULT_ROOM_POLICY };
}

export function updatePolicy(roomId: string, patch: unknown): RoomPolicyDto {
  const next = getPolicy(roomId);
  if (patch && typeof patch === 'object') {
    for (const key of Object.keys(DEFAULT_ROOM_POLICY) as Array<keyof RoomPolicyDto>) {
      const v = (patch as Record<string, unknown>)[key];
      if (typeof v === 'boolean') next[key] = v;
    }
  }
  policies.set(roomId, next);
  return next;
}

export function clearPolicy(roomId: string) {
  policies.delete(roomId);
}

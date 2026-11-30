import { useCallback, useState } from 'react';

export interface ChatRecipient { id: string; name: string }

/**
 * Who the chat composer is currently addressed to.
 * - `everyone`: a public message.
 * - `private`: a DM to someone still in the room.
 * - `departed`: a DM whose recipient left. Sending is blocked until the user
 *   explicitly picks a new audience, so a private draft can never silently
 *   become a public message.
 */
export type ChatTarget =
  | { kind: 'everyone' }
  | { kind: 'private'; recipient: ChatRecipient }
  | { kind: 'departed'; recipient: ChatRecipient };

/**
 * Keeps the composer bound to the recipient the user chose, even after that
 * person leaves the room.
 */
export function useChatAudience(recipients: ChatRecipient[]) {
  const [chosen, setChosen] = useState<ChatRecipient | null>(null);

  const choose = useCallback((id: string | null) => {
    if (id === null) {
      setChosen(null);
      return;
    }
    const match = recipients.find((r) => r.id === id);
    if (match) setChosen(match);
  }, [recipients]);

  let target: ChatTarget;
  if (!chosen) {
    target = { kind: 'everyone' };
  } else {
    const present = recipients.find((r) => r.id === chosen.id);
    target = present
      ? { kind: 'private', recipient: present }
      : { kind: 'departed', recipient: chosen };
  }

  return { target, choose };
}

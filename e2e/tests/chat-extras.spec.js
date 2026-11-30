import { test, expect } from '@playwright/test';
import { createPeers } from '../helpers/peers.js';

const AVATAR =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const host = { id: '565656565656565656565656', name: 'Hal Pinner', email: 'hp@example.com', avatar: AVATAR };
const guest = { id: '787878787878787878787878', name: 'Gwen Reactor', email: 'gr@example.com', avatar: AVATAR };

test('reactions on chat messages and a pinned message that late joiners see', async ({ browser }) => {
  const { pageA, pageB, close } = await createPeers(browser, { users: [host, guest] });
  await pageA.goto('/');
  await pageA.getByRole('button', { name: 'New meeting' }).click();
  await pageA.waitForURL(/\/room\/[a-z]{3}-[a-z]{4}-[a-z]{3}/);
  const roomId = new URL(pageA.url()).pathname.replace('/room/', '');
  await pageB.goto(`/lobby/${roomId}`);
  await pageB.getByRole('button', { name: 'Join now' }).click();
  await expect(pageA.getByTestId('participant-roster').getByRole('img', { name: guest.name })).toBeVisible({ timeout: 15_000 });

  for (const p of [pageA, pageB]) await p.getByRole('button', { name: /chat/i }).click();
  await pageA.getByPlaceholder('Send a message to everyone').fill('Agenda: ship Friday');
  await pageA.getByRole('button', { name: 'Send message' }).click();

  const chatB = pageB.getByTestId('chat-panel');
  await expect(chatB.getByText('Agenda: ship Friday')).toBeVisible({ timeout: 15_000 });
  await chatB.getByText('Agenda: ship Friday').hover();
  await chatB.getByRole('button', { name: `Add reaction to message from ${host.name}` }).click();
  await pageB.getByRole('button', { name: 'React 🎉' }).click();

  const chatA = pageA.getByTestId('chat-panel');
  await expect(chatA.getByRole('button', { name: '🎉 1' })).toBeVisible({ timeout: 15_000 });

  // The host pins it; the guest sees it, and so does anyone who joins later.
  await chatA.getByText('Agenda: ship Friday').hover();
  await chatA.getByRole('button', { name: /^Pin message from/ }).click();
  await expect(chatB.getByRole('region', { name: 'Pinned message' })).toContainText('Agenda: ship Friday', { timeout: 15_000 });

  await pageB.goto('/');
  await pageB.goto(`/lobby/${roomId}`);
  await pageB.getByRole('button', { name: 'Join now' }).click();
  await pageB.waitForURL(new RegExp(`/room/${roomId}$`));
  await pageB.getByRole('button', { name: /chat/i }).click();
  await expect(pageB.getByTestId('chat-panel').getByRole('region', { name: 'Pinned message' })).toContainText('Agenda: ship Friday', { timeout: 15_000 });
  await close();
});

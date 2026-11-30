import { test, expect } from '@playwright/test';
import { createPeers } from '../helpers/peers.js';

const AVATAR =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const host = { id: 'b1b1b1b1b1b1b1b1b1b1b1b1', name: 'Hugo Host', email: 'hugo@example.com', avatar: AVATAR };
const guest = { id: 'c2c2c2c2c2c2c2c2c2c2c2c2', name: 'Ivy Guest', email: 'ivy@example.com', avatar: AVATAR };

test('the host turns chat and reactions off for everyone else, then back on', async ({ browser }) => {
  const { pageA, pageB, close } = await createPeers(browser, { users: [host, guest] });
  await pageA.goto('/');
  await pageA.getByRole('button', { name: 'New meeting' }).click();
  await pageA.waitForURL(/\/room\/[a-z]{3}-[a-z]{4}-[a-z]{3}/);
  const roomId = new URL(pageA.url()).pathname.replace('/room/', '');
  await pageB.goto(`/lobby/${roomId}`);
  await pageB.getByRole('button', { name: 'Join now' }).click();
  await expect(pageA.getByTestId('participant-roster').getByRole('img', { name: guest.name })).toBeVisible({ timeout: 15_000 });

  await pageA.getByRole('button', { name: 'More options' }).click();
  await pageA.getByRole('menuitem', { name: /Host controls/ }).click();
  const dialog = pageA.getByRole('dialog', { name: 'Host controls' });
  await dialog.getByRole('switch', { name: 'Send chat messages' }).click();
  await dialog.getByRole('switch', { name: 'Send reactions' }).click();

  await expect(pageB.getByText('The host turned chat off, reactions off').or(pageB.getByText(/The host turned (chat|reactions) off/)).first()).toBeVisible({ timeout: 15_000 });
  await expect(pageB.getByLabel('Reactions are turned off by the host')).toBeVisible();
  await pageB.getByRole('button', { name: /chat/i }).click();
  await expect(pageB.getByTestId('chat-panel').getByText('The host has turned off chat')).toBeVisible();

  // The host can still chat.
  await dialog.getByRole('button', { name: 'Done' }).click();
  await pageA.getByRole('button', { name: /chat/i }).click();
  await pageA.getByPlaceholder('Send a message to everyone').fill('Only I can talk now');
  await pageA.getByRole('button', { name: 'Send message' }).click();
  await expect(pageB.getByTestId('chat-panel').getByText('Only I can talk now')).toBeVisible({ timeout: 15_000 });

  await pageA.getByRole('button', { name: 'More options' }).click();
  await pageA.getByRole('menuitem', { name: /Host controls/ }).click();
  await dialog.getByRole('switch', { name: 'Send chat messages' }).click();
  await expect(pageB.getByPlaceholder('Send a message to everyone')).toBeVisible({ timeout: 15_000 });
  await close();
});

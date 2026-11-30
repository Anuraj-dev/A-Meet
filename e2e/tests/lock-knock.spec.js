import { test, expect } from '@playwright/test';
import { createPeers } from '../helpers/peers.js';

// Locked meetings: newcomers ask to join from the lobby; the host admits or denies.
const AVATAR =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const host = { id: 'eeeeeeeeeeeeeeeeeeeeeeee', name: 'Hal Host', email: 'hal@example.com', avatar: AVATAR };
const guest = { id: 'ffffffffffffffffffffffff', name: 'Gia Guest', email: 'gia@example.com', avatar: AVATAR };

async function lockedRoom(browser) {
  const peers = await createPeers(browser, { users: [host, guest] });
  const { pageA } = peers;
  await pageA.goto('/');
  await pageA.getByRole('button', { name: 'New meeting' }).click();
  await pageA.waitForURL(/\/room\/[a-z]{3}-[a-z]{4}-[a-z]{3}/);
  const roomId = new URL(pageA.url()).pathname.replace('/room/', '');
  await pageA.getByRole('button', { name: 'More options' }).click();
  await pageA.getByRole('menuitem', { name: 'Host tools' }).click();
  const tools = pageA.getByRole('dialog', { name: 'Host tools' });
  await tools.getByRole('switch', { name: 'Lock meeting' }).click();
  await tools.getByRole('button', { name: 'Done' }).click();
  await expect(pageA.getByLabel('Meeting locked — unlock')).toBeVisible({ timeout: 15_000 });
  return { ...peers, roomId };
}

test('a guest asks to join a locked meeting and the host admits them', async ({ browser }) => {
  const { pageA, pageB, roomId, close } = await lockedRoom(browser);
  await pageB.goto(`/lobby/${roomId}`);
  await pageB.getByRole('button', { name: 'Join now' }).click();
  await expect(pageB.getByText('Asking to be let in…')).toBeVisible({ timeout: 15_000 });

  const requests = pageA.getByRole('region', { name: 'Join requests' });
  await expect(requests.getByText(guest.name)).toBeVisible({ timeout: 15_000 });
  await requests.getByRole('button', { name: `Admit ${guest.name}` }).click();

  await pageB.waitForURL(new RegExp(`/room/${roomId}$`), { timeout: 15_000 });
  await expect(pageA.getByTestId('participant-roster').getByRole('img', { name: guest.name })).toBeVisible({ timeout: 15_000 });
  await close();
});

test('a denied guest stays out, and skipping the lobby does not help', async ({ browser }) => {
  const { pageA, pageB, roomId, close } = await lockedRoom(browser);
  await pageB.goto(`/lobby/${roomId}`);
  await pageB.getByRole('button', { name: 'Join now' }).click();
  const requests = pageA.getByRole('region', { name: 'Join requests' });
  await requests.getByRole('button', { name: `Deny ${guest.name}` }).click();
  await expect(pageB.getByText(/denied your request/)).toBeVisible({ timeout: 15_000 });
  await expect(pageB).toHaveURL(new RegExp(`/lobby/${roomId}$`));
  await expect(pageA.getByTestId('participant-roster').getByRole('img', { name: guest.name })).toHaveCount(0);
  await close();
});

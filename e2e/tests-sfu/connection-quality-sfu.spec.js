import { test, expect } from '@playwright/test';
import { createPeers } from '../helpers/peers.js';

// With real media flowing over loopback, both peers measure their transports
// and the header shows healthy signal bars.
const host = { id: 'cccccccccccccccccccccccc', name: 'Quinn Host', email: 'quinn@example.com', avatar: '' };
const guest = { id: 'dddddddddddddddddddddddd', name: 'Rae Guest', email: 'rae@example.com', avatar: '' };

test('connection quality reads good over a healthy SFU connection', async ({ browser }) => {
  const { pageA, pageB, close } = await createPeers(browser, { users: [host, guest] });
  await pageA.goto('/');
  await pageA.getByRole('button', { name: 'New meeting' }).click();
  await pageA.waitForURL(/\/room\/[a-z]{3}-[a-z]{4}-[a-z]{3}/);
  const roomId = new URL(pageA.url()).pathname.replace('/room/', '');
  await pageB.goto(`/lobby/${roomId}`);
  await pageB.getByRole('button', { name: 'Join now' }).click();
  await pageB.waitForURL(new RegExp(`/room/${roomId}$`));

  await expect(pageA.getByRole('img', { name: 'Connection: good' })).toBeVisible({ timeout: 30_000 });
  await expect(pageB.getByRole('img', { name: 'Connection: good' })).toBeVisible({ timeout: 30_000 });
  await close();
});

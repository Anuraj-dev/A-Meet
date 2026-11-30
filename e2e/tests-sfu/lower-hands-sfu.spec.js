import { test, expect } from '@playwright/test';
import { createPeers } from '../helpers/peers.js';

// Raised hands live on the SFU peer, so this needs mediasoup on.
const host = { id: 'eeeeeeeeeeeeeeeeeeeeeeee', name: 'Lena Host', email: 'lena@example.com', avatar: '' };
const guest = { id: 'ffffffffffffffffffffffff', name: 'Omar Guest', email: 'omar@example.com', avatar: '' };

test('the host lowers a raised hand and the guest\'s button resets', async ({ browser }) => {
  const { pageA, pageB, close } = await createPeers(browser, { users: [host, guest] });
  await pageA.goto('/');
  await pageA.getByRole('button', { name: 'New meeting' }).click();
  await pageA.waitForURL(/\/room\/[a-z]{3}-[a-z]{4}-[a-z]{3}/);
  const roomId = new URL(pageA.url()).pathname.replace('/room/', '');
  await pageB.goto(`/lobby/${roomId}`);
  await pageB.getByRole('button', { name: 'Join now' }).click();
  await expect(pageA.getByText(guest.name, { exact: true })).toBeVisible({ timeout: 60_000 });

  await pageB.getByRole('button', { name: 'Raise hand' }).click();
  await pageA.getByRole('button', { name: /show people/i }).click();
  await expect(pageA.getByRole('img', { name: 'Hand raised, number 1 in queue' })).toBeVisible({ timeout: 15_000 });

  await pageA.getByRole('button', { name: 'Lower all hands' }).click();
  await expect(pageB.getByRole('button', { name: 'Raise hand' })).toBeVisible({ timeout: 15_000 });
  await expect(pageB.getByText(`${host.name} lowered your hand`)).toBeVisible();
  await expect(pageA.getByRole('img', { name: /Hand raised/ })).toHaveCount(0);
  await close();
});

import { test, expect } from '@playwright/test';
import { createPeers } from '../helpers/peers.js';

// Breakout rooms: the host splits the meeting, messages every room, and
// closes them, bringing everyone back.
const AVATAR =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const host = { id: '666666666666666666666666', name: 'Hope Host', email: 'hope@example.com', avatar: AVATAR };
const guest = { id: '777777777777777777777777', name: 'Gil Guest', email: 'gil@example.com', avatar: AVATAR };

test('host opens breakout rooms, messages them, then brings everyone back', async ({ browser }) => {
  const { pageA, pageB, close } = await createPeers(browser, { users: [host, guest] });
  await pageA.goto('/');
  await pageA.getByRole('button', { name: 'New meeting' }).click();
  await pageA.waitForURL(/\/room\/[a-z]{3}-[a-z]{4}-[a-z]{3}/);
  const mainRoom = new URL(pageA.url()).pathname.replace('/room/', '');
  await pageB.goto(`/lobby/${mainRoom}`);
  await pageB.getByRole('button', { name: 'Join now' }).click();
  await pageB.waitForURL(new RegExp(`/room/${mainRoom}$`));
  await expect(pageA.getByTestId('participant-roster').getByRole('img', { name: guest.name })).toBeVisible({ timeout: 15_000 });

  await pageA.getByRole('button', { name: 'More options' }).click();
  await pageA.getByRole('menuitem', { name: 'Host tools' }).click();
  await pageA.getByRole('dialog', { name: 'Host tools' }).getByRole('button', { name: /Breakout rooms/ }).click();
  const dialog = pageA.getByRole('dialog', { name: 'Breakout rooms' });
  await dialog.getByLabel('Number of rooms').fill('1');
  await dialog.getByRole('button', { name: 'Open rooms' }).click();

  // The guest is moved into the breakout room.
  await expect(pageB).not.toHaveURL(new RegExp(`/room/${mainRoom}$`), { timeout: 15_000 });
  await pageB.waitForURL(/\/room\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/);
  await expect(pageB.getByLabel('Return to main room')).toBeVisible({ timeout: 15_000 });

  // The host's overview shows who is where.
  await expect(dialog.getByRole('listitem', { name: 'Room 1' }).getByText(guest.name)).toBeVisible({ timeout: 15_000 });

  await dialog.getByLabel(/Message every room/).fill('Two minutes left');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(pageB.getByText(`${host.name}: Two minutes left`)).toBeVisible({ timeout: 15_000 });

  await dialog.getByRole('button', { name: 'Close all rooms' }).click();
  await pageB.waitForURL(new RegExp(`/room/${mainRoom}$`), { timeout: 15_000 });
  await expect(pageA.getByTestId('participant-roster').getByRole('img', { name: guest.name })).toBeVisible({ timeout: 15_000 });
  await close();
});

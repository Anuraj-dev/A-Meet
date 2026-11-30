import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { createPeers } from '../helpers/peers.js';

const AVATAR =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const host = { id: '888888888888888888888888', name: 'Ava Admin', email: 'ava@example.com', avatar: AVATAR };
const guest = { id: '999999999999999999999999', name: 'Max Member', email: 'max@example.com', avatar: AVATAR };

test('the admin downloads an attendance CSV listing everyone who joined', async ({ browser }) => {
  const { pageA, pageB, close } = await createPeers(browser, { users: [host, guest] });
  await pageA.goto('/');
  await pageA.getByRole('button', { name: 'New meeting' }).click();
  await pageA.waitForURL(/\/room\/[a-z]{3}-[a-z]{4}-[a-z]{3}/);
  const roomId = new URL(pageA.url()).pathname.replace('/room/', '');
  await pageB.goto(`/lobby/${roomId}`);
  await pageB.getByRole('button', { name: 'Join now' }).click();
  await expect(pageA.getByTestId('participant-roster').getByRole('img', { name: guest.name })).toBeVisible({ timeout: 15_000 });

  await pageA.getByRole('button', { name: 'More options' }).click();
  const download = pageA.waitForEvent('download');
  await pageA.getByRole('menuitem', { name: 'Host tools' }).click();
  await pageA.getByRole('dialog', { name: 'Host tools' }).getByRole('button', { name: 'Download attendance' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`a-meet-${roomId}-attendance.csv`);
  const csv = await readFile(await file.path(), 'utf8');
  expect(csv).toContain('Name,Email,First joined');
  expect(csv).toContain(`${host.name},${host.email}`);
  expect(csv).toContain(`${guest.name},${guest.email}`);
  await close();
});

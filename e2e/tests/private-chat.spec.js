import { test, expect } from '@playwright/test';
import { createPeers } from '../helpers/peers.js';
import { stubAuth } from '../helpers/auth.js';

// Private chat: only the sender and the chosen recipient see the message.
const AVATAR =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const ann = { id: '333333333333333333333333', name: 'Ann Sender', email: 'ann@example.com', avatar: AVATAR };
const ben = { id: '444444444444444444444444', name: 'Ben Recipient', email: 'ben@example.com', avatar: AVATAR };
const cal = { id: '555555555555555555555555', name: 'Cal Bystander', email: 'cal@example.com', avatar: AVATAR };

async function join(page, roomId) {
  await page.goto(`/lobby/${roomId}`);
  await page.getByRole('button', { name: 'Join now' }).click();
  await page.waitForURL(new RegExp(`/room/${roomId}$`));
}

test('a private message reaches only its recipient', async ({ browser }) => {
  const { pageA, pageB, close } = await createPeers(browser, { users: [ann, ben] });
  const contextC = await browser.newContext();
  await stubAuth(contextC, cal);
  const pageC = await contextC.newPage();

  await pageA.goto('/');
  await pageA.getByRole('button', { name: 'New meeting' }).click();
  await pageA.waitForURL(/\/room\/[a-z]{3}-[a-z]{4}-[a-z]{3}/);
  const roomId = new URL(pageA.url()).pathname.replace('/room/', '');
  await join(pageB, roomId);
  await join(pageC, roomId);
  const roster = pageA.getByTestId('participant-roster');
  await expect(roster.getByRole('img', { name: ben.name })).toBeVisible({ timeout: 15_000 });
  await expect(roster.getByRole('img', { name: cal.name })).toBeVisible({ timeout: 15_000 });

  for (const p of [pageA, pageB, pageC]) {
    await p.getByRole('button', { name: /chat/i }).click();
    await expect(p.getByTestId('chat-panel')).toBeVisible();
  }

  await pageA.getByRole('combobox', { name: 'Send to' }).click();
  await pageA.getByRole('option', { name: ben.name }).click();
  await pageA.getByPlaceholder(`Send a private message to ${ben.name}`).fill('just for you, Ben');
  await pageA.getByRole('button', { name: 'Send message' }).click();

  await expect(pageA.getByTestId('chat-panel').getByText(`Privately to ${ben.name}`)).toBeVisible({ timeout: 15_000 });
  await expect(pageB.getByTestId('chat-panel').getByText('just for you, Ben')).toBeVisible({ timeout: 15_000 });
  await expect(pageB.getByTestId('chat-panel').getByText(`Privately from ${ann.name}`)).toBeVisible();

  // A public message proves Cal's chat is live, then that the private one never arrived.
  await pageA.getByRole('combobox', { name: 'Send to' }).click();
  await pageA.getByRole('option', { name: 'Everyone' }).click();
  await pageA.getByPlaceholder('Send a message to everyone').fill('hello everyone');
  await pageA.getByRole('button', { name: 'Send message' }).click();
  await expect(pageC.getByTestId('chat-panel').getByText('hello everyone')).toBeVisible({ timeout: 15_000 });
  await expect(pageC.getByTestId('chat-panel').getByText('just for you, Ben')).toHaveCount(0);

  await contextC.close();
  await close();
});

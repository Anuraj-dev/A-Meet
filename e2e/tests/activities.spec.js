import { test, expect } from '@playwright/test';
import { createPeers } from '../helpers/peers.js';

// Polls, Q&A, the shared whiteboard and keyboard shortcuts across two peers.
// All of these are Socket.io features, so they run on the SFU-off harness.

const AVATAR =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const userA = { id: 'cccccccccccccccccccccccc', name: 'Cara Host', email: 'cara@example.com', avatar: AVATAR };
const userB = { id: 'dddddddddddddddddddddddd', name: 'Dev Guest', email: 'dev@example.com', avatar: AVATAR };

async function joinedPair(browser) {
  const peers = await createPeers(browser, { users: [userA, userB] });
  const { pageA, pageB } = peers;
  await pageA.goto('/');
  await pageA.getByRole('button', { name: 'New meeting' }).click();
  await pageA.waitForURL(/\/room\/[a-z]{3}-[a-z]{4}-[a-z]{3}/);
  const roomId = new URL(pageA.url()).pathname.replace('/room/', '');
  await pageB.goto(`/lobby/${roomId}`);
  await pageB.getByRole('button', { name: 'Join now' }).click();
  await pageB.waitForURL(new RegExp(`/room/${roomId}$`));
  await expect(pageA.getByTestId('participant-roster').getByRole('img', { name: userB.name })).toBeVisible({ timeout: 15_000 });
  await expect(pageB.getByTestId('participant-roster').getByRole('img', { name: userA.name })).toBeVisible({ timeout: 15_000 });
  return { ...peers, roomId };
}

const activities = (page) => page.getByRole('complementary', { name: 'Activities' });

test('a poll created by one peer is voted on by the other, results update live', async ({ browser }) => {
  const { pageA, pageB, close } = await joinedPair(browser);

  // B sees the unseen badge before opening.
  await pageA.getByRole('button', { name: 'Show activities' }).click();
  await activities(pageA).getByRole('button', { name: 'Start a poll' }).click();
  await pageA.getByLabel('Question').fill('Ship on Friday?');
  await pageA.getByLabel('Option 1').fill('Yes');
  await pageA.getByLabel('Option 2').fill('No');
  await pageA.getByRole('button', { name: 'Launch' }).click();

  await expect(pageB.getByRole('button', { name: 'Show activities' })).toContainText('1', { timeout: 15_000 });
  await pageB.getByRole('button', { name: 'Show activities' }).click();
  await expect(activities(pageB).getByText('Ship on Friday?')).toBeVisible();
  await activities(pageB).getByRole('button', { name: 'Vote for Yes' }).click();

  await expect(activities(pageA).getByText('1 vote')).toBeVisible({ timeout: 15_000 });
  await expect(activities(pageB).getByText('100%')).toBeVisible();

  await activities(pageA).getByRole('button', { name: 'End poll' }).click();
  await expect(activities(pageB).getByText('Ended')).toBeVisible({ timeout: 15_000 });
  await close();
});

test('Q&A: anonymous question, upvote, host marks answered', async ({ browser }) => {
  const { pageA, pageB, close } = await joinedPair(browser);
  await pageA.getByRole('button', { name: 'Show activities' }).click();
  await activities(pageA).getByRole('tab', { name: /Q&A/ }).click();
  await pageB.getByRole('button', { name: 'Show activities' }).click();
  await activities(pageB).getByRole('tab', { name: /Q&A/ }).click();

  await pageB.getByLabel('Ask a question').fill('Will slides be shared?');
  await pageB.getByLabel('Ask anonymously').check();
  await pageB.getByRole('button', { name: 'Post' }).click();

  const qA = activities(pageA).getByRole('listitem').filter({ hasText: 'Will slides be shared?' });
  await expect(qA).toBeVisible({ timeout: 15_000 });
  await expect(qA.getByText('Anonymous')).toBeVisible();
  await qA.getByRole('button', { name: 'Upvote' }).click();
  await qA.getByRole('button', { name: 'Mark answered' }).click();

  const qB = activities(pageB).getByRole('listitem').filter({ hasText: 'Will slides be shared?' });
  await expect(qB.getByText('Answered')).toBeVisible({ timeout: 15_000 });
  await expect(qB.getByRole('button', { name: 'Upvote' })).toContainText('1');
  await close();
});

test('whiteboard: started by one peer, strokes appear for the other', async ({ browser }) => {
  const { pageA, pageB, close } = await joinedPair(browser);
  await pageA.getByRole('button', { name: 'More options' }).click();
  await pageA.getByRole('menuitem', { name: 'Start a whiteboard' }).click();

  const canvasA = pageA.getByLabel('Whiteboard canvas');
  const canvasB = pageB.getByLabel('Whiteboard canvas');
  await expect(canvasA).toBeVisible({ timeout: 15_000 });
  await expect(canvasB).toBeVisible({ timeout: 15_000 });
  await expect(pageB.getByText(`started by ${userA.name}`)).toBeVisible();

  const blankB = await canvasB.screenshot();
  const box = await canvasA.boundingBox();
  await pageA.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
  await pageA.mouse.down();
  for (let i = 1; i <= 10; i += 1) {
    await pageA.mouse.move(box.x + box.width * (0.2 + i * 0.05), box.y + box.height * (0.3 + i * 0.03));
  }
  await pageA.mouse.up();

  await expect.poll(async () => Buffer.compare(blankB, await canvasB.screenshot()) !== 0, { timeout: 15_000 }).toBe(true);

  // B hides it locally; A still sees it.
  await pageB.getByRole('button', { name: 'Hide whiteboard' }).click();
  await expect(canvasB).toBeHidden();
  await expect(canvasA).toBeVisible();
  // A stops it for everyone.
  await pageA.getByRole('button', { name: 'Stop whiteboard for everyone' }).click();
  await expect(canvasA).toBeHidden({ timeout: 15_000 });
  await close();
});

test('keyboard shortcuts: ? opens help, Ctrl+Alt+C toggles chat', async ({ browser }) => {
  const { pageA, close } = await joinedPair(browser);
  await pageA.locator('body').click({ position: { x: 5, y: 300 } });
  await pageA.keyboard.press('Shift+?');
  await expect(pageA.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await pageA.getByRole('button', { name: 'Done' }).click();
  await pageA.keyboard.press('Control+Alt+c');
  await expect(pageA.getByTestId('chat-panel')).toBeVisible();
  await close();
});

test('the header shows a ticking meeting duration', async ({ browser }) => {
  const { pageA, pageB, close } = await joinedPair(browser);
  const timerA = pageA.getByLabel('Meeting duration');
  await expect(timerA).toHaveText(/^\d+:\d{2}$/);
  const first = await timerA.textContent();
  await expect.poll(() => timerA.textContent(), { timeout: 5_000 }).not.toBe(first);
  // Both peers share the server's clock origin.
  await expect(pageB.getByLabel('Meeting duration')).toHaveText(/^\d+:\d{2}$/);
  await close();
});

test('recording: the other peer is told, and stopping saves a video file', async ({ browser }) => {
  const { pageA, pageB, close } = await joinedPair(browser);
  await pageA.getByRole('button', { name: 'More options' }).click();
  await pageA.getByRole('menuitem', { name: /Record meeting/ }).click();

  await expect(pageB.getByLabel('This meeting is being recorded')).toBeVisible({ timeout: 15_000 });
  await expect(pageB.getByText(`${userA.name} started recording this meeting`)).toBeVisible();
  const own = pageA.getByLabel('You are recording — stop recording');
  await expect(own).toBeVisible();
  await pageA.waitForTimeout(1500);

  const download = pageA.waitForEvent('download');
  await own.click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^a-meet-.*\.(webm|mp4)$/);
  await expect(pageB.getByLabel('This meeting is being recorded')).toBeHidden({ timeout: 15_000 });
  await close();
});

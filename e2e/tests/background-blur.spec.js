import { test, expect } from '@playwright/test';
import { createPeers } from '../helpers/peers.js';

// Background blur runs MediaPipe segmentation on the real camera track. With
// Chrome's fake camera (a sharp test pattern, no person) the whole frame is
// background, so turning blur on must sharply reduce local-preview edge detail.

const AVATAR =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const user = { id: '111111111111111111111111', name: 'Bea Blur', email: 'bea@example.com', avatar: AVATAR };
const other = { id: '222222222222222222222222', name: 'Oli Other', email: 'oli@example.com', avatar: AVATAR };

// Number of hard edges (large jumps between horizontally adjacent pixels) in
// the currently displayed local video frame. Blurring removes hard edges.
async function edgeEnergy(page) {
  return page.evaluate(() => {
    // The largest on-screen video (skips the hidden Picture-in-Picture composite).
    const video = [...document.querySelectorAll('video')]
      .sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
    if (!video || !video.videoWidth) return -1; // not playing yet — callers keep polling
    const c = document.createElement('canvas');
    c.width = 320; c.height = 180;
    const ctx = c.getContext('2d');
    ctx.drawImage(video, 0, 0, c.width, c.height);
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    let hard = 0;
    for (let y = 0; y < c.height; y += 1) {
      for (let x = 1; x < c.width; x += 1) {
        const i = (y * c.width + x) * 4;
        const d = Math.abs(data[i] - data[i - 4]) + Math.abs(data[i + 1] - data[i - 3]) + Math.abs(data[i + 2] - data[i - 2]);
        if (d > 90) hard += 1;
      }
    }
    return hard;
  });
}

async function chooseBackground(page, label) {
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: /Backgrounds and effects/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Backgrounds and effects' });
  await dialog.getByRole('button', { name: label, exact: true }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
}

// Mean colour of the displayed local frame.
async function meanColour(page) {
  return page.evaluate(() => {
    // The largest on-screen video (skips the hidden Picture-in-Picture composite).
    const video = [...document.querySelectorAll('video')]
      .sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
    if (!video || !video.videoWidth) return { r: 0, g: 0, b: 0 }; // not playing yet — keep polling
    const c = document.createElement('canvas');
    c.width = 64; c.height = 36;
    const ctx = c.getContext('2d');
    ctx.drawImage(video, 0, 0, 64, 36);
    const { data } = ctx.getImageData(0, 0, 64, 36);
    const sum = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) { sum[0] += data[i]; sum[1] += data[i + 1]; sum[2] += data[i + 2]; }
    const n = data.length / 4;
    return { r: sum[0] / n, g: sum[1] / n, b: sum[2] / n };
  });
}

test('a preset background replaces the camera background', async ({ browser }) => {
  const { pageA, close } = await createPeers(browser, { users: [user, other] });
  await pageA.goto('/');
  await pageA.getByRole('button', { name: 'New meeting' }).click();
  await pageA.waitForURL(/\/room\//);
  await pageA.getByRole('button', { name: 'Turn on camera' }).click();
  await expect.poll(async () => (await meanColour(pageA)).g, { timeout: 15_000 }).toBeGreaterThan(80);
  const before = await meanColour(pageA);
  expect(before.g).toBeGreaterThan(before.b); // fake camera is green

  await chooseBackground(pageA, 'Ocean');
  await expect.poll(async () => { const c = await meanColour(pageA); return c.b - c.g; }, { timeout: 30_000 }).toBeGreaterThan(10);

  // The choice survives a reload.
  await pageA.reload();
  await pageA.getByRole('button', { name: 'Turn on camera' }).click();
  await expect.poll(async () => { const c = await meanColour(pageA); return c.b - c.g; }, { timeout: 30_000 }).toBeGreaterThan(10);
  await close();
});

test('turning on background blur blurs the outgoing camera', async ({ browser }) => {
  const { pageA, close } = await createPeers(browser, { users: [user, other] });
  await pageA.goto('/');
  await pageA.getByRole('button', { name: 'New meeting' }).click();
  await pageA.waitForURL(/\/room\//);
  await pageA.getByRole('button', { name: 'Turn on camera' }).click();
  await expect.poll(() => edgeEnergy(pageA), { timeout: 15_000 }).toBeGreaterThan(100);

  await chooseBackground(pageA, 'Blur');

  await expect.poll(() => edgeEnergy(pageA), { timeout: 30_000 }).toBeLessThan(10);

  // Turning it off restores the sharp camera.
  await chooseBackground(pageA, 'No effect');
  await expect.poll(() => edgeEnergy(pageA), { timeout: 15_000 }).toBeGreaterThan(100);
  await close();
});

test('turning the camera on after joining camera-off shows your video on the big tile', async ({ browser }) => {
  const { pageA, close } = await createPeers(browser, { users: [user, other] });
  await pageA.goto('/');
  await pageA.getByRole('button', { name: 'New meeting' }).click();
  await pageA.waitForURL(/\/room\//);
  await pageA.getByRole('button', { name: 'Turn on camera' }).click();
  await expect.poll(() => pageA.evaluate(() => {
    const big = [...document.querySelectorAll('video')]
      .sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
    return big ? big.videoWidth : 0;
  }), { timeout: 15_000 }).toBeGreaterThan(0);
  await close();
});

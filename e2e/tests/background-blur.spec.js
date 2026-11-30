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
    const video = [...document.querySelectorAll('video')].find((v) => v.videoWidth > 0);
    if (!video) return -1;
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

test('turning on background blur blurs the outgoing camera', async ({ browser }) => {
  const { pageA, close } = await createPeers(browser, { users: [user, other] });
  await pageA.goto('/');
  await pageA.getByRole('button', { name: 'New meeting' }).click();
  await pageA.waitForURL(/\/room\//);
  await pageA.getByRole('button', { name: 'Turn on camera' }).click();
  await expect.poll(() => edgeEnergy(pageA), { timeout: 15_000 }).toBeGreaterThan(100);

  await pageA.getByRole('button', { name: 'More options' }).click();
  await pageA.getByRole('menuitem', { name: /Blur my background/ }).click();

  await expect.poll(() => edgeEnergy(pageA), { timeout: 30_000 }).toBeLessThan(10);

  // Turning it off restores the sharp camera.
  await pageA.getByRole('button', { name: 'More options' }).click();
  await pageA.getByRole('menuitem', { name: /Turn off background blur/ }).click();
  await expect.poll(() => edgeEnergy(pageA), { timeout: 15_000 }).toBeGreaterThan(100);
  await close();
});

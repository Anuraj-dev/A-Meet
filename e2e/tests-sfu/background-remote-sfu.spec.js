import { test, expect } from '@playwright/test';
import { createPeers } from '../helpers/peers.js';

// The effect must change what other people receive, not just the local preview.
const host = { id: '121212121212121212121212', name: 'Vic Viewer', email: 'vic@example.com', avatar: '' };
const guest = { id: '343434343434343434343434', name: 'Bo Background', email: 'bo@example.com', avatar: '' };

// (blue - green) mean of the biggest on-screen video — the guest's stage tile.
// (Skips the hidden Picture-in-Picture composite, which draws every tile.)
async function bluestTile(page) {
  return page.evaluate(() => {
    let best = -Infinity;
    const videos = [...document.querySelectorAll('video')]
      .filter((v) => v.videoWidth && v.getBoundingClientRect().width > 50)
      .sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)
      .slice(0, 1);
    for (const video of videos) {
      const c = document.createElement('canvas');
      c.width = 32; c.height = 18;
      const ctx = c.getContext('2d');
      ctx.drawImage(video, 0, 0, 32, 18);
      const { data } = ctx.getImageData(0, 0, 32, 18);
      let g = 0; let b = 0;
      for (let i = 0; i < data.length; i += 4) { g += data[i + 1]; b += data[i + 2]; }
      best = Math.max(best, (b - g) / (data.length / 4));
    }
    return best;
  });
}

test('a guest\'s virtual background is what the host receives', async ({ browser }) => {
  const { pageA, pageB, close } = await createPeers(browser, { users: [host, guest] });
  await pageA.goto('/');
  await pageA.getByRole('button', { name: 'New meeting' }).click();
  await pageA.waitForURL(/\/room\/[a-z]{3}-[a-z]{4}-[a-z]{3}/);
  const roomId = new URL(pageA.url()).pathname.replace('/room/', '');
  await pageB.goto(`/lobby/${roomId}`);
  await pageB.getByRole('button', { name: 'Turn on camera' }).click();
  await pageB.getByRole('button', { name: 'Join now' }).click();
  await expect(pageA.getByText(guest.name, { exact: true })).toBeVisible({ timeout: 60_000 });
  // Fake camera is green: nothing on the host's screen is blue yet.
  await expect.poll(() => bluestTile(pageA), { timeout: 20_000 }).toBeLessThan(0);

  await pageB.getByRole('button', { name: 'More options' }).click();
  await pageB.getByRole('menuitem', { name: /Backgrounds and effects/ }).click();
  const dialog = pageB.getByRole('dialog', { name: 'Backgrounds and effects' });
  await dialog.getByRole('button', { name: 'Ocean', exact: true }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();

  await expect.poll(() => bluestTile(pageA), { timeout: 30_000 }).toBeGreaterThan(10);
  await close();
});

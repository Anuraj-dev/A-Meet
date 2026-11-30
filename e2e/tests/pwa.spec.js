import { test, expect } from '@playwright/test';
import { createPeers } from '../helpers/peers.js';

const AVATAR =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const user = { id: 'abababababababababababab', name: 'Pia PWA', email: 'pia@example.com', avatar: AVATAR };
const other = { id: 'cdcdcdcdcdcdcdcdcdcdcdcd', name: 'Other', email: 'o@example.com', avatar: AVATAR };

test('the app is installable: manifest, icons and an active service worker', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await request.get(href)).json();
  expect(manifest).toMatchObject({ name: 'A-Meet', display: 'standalone', start_url: '/' });
  for (const icon of manifest.icons) {
    const res = await request.get(icon.src);
    expect(res.ok()).toBe(true);
    expect(res.headers()['content-type']).toContain('image/png');
  }
  const active = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return Boolean(reg.active);
  });
  expect(active).toBe(true);
});

test('the "New meeting" app shortcut starts a meeting', async ({ browser }) => {
  const { pageA, close } = await createPeers(browser, { users: [user, other] });
  await pageA.goto('/?new=1');
  await pageA.waitForURL(/\/room\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/, { timeout: 15_000 });
  await close();
});

import { test, expect } from '@playwright/test';
import { createPeers } from '../helpers/peers.js';

const host = { id: '909090909090909090909090', name: 'Dana Host', email: 'dana@example.com', avatar: '' };
const guest = { id: 'a0a0a0a0a0a0a0a0a0a0a0a0', name: 'Eli Guest', email: 'eli@example.com', avatar: '' };

async function pair(browser, { guestCamera = true } = {}) {
  const peers = await createPeers(browser, { users: [host, guest] });
  const { pageA, pageB } = peers;
  await pageA.goto('/');
  await pageA.getByRole('button', { name: 'New meeting' }).click();
  await pageA.waitForURL(/\/room\/[a-z]{3}-[a-z]{4}-[a-z]{3}/);
  const roomId = new URL(pageA.url()).pathname.replace('/room/', '');
  await pageB.goto(`/lobby/${roomId}`);
  if (guestCamera) await pageB.getByRole('button', { name: 'Turn on camera' }).click();
  await pageB.getByRole('button', { name: 'Join now' }).click();
  await expect(pageA.getByText(guest.name, { exact: true })).toBeVisible({ timeout: 60_000 });
  return peers;
}

// Bytes of inbound camera video received so far by this page's recv transport.
async function inboundVideoBytes(page) {
  return page.evaluate(async () => {
    const pcs = window.__ameetPeerConnections ?? [];
    let total = 0;
    for (const pc of pcs) {
      const report = await pc.getStats();
      report.forEach((s) => { if (s.type === 'inbound-rtp' && s.kind === 'video') total += s.bytesReceived; });
    }
    return total;
  });
}

test('data saver stops incoming camera video and shows avatars instead', async ({ browser }) => {
  // Record every RTCPeerConnection so the test can read real inbound stats.
  const { pageA, pageB, close } = await (async () => {
    const peers = await createPeers(browser, { users: [host, guest] });
    await peers.contextA.addInitScript(() => {
      const Orig = window.RTCPeerConnection;
      window.__ameetPeerConnections = [];
      window.RTCPeerConnection = function patched(...args) { const pc = new Orig(...args); window.__ameetPeerConnections.push(pc); return pc; };
      window.RTCPeerConnection.prototype = Orig.prototype;
    });
    const { pageA: a, pageB: b } = peers;
    await a.goto('/');
    await a.getByRole('button', { name: 'New meeting' }).click();
    await a.waitForURL(/\/room\/[a-z]{3}-[a-z]{4}-[a-z]{3}/);
    const roomId = new URL(a.url()).pathname.replace('/room/', '');
    await b.goto(`/lobby/${roomId}`);
    await b.getByRole('button', { name: 'Turn on camera' }).click();
    await b.getByRole('button', { name: 'Join now' }).click();
    await expect(a.getByText(guest.name, { exact: true })).toBeVisible({ timeout: 60_000 });
    return peers;
  })();

  await expect.poll(() => inboundVideoBytes(pageA), { timeout: 20_000 }).toBeGreaterThan(10_000);

  await pageA.getByRole('button', { name: 'More options' }).click();
  await pageA.getByRole('menuitem', { name: 'Settings' }).click();
  await pageA.getByRole('switch', { name: 'Show incoming video' }).click();
  await pageA.getByRole('button', { name: 'Done' }).click();

  // The guest's tile falls back to their avatar initial, and bytes stop growing.
  await pageA.waitForTimeout(1500);
  const before = await inboundVideoBytes(pageA);
  await pageA.waitForTimeout(3000);
  const after = await inboundVideoBytes(pageA);
  expect(after - before).toBeLessThan(20_000);

  await pageA.getByRole('button', { name: 'More options' }).click();
  await pageA.getByRole('menuitem', { name: 'Settings' }).click();
  await pageA.getByRole('switch', { name: 'Show incoming video' }).click();
  await pageA.getByRole('button', { name: 'Done' }).click();
  const resumed = await inboundVideoBytes(pageA);
  await expect.poll(async () => (await inboundVideoBytes(pageA)) - resumed, { timeout: 15_000 }).toBeGreaterThan(50_000);
  void pageB;
  await close();
});

test('a raised hand goes down once you start talking', async ({ browser }) => {
  const { pageB, close } = await pair(browser, { guestCamera: false });
  await pageB.getByRole('button', { name: 'Raise hand' }).click();
  await expect(pageB.getByRole('button', { name: 'Lower hand' })).toBeVisible();
  await pageB.getByRole('button', { name: 'Turn on microphone' }).click();
  // Chrome's fake microphone beeps continuously enough to be the active speaker.
  await expect(pageB.getByText('Your hand was lowered because you started speaking')).toBeVisible({ timeout: 30_000 });
  await expect(pageB.getByRole('button', { name: 'Raise hand' })).toBeVisible();
  await close();
});

test('hide self view removes only your own tile from your screen', async ({ browser }) => {
  const { pageA, pageB, close } = await pair(browser);
  await expect(pageA.getByText(`${host.name} (You)`)).toBeVisible();
  await pageA.getByRole('button', { name: 'More options' }).click();
  await pageA.getByRole('menuitem', { name: 'Settings' }).click();
  await pageA.getByRole('switch', { name: 'Show my own tile' }).click();
  await pageA.getByRole('button', { name: 'Done' }).click();
  await expect(pageA.getByText(`${host.name} (You)`)).toBeHidden();
  await expect(pageA.getByText(guest.name, { exact: true })).toBeVisible();
  // The other person still sees you.
  await expect(pageB.getByText(host.name, { exact: true })).toBeVisible();
  await close();
});

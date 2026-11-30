import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, chromium } from '@playwright/test';
import { stubAuth } from '../helpers/auth.js';

const user = { id: 'f3f3f3f3f3f3f3f3f3f3f3f3', name: 'Mia Muted', email: 'mia@example.com', avatar: '' };

// A continuous, syllable-modulated tone: dense like speech (Chrome's default
// fake mic is a sparse beep, which the detector rightly ignores).
function speechLikeWav() {
  const rate = 16000; const secs = 4; const n = rate * secs;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) {
    const t = i / rate;
    const envelope = 0.55 + 0.45 * Math.sin(2 * Math.PI * 4 * t); // ~4 syllables/s
    buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 180 * t) * envelope * 0.35 * 32767), 44 + i * 2);
  }
  const file = join(tmpdir(), 'ameet-speech-like.wav');
  writeFileSync(file, buf);
  return file;
}

test('talking while muted shows a one-tap unmute hint', async () => {
  const base = test.info().project.use.launchOptions ?? {};
  const browser = await chromium.launch({
    ...base,
    args: [...(base.args ?? []), `--use-file-for-fake-audio-capture=${speechLikeWav()}`],
  });
  try {
    const context = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    await stubAuth(context, user);
    const page = await context.newPage();
    await page.goto('/');
    await page.getByRole('button', { name: 'New meeting' }).click();
    await page.waitForURL(/\/room\//);
    await expect(page.getByRole('button', { name: 'Turn on microphone' })).toBeVisible({ timeout: 15_000 });

    await expect(page.getByText("You're muted.")).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Unmute' }).click();
    await expect(page.getByRole('button', { name: 'Turn off microphone' })).toBeVisible();
    await expect(page.getByText("You're muted.")).toBeHidden();
  } finally {
    await browser.close();
  }
});

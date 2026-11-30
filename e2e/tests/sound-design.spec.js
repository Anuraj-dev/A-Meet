import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { test, expect } from '@playwright/test';

// Plays real UI sounds through Chromium's audio engine and listens to what
// actually reaches the speakers (an analyser spliced in front of the
// destination): every cue is audible, never clips, uses the 48 kHz context, and
// the context is closed again once the set has finished ringing.

const soundsEntry = fileURLToPath(new URL('../../client/src/services/sounds.ts', import.meta.url));

function bundle() {
  const out = buildSync({
    entryPoints: [soundsEntry], bundle: true, write: false, format: 'iife', globalName: 'AMeetSounds', platform: 'browser',
  });
  return out.outputFiles[0].text;
}

test('every cue plays audibly through a real AudioContext, then the context closes', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('about:blank');
  // Splice a listener in front of every context's speakers.
  await page.addScriptTag({
    content: `
      window.__ctxs = [];
      const Real = window.AudioContext;
      window.AudioContext = class extends Real {
        constructor(opts) {
          super(opts);
          window.__ctxs.push(this);
          this.__tap = super.createGain();
          this.__an = super.createAnalyser();
          this.__an.fftSize = 2048;
          this.__tap.connect(this.__an);
          this.__tap.connect(super.destination);
        }
        get destination() { return this.__tap; }
      };`,
  });
  await page.addScriptTag({ content: bundle() });
  await page.setContent('<button id="go">go</button>');

  const names = await page.evaluate(() => window.AMeetSounds.SOUND_NAMES);
  const results = {};
  for (const name of names) {
    await page.evaluate((n) => {
      document.getElementById('go').onclick = () => window.AMeetSounds.playSound(n);
    }, name);
    await page.click('#go');
    results[name] = await page.evaluate(async () => {
      const c = window.__ctxs[window.__ctxs.length - 1];
      const buf = new Float32Array(c.__an.fftSize);
      let peak = 0;
      const until = performance.now() + 700;
      while (performance.now() < until) {
        c.__an.getFloatTimeDomainData(buf);
        for (const v of buf) peak = Math.max(peak, Math.abs(v));
        await new Promise((r) => setTimeout(r, 15));
      }
      return { peak, rate: c.sampleRate, state: c.state };
    });
    await page.waitForTimeout(150);
  }

  for (const [name, r] of Object.entries(results)) {
    expect(r.rate, name).toBe(48000);
    expect(r.state, name).toBe('running');
    expect(r.peak, `${name} audible`).toBeGreaterThan(0.02);
    expect(r.peak, `${name} no clipping`).toBeLessThan(0.9);
  }

  // Idle: every context gets closed so the call audio has the device to itself.
  await expect.poll(() => page.evaluate(() => window.__ctxs.every((c) => c.state === 'closed')), { timeout: 6000 }).toBe(true);
});

const { test, expect } = require('@playwright/test');
const { waitForHooks, TOLERANCE_MS } = require('../lib/harness');
const instrument = require('../lib/instrument');

test('unwritable MP3 hook fails setup immediately instead of observing no plays', async ({ page }) => {
  await page.addInitScript(instrument, { toleranceMs: TOLERANCE_MS });
  // A synthetic page only: expose the expected game interface but prevent replacing
  // a method. The harness must reject before making any assertions about playback.
  await page.route('http://fixture.test/game', (route) => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><body><script>
      const state = { wave: 1, maxWaves: 6, act: 1 };
      const audio = {
        playInstantCard() {},
        playCardHit() {}
      };
      Object.defineProperty(audio, 'playRelic', { value() {}, writable: false });
      const audioAssets = { entries: new Map(), play() {}, summary() {}, has() {} };
      function initiateCardCast() {}
      function releaseActiveCast() {}
      function commitOverloadMisfire() {}
    </script></body>`,
  }));
  await page.goto('http://fixture.test/game');
  await expect(waitForHooks(page)).rejects.toThrow('QA instrumentation setup failed: audio.playRelic is not writable');
  expect(await page.evaluate(() => ({
    hooked: window.__qa.hooked,
    operations: window.__qa.ops.length,
  }))).toEqual({ hooked: false, operations: 0 });
});

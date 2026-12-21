import assert from 'node:assert/strict';

export async function verifyLoading(browser, base) {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, locale: 'ko-KR', reducedMotion: 'reduce' });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    // Record even a single inserted frame. A final DOM snapshot would miss a flash.
    await page.addInitScript(() => {
      window.__CW_WEB_MOCK__ = { settingsDelayMs: 0, systemDelayMs: 0, logsDelayMs: 2500 };
      window.seenLoading = false;
      new MutationObserver(records => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node.nodeType === Node.ELEMENT_NODE &&
              (node.matches('.page-loading') || node.querySelector('.page-loading'))) window.seenLoading = true;
          }
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto(new URL('#/settings', base).href);
    await page.locator('.settings-drill-index').waitFor();
    assert.equal(await page.evaluate(() => window.seenLoading), false);
    await page.goto(new URL('#/logs?filter=screen', base).href);
    const loading = page.locator('.page-loading');
    await loading.getByRole('status').waitFor();
    assert.equal(await loading.locator('[aria-busy="true"] [role="status"], .cw-spinner').count(), 0);
    const thumb = loading.locator('[aria-busy="true"] .logs-screen-card__thumb .cw-skeleton__fill').first();
    assert(await thumb.evaluate(node => node.offsetWidth > 0 && node.offsetHeight > 0 &&
      getComputedStyle(node, '::after').animationName === 'none'));
    await page.goto(new URL('#/logs', base).href);
    await loading.locator('.logs-preview-wrap.cw-skeleton').first().waitFor();
    assert.equal(await loading.locator('.logs-screen-card__thumb').count(), 0);
    await page.goto(new URL('#/system', base).href);
    await page.locator('.system-grid a.system-row').first().waitFor();
    assert.equal(await loading.count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

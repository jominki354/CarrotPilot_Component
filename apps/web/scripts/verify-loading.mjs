import assert from 'node:assert/strict';

export async function verifyLoading(browser, base) {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, locale: 'ko-KR', reducedMotion: 'reduce' });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    // Record even a single inserted frame. A final DOM snapshot would miss a flash.
    await page.addInitScript(() => {
      window.__CW_WEB_MOCK__ = { settingsDelayMs: 0, systemDelayMs: location.hash === '#/system/models' ? 1200 : 0, logsDelayMs: 2500 };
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
    // Cold deep links should have a useful title before the catalog resolves.
    await page.goto('about:blank');
    await page.setViewportSize({ width: 1338, height: 540 });
    await page.goto(new URL('#/system/models', base).href);
    await loading.getByRole('status').waitFor();
    const header = page.locator('.system-task-head');
    const title = await header.locator('h1').innerText();
    assert.equal(title, '모델·eGPU');
    assert.ok((await page.title()).startsWith(title));
    assert.equal(await page.locator('#root > [role="status"]').innerText(), title);
    await page.locator('.models-tabs').waitFor();
    assert.equal(await header.locator('h1').innerText(), title);

    const divider = () => header.evaluate(el => {
      const box = el.getBoundingClientRect();
      const tabs = document.querySelector('.models-tabs').getBoundingClientRect();
      const line = getComputedStyle(el, '::after');
      return {
        height: box.height, top: box.top, tabsTop: tabs.top + window.scrollY,
        visible: line.opacity === '1' && parseFloat(line.borderBottomWidth) > 0,
        aligned: Math.abs(box.left + parseFloat(line.left) - tabs.left) < 1 &&
          Math.abs(box.right - parseFloat(line.right) - tabs.right) < 1,
      };
    });
    const initial = await divider();
    assert.ok(!initial.visible && initial.aligned);
    await page.evaluate(() => window.scrollTo(0, 24));
    await page.waitForSelector('.detail-header[data-scrolled]');
    assert.deepEqual(await divider(), { ...initial, visible: true }, 'divider must not move the header or tabs');
    await page.setViewportSize({ width: 819, height: 540 });
    assert.equal(await header.evaluate(el => getComputedStyle(el).borderBottomWidth), '1px');
    await page.setViewportSize({ width: 820, height: 540 });
    assert.ok((await divider()).visible);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForSelector('.detail-header:not([data-scrolled])');
    assert.equal((await divider()).visible, false);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

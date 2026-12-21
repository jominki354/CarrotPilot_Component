import assert from 'node:assert/strict';

export async function verifyReplayDepth(browser, base) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, locale: 'en-US' });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.addInitScript(() => { window.__CW_WEB_MOCK__ = { failReplay: true }; });
    await page.goto(new URL('#/logs', base).href);
    const card = page.locator('.logs-card--dashcam').first();
    await card.locator('.logs-preview__menu button').first().click();
    await card.getByText('Drive summary', { exact: true }).click();
    const report = page.locator('.log-trip[open]');
    await report.locator('[role="alert"]').waitFor();
    await page.evaluate(() => { window.__CW_WEB_MOCK__ = { skipReplayIds: ['seg-1'] }; });
    await report.locator('.cw-dialog__body button').first().click();
    await report.locator('.log-trip__metrics').waitFor();
    assert.equal(await report.locator('dd').first().innerText(), '11:00');
    await report.locator('details summary').first().click();
    assert.match(await report.locator('details').first().innerText(), /Steering overrides/);
    assert.match(await report.innerText(), /Hard acceleration/);
    const events = report.locator('.log-trip__breakdown > details').last();
    const counts = await events.locator('.disclosure-row__count').allTextContents();
    assert.equal(Number(counts[0]), counts.slice(1).reduce((sum, count) => sum + Number(count), 0));
    await events.locator('> summary').press('Enter');
    assert.equal(await report.locator('.log-trip__events summary').first().isVisible(), false);
    await events.locator('> summary').press('Space');
    await report.locator('.log-trip__events summary').first().click();
    await page.setViewportSize({ width: 274, height: 550 });
    await report.locator('.log-trip__events').evaluateAll((groups) => {
      for (const group of groups) group.open = true;
    });
    assert.ok(await report.locator('.cw-dialog__body').evaluate((body) =>
      body.scrollWidth <= body.clientWidth + 1 &&
      [...body.querySelectorAll('.log-trip__events button')].every((button) =>
        button.offsetHeight >= 44 && button.scrollWidth <= button.clientWidth + 1)));
    await page.setViewportSize({ width: 1280, height: 840 });
    await report.locator('.log-trip__events button').first().click();
    await page.waitForURL('**/#/logs?video=seg-2&analysis=1&at=18');
    const popup = page.locator('.log-player[open]');
    const video = popup.locator('video');
    await page.waitForFunction(() => document.querySelector('.log-player video')?.currentTime >= 18);
    await video.evaluate((el) => el.pause());
    const tabs = popup.locator('.replay-side__tabs button');
    await tabs.nth(1).click();
    assert.equal(await popup.locator('.replay-side > header').count(), 0);
    const chart = popup.locator('.replay-graph--speed input');
    await chart.evaluate((el) => {
      const seek = el.closest('.log-player').querySelector('.cw-media-controls__progress');
      const original = seek.scrollIntoView;
      seek.scrollIntoView = () => { throw new Error('Graph scrub moved the playback viewport'); };
      el.addEventListener('blur', () => { seek.scrollIntoView = original; }, { once: true });
    });
    await chart.press('Home');
    await chart.press('ArrowRight');
    assert.equal(await video.evaluate((el) => el.currentTime), 1);
    await tabs.nth(2).click();
    await popup.locator('.replay-forward__nearest').click();
    assert.ok(await video.evaluate((el) => el.currentTime) > 1);
    await tabs.nth(3).click();
    await popup.locator('.replay-analysis [role=combobox]').click();
    await popup.locator('.replay-analysis [role=option]').last().click();
    await popup.locator('.replay-extrema button').last().click();
    assert.match(await popup.locator('.replay-extrema').innerText(), / m/);
    await page.setViewportSize({ width: 320, height: 680 });
    await popup.locator('.replay-extrema').scrollIntoViewIfNeeded();
    assert.ok(await popup.locator('.replay-side__body').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await popup.locator('.log-player__menu .cw-action-menu__trigger').click();
    await popup.getByText('Autoplay next segment', { exact: true }).click();
    await video.evaluate((el) => { el.currentTime = el.duration - 0.2; return el.play(); });
    await page.waitForURL('**/#/logs?video=seg-3&analysis=1');
    await page.waitForFunction(() => {
      const movie = document.querySelector('.log-player video');
      return movie && !movie.paused && movie.currentTime < 5;
    });
    // Simulate a late decode failure without making any network requests.
    await video.evaluate((el) => {
      el.pause();
      el.currentTime = 17;
      return new Promise((resolve) => el.addEventListener('seeked', () => resolve(), { once: true }));
    });
    await page.waitForFunction(() => document.querySelector('.log-player .cw-media-controls__progress')?.valueAsNumber === 17);
    await video.dispatchEvent('error');
    await popup.locator('.log-player__failure button').first().click();
    await page.waitForFunction(() => {
      const movie = document.querySelector('.log-player video');
      return movie && !movie.paused && movie.currentTime >= 17;
    });
    await video.evaluate((el) => el.pause());
    await video.dispatchEvent('error');
    await popup.getByText('Skip to next', { exact: true }).click();
    await page.waitForURL('**/#/logs?video=seg-6&analysis=1');
    await popup.locator('.replay-analysis [role=combobox]').waitFor();
    await tabs.first().click();
    await popup.locator('.replay-side__body [role=combobox]').click();
    await popup.locator('.replay-side__body [role=option]').last().click();
    assert.equal(await popup.locator('.replay-event__jump').count(), 1);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

import assert from 'node:assert/strict';

export async function verifyLiveDrive(browser, base) {
  const context = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1180, height: 740 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('cw-locale', 'ko');
      window.__CW_WEB_MOCK__ = { driveDelayMs: 0, visionDelayMs: 60, mapboxConfigured: !sessionStorage.getItem('test-no-key') };
    });
    const select = async (selector, label) => {
      const trigger = page.locator(selector + ' .cw-select');
      await trigger.click();
      const menu = await trigger.getAttribute('aria-controls');
      await page.locator('#' + menu + ' .cw-select__option').filter({ hasText: label }).first().click();
    };
    const view = (label) => select('.live-drive-view', label);
    const video = page.locator('.live-drive-video');
    const lobby = page.locator('.drive-workspace > .drive-ambient');
    const checkWaiting = async (selector) => {
      await page.locator(selector).waitFor();
      assert.equal(await lobby.getAttribute('data-active'), 'true');
      assert.ok(await page.locator(selector).evaluate((pane) => {
        const style = getComputedStyle(pane);
        return style.backgroundImage === 'none' && style.backgroundColor === 'rgba(0, 0, 0, 0)';
      }), selector + ' exposes the shared lobby canvas');
    };
    const playing = () => page.waitForFunction(() => {
      const video = document.querySelector('.live-drive-video');
      return video && !video.paused && video.currentTime > 0 && video.videoWidth > 0;
    });
    const hud = page.locator('.drive-stage[data-hud-active="true"] .chud:not([hidden]) .chud-t-speed');
    await page.goto(base + '#/drive');
    await page.locator('.drive-stage[data-phase="idle"]').waitFor();
    assert.equal(await video.count(), 0);
    await page.locator('.live-drive-start').click();
    await playing();
    await hud.waitFor();
    assert.equal(await lobby.getAttribute('data-active'), 'false');
    assert.ok(Number(await hud.textContent()) > 0);
    await page.locator('.live-drive-pause').click();
    await page.waitForFunction(() => document.querySelector('.live-drive-video')?.paused);
    const modes = new Set();
    for (let i = 0; i < 3; i++) {
      await page.locator('.live-drive-display').click();
      modes.add(await page.locator('.drive-stage').getAttribute('data-display-mode'));
    }
    assert.deepEqual(modes, new Set(['normal', 'crop', 'fit']));
    await page.locator('.live-drive-pause').click();
    await playing();
    await page.locator('.live-drive-diagnostics').click();
    await page.locator('dialog[open] .live-drive-readings').waitFor();
    const switches = page.locator('dialog[open] .cw-switch');
    await switches.nth(0).click();
    await hud.waitFor({ state: 'hidden' });
    await switches.nth(0).click();
    await hud.waitFor();
    await page.locator('.live-drive-fault').click();
    await page.locator('.drive-workspace[data-demo="unavailable"]').waitFor();
    assert.equal(await video.count(), 0);
    await page.locator('.live-drive-reconnect').click();
    await playing();

    await view('Drive Insights');
    const graph = page.locator('.drive-insights__chart polyline');
    const initial = await graph.getAttribute('points');
    await page.waitForFunction((points) => document.querySelector('.drive-insights__chart polyline')?.getAttribute('points') !== points, initial);
    await select('.live-chart-signal', '조향각');
    await select('.live-chart-window', '60초');
    const slider = page.locator('.live-chart-scrub');
    await slider.press('Home');
    assert.match(await slider.getAttribute('aria-valuetext'), /60초 전.*°/);
    await view('Mapbox');
    await checkWaiting('.drive-mapbox[data-map-status="route"]');
    await page.locator('.drive-mapbox[data-map-status="route"] .live-route-start').click();
    await page.locator('.drive-mapbox[data-map-status="ready"] .destination-map__route').waitFor();
    assert.equal(await lobby.getAttribute('data-active'), 'false');
    await page.locator('.live-drive-diagnostics').click();
    await select('.live-map-condition', '경로 재계산');
    await page.locator('dialog[open] .cw-dialog__foot .cw-btn--primary').click();
    await page.locator('.drive-mapbox[data-map-status="route_recalculating"] .live-map-retry').click();
    await view('Carrot Navi');
    await page.locator('.drive-navi[data-destination="local"] .drive-navi__instruction').waitFor();
    await page.locator('.live-drive-diagnostics').click();
    await switches.nth(1).click();
    await page.locator('.drive-navi[data-destination="external"]').waitFor();
    await switches.nth(1).click();
    await page.locator('dialog[open] .cw-dialog__foot .cw-btn--primary').click();
    await page.locator('.drive-navi__search').click();
    await page.locator('.destination-selection button').click();
    await page.keyboard.press('Escape');
    await checkWaiting('.drive-navi[data-map-status="route"]');
    await page.locator('.live-drive-stop').click();
    await page.locator('.drive-stage[data-phase="idle"]').waitFor();
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(base + '#/drive?demo=1');
    await playing();
    for (const width of [274, 320, 390]) {
      await page.setViewportSize({ width, height: 700 });
      assert.ok(await page.locator('.live-drive-bar').evaluate((bar) => {
        const controls = [...bar.querySelectorAll('button')].filter((button) => button.offsetWidth);
        const rects = controls.map((button) => button.getBoundingClientRect());
        const view = bar.querySelector('.cw-select__value');
        return view.scrollWidth <= view.clientWidth + 1 &&
          view.clientHeight <= 2 * parseFloat(getComputedStyle(view).lineHeight) + 1 &&
          bar.scrollWidth <= bar.clientWidth + 1 && rects.length === 4 &&
          rects.every((rect, i) => rect.width >= 44 && rect.height >= 44 &&
            (!i || rect.left > rects[i - 1].right && rect.top < rects[0].bottom));
      }), 'Demo controls share one row with separate touch targets at ' + width);
    }
    await page.locator('.live-drive-diagnostics').click();
    const before = await page.locator('.drive-stage').getAttribute('data-display-mode');
    await page.locator('dialog[open] .live-drive-dialog-display').click();
    await page.waitForFunction((mode) => document.querySelector('.drive-stage')?.dataset.displayMode !== mode, before);
    await page.keyboard.press('Escape');
    await page.locator('.live-drive-stop').click();
    await page.waitForURL('**/#/drive');
    await page.setViewportSize({ width: 1180, height: 740 });
    await page.goto(base + '#/drive?panel=layout');
    const areas = page.locator('.drive-layout__areas .cw-select');
    const firstMenu = await areas.nth(0).getAttribute('aria-controls');
    assert.equal(await page.locator('#' + firstMenu + ' .cw-select__option').filter({ hasText: 'Mapbox' }).count(), 0);
    await select('.drive-layout__field--2', 'Mapbox');
    assert.ok(await page.locator('.drive-layout__swap').isDisabled());
    await page.locator('.drive-layout').getByRole('button', { name: '분할', exact: true }).click();
    await page.locator('dialog[open] .cw-dialog__foot .cw-btn--primary').click();
    await page.locator('.drive-mapbox[data-map-status="offroad"]').waitFor();
    await page.evaluate(() => sessionStorage.setItem('test-no-key', '1'));
    await page.reload();
    await page.locator('.drive-mapbox[data-map-status="key"] a[href*="mapbox-token"]').waitFor();
    await checkWaiting('.drive-mapbox[data-map-status="key"]');

    // Live Vision must not suspend a waiting second pane. Compare actual pixels
    // on that side rather than counting the video's changing frames.
    await page.setViewportSize({ width: 1338, height: 901 });
    await page.evaluate(() => {
      localStorage.setItem('cw-web-prefs-v1', JSON.stringify({
        layouts: { horizontal: { mode: 'split', area1: 'vision', area2: 'navigation', ratio: 0.6 } },
      }));
    });
    await page.reload();
    await page.locator('.live-drive-start').click();
    await playing();
    await checkWaiting('.drive-navi[data-map-status="route"]');
    const changed = () => lobby.evaluate(async (canvas) => {
      const context = canvas.getContext('2d');
      const start = Math.ceil(canvas.width * 0.65);
      const pixels = () => context.getImageData(start, 0, canvas.width - start, canvas.height).data;
      const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));
      await frame();
      const before = pixels();
      await frame();
      await frame();
      return pixels().some((value, i) => value !== before[i]);
    });
    assert.ok(await changed(), 'Waiting Carrot Navi animates beside live Vision');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await changed(), false, 'Motion preference freezes the lobby');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.locator('.live-route-start').click();
    await page.locator('.drive-navi[data-map-status="ready"]').waitFor();
    assert.equal(await lobby.getAttribute('data-active'), 'false');
    assert.equal(await page.locator('.drive-workspace').getAttribute('data-fullscreen'), null);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

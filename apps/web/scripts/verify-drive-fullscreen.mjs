import assert from 'node:assert/strict';

export async function verifyDriveFullscreen(browser, base) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, hasTouch: true, locale: 'ko-KR', reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.text().includes('REACTIVE_WRITE_IN_OWNED_SCOPE')) errors.push(message.text());
  });
  const workspace = page.locator('.drive-workspace');
  const picker = page.locator('dialog.destination-dialog[open]');
  const vision = page.locator('.drive-stage');
  const map = page.locator('.drive-navi__map');
  const restored = () => page.locator('.drive-workspace:not([data-fullscreen]) .drive-divider').waitFor();
  const centeredHandle = () => workspace.evaluate(el => {
    const handle = el.querySelector('.drive-dock-handle').getBoundingClientRect();
    const panel = el.getBoundingClientRect();
    return Math.abs(handle.left + handle.right - panel.left - panel.right) <= 1;
  });
  async function expanded() {
    await page.locator('.drive-workspace[data-fullscreen]').waitFor();
    assert.ok(await workspace.evaluate(el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return x === 0 && y === 0 && width === innerWidth && height === innerHeight;
    }));
    assert.equal(await page.locator('.app-topbar, .app-bottomnav, .app-rail').filter({ visible: true }).count(), 0);
    assert.equal(await workspace.locator('.drive-workspace__slot, .drive-divider, .live-drive-bar').filter({ visible: true }).count(), 4);
    assert.ok(await workspace.locator('.drive-dock-wrap').isVisible());
    assert.ok(await centeredHandle(), 'fullscreen handle stays centered');
    const ratio = await workspace.evaluate(el => {
      const slots = el.querySelector('.drive-workspace__slots').getBoundingClientRect();
      const a = el.querySelector('[data-slot=area1]').getBoundingClientRect();
      return el.dataset.orientation === 'horizontal' ? a.width / slots.width : a.height / slots.height;
    });
    assert.ok(Math.abs(ratio - Number(await page.locator('.drive-divider').getAttribute('aria-valuenow')) / 100) < 0.005);
  }
  try {
    await page.addInitScript(() => {
      // Exercise the embedded browser path where only the app viewport is available.
      Object.defineProperty(document, 'fullscreenEnabled', { value: false });
      localStorage.setItem('cw-web-prefs-v1', JSON.stringify({ layouts: {
        horizontal: { mode: 'split', ratio: 0.6 },
        vertical: { mode: 'split', ratio: 0.4 },
      } }));
      window.__CW_WEB_MOCK__ = { driveDelayMs: 0, visionDelayMs: 10, mapboxConfigured: true };
    });
    await page.goto(base + '#/drive?demo=1');
    await page.locator('.drive-workspace[data-demo="live"]').waitFor();
    const video = await page.locator('.live-drive-video').elementHandle();
    // Cancel a real swipe. Chromium reports zero coordinates for touchCancel.
    const dock = page.locator('.drive-dock-wrap');
    const handle = page.locator('.drive-dock-handle');
    await page.locator('.drive-dock-wrap[data-collapsed="true"]').waitFor();
    assert.ok(await centeredHandle(), 'demo handle stays centered');
    const box = await handle.boundingBox();
    const client = await page.context().newCDPSession(page);
    try {
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, y: point.y - 32 }] });
      await page.locator('.drive-dock-wrap[data-dragging="true"]').waitFor();
      await client.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      await page.locator('.drive-dock-wrap[data-dragging="false"]').waitFor();
      assert.equal(await dock.getAttribute('data-collapsed'), 'true');
      await handle.press('Enter');
      await page.locator('.drive-dock-wrap[data-collapsed="false"]').waitFor();
    } finally {
      await client.detach();
    }
    const savedRatios = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('cw-web-prefs-v1')).layouts).map(l => l.ratio));
    const original = await savedRatios();
    const rect = await vision.boundingBox();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.width / 3, rect.y + rect.height / 2);
    await page.mouse.up();
    await restored();
    await vision.tap();
    await expanded();
    // A quick drag can finish before the first requestAnimationFrame.
    await page.locator('.drive-divider').evaluate((divider) => {
      const track = divider.parentElement.getBoundingClientRect();
      const rect = divider.getBoundingClientRect();
      const y = rect.top + rect.height / 2;
      for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
        divider.dispatchEvent(new PointerEvent(type, {
          bubbles: true, isPrimary: true, pointerId: 41, clientX: rect.left + rect.width / 2,
          clientY: y + (type === 'pointerdown' ? 0 : track.height * 0.06),
        }));
      }
    });
    await page.locator('.drive-divider[aria-valuenow="45"]').waitFor();
    await page.locator('.drive-divider').press('ArrowUp');
    await page.locator('.drive-divider[aria-valuenow="40"]').waitFor();
    await page.locator('.drive-divider').press('ArrowDown');
    await page.locator('.drive-divider[aria-valuenow="45"]').waitFor();
    await page.locator('.drive-divider').press('ArrowUp');
    await page.locator('.drive-divider[aria-valuenow="40"]').waitFor();
    await vision.tap();
    await restored();

    const search = page.locator('.drive-navi__search');
    await search.tap();
    await picker.locator('.destination-pin').first().tap();
    await picker.waitFor({ state: 'hidden' });
    await restored();
    await map.tap();
    await expanded();
    await search.tap();
    await picker.waitFor();
    await page.keyboard.press('Escape');
    await picker.waitFor({ state: 'hidden' });
    await expanded();
    await page.setViewportSize({ width: 844, height: 390 });
    await expanded();
    await page.keyboard.press('Escape');
    await restored();
    await page.locator('.drive-divider[aria-valuenow="60"]').waitFor();
    assert.deepEqual(await savedRatios(), original);
    assert.ok(await video.evaluate(v => v.isConnected && !v.paused), 'same video keeps playing');

    await workspace.locator('.drive-fullscreen-toggle').press('Enter');
    await expanded();
    await workspace.locator('.drive-fullscreen-toggle').tap();
    await restored();
    // Disposal during a drag releases capture without committing its draft.
    const divider = await page.locator('.drive-divider').boundingBox();
    await page.mouse.move(divider.x + divider.width / 2, divider.y + divider.height / 2);
    await page.mouse.down();
    await page.mouse.move(divider.x - 80, divider.y + divider.height / 2);
    await page.locator('.drive-divider[data-dragging="true"]').waitFor();
    await page.goto(base + '#/logs');
    await workspace.waitFor({ state: 'detached' });
    await page.mouse.up();
    assert.deepEqual(await savedRatios(), original);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

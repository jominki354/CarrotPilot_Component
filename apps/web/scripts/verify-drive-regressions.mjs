import assert from 'node:assert/strict';

/** Isolated mock-only regression checks. The caller owns the browser and server. */
export async function verifyDriveRegressions(browser, base) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 720 }, locale: 'ko-KR' });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.addInitScript(() => {
      localStorage.setItem('cw-locale', 'ko');
      localStorage.setItem('cw-web-prefs-v1', JSON.stringify({
        layouts: {
          horizontal: { mode: 'split', ratio: 0.6 },
          vertical: { mode: 'split', ratio: 0.4 },
        },
      }));
      window.__CW_WEB_MOCK__ = { driveDelayMs: 0, recordingDelayMs: 10, failRecording: true };
    });
    await page.goto(`${base}#/drive`);
    const divider = page.locator('.drive-divider');
    await divider.waitFor();
    const drag = (end) => divider.evaluate((element, end) => {
      const rect = element.getBoundingClientRect();
      const x = rect.x + rect.width / 2;
      const send = (type, pointerId, clientX) => element.dispatchEvent(new PointerEvent(type, {
        pointerId, clientX, clientY: rect.y + 20, bubbles: true, cancelable: true,
      }));
      send('pointerdown', 31, x);
      send('pointermove', 31, x - 150);
      send('pointerdown', 32, x);
      send('pointerup', 32, x + 150);
      if (end) send(end, 31, x - 150);
    }, end);
    await drag('pointercancel');
    await page.locator('.drive-divider[data-dragging="false"][aria-valuenow="60"]').waitFor();
    await drag(null);
    await page.locator('.drive-divider[data-dragging="true"]').waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.drive-workspace[data-orientation="vertical"] .drive-divider[data-dragging="false"][aria-valuenow="40"]').waitFor();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cw-web-prefs-v1')).layouts);
    assert.equal(saved.horizontal.ratio, 0.6);
    assert.equal(saved.vertical.ratio, 0.4);
    const handle = page.locator('.drive-dock-handle');
    if (await handle.getAttribute('aria-expanded') === 'false') await handle.click();
    await page.locator('.drive-dock__btn--layout').click();
    await page.locator('dialog[open] .drive-layout__stage[data-orientation="vertical"]').waitFor();
    const directions = page.getByRole('group', { name: '편집할 방향', exact: true });
    const preview = page.locator('dialog[open] .drive-layout__divider');
    assert.equal(await directions.locator('button[aria-pressed="true"]').innerText(), '세로 화면');
    assert.equal(await page.locator('dialog[open] .cw-number-field, dialog[open] .drive-layout__ratio-default').count(), 0);
    assert.equal(await page.getByText('편집할 방향', { exact: true }).count(), 0);
    assert.equal(await preview.getAttribute('aria-valuenow'), '40');
    const compact = await directions.evaluate((el) => {
      const controls = [...el.querySelectorAll('button')];
      return controls.length === 2 && el.clientWidth < el.parentElement.clientWidth &&
        controls.every((button) => button.clientHeight >= 44 && button.scrollWidth <= button.clientWidth + 1);
    });
    assert.ok(compact, 'orientation switch stays compact with two legible touch targets');
    await directions.getByRole('button', { name: '가로 화면', exact: true }).click();
    await page.locator('dialog[open] .drive-layout__stage[data-orientation="horizontal"]').waitFor();
    assert.equal(await preview.getAttribute('aria-valuenow'), '60');
    await preview.press('ArrowRight');
    assert.equal(await preview.getAttribute('aria-valuenow'), '65');
    assert.equal(await divider.getAttribute('aria-valuenow'), '40');
    await preview.press('ArrowLeft');
    await page.keyboard.press('Escape');
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
    await page.locator('.drive-dock__btn--layout').click();
    await page.locator('dialog[open] .drive-layout__stage[data-orientation="vertical"]').waitFor();
    await page.setViewportSize({ width: 1200, height: 720 });
    await page.locator('dialog[open] .drive-layout__stage[data-orientation="horizontal"]').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });

    await page.evaluate(() => { location.hash = '#/drive?panel=layout'; });
    await directions.waitFor();
    await page.getByRole('button', { name: '완료', exact: true }).click();
    await page.waitForURL('**/#/drive');
    await page.goBack();
    await divider.waitFor();
    assert.equal(await page.locator('dialog[open].drive-layout-dialog').count(), 0);

    const record = page.locator('.drive-dock__btn--record');
    await record.click();
    await page.locator('.drive-page .cw-toast[data-open="true"]').filter({ hasText: '시작하지 못했습니다' }).waitFor();
    assert.equal(await record.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('.app-rec').count(), 0);
    await page.evaluate(() => { window.__CW_WEB_MOCK__.failRecording = false; });
    await record.click();
    await page.locator('.app-rec').waitFor();
    await page.evaluate(() => { window.__CW_WEB_MOCK__.failRecording = true; });
    await record.click();
    await page.locator('.drive-page .cw-toast[data-open="true"]').filter({ hasText: '중지하지 못했습니다' }).waitFor();
    assert.equal(await record.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => localStorage.getItem('cw-web-screen-record-v1')), '1');
    const other = await context.newPage();
    await other.addInitScript(() => {
      window.__CW_WEB_MOCK__ = { driveDelayMs: 0, externalNavigation: true };
    });
    await other.goto(`${base}#/drive`);
    const external = other.locator('.drive-navi[data-destination="external"]');
    await external.waitFor({ timeout: 5000 });
    const name = await external.locator('.drive-empty-state__name').innerText();
    assert.ok(name && (await other.locator('.drive-dock__btn--destination').getAttribute('title')).includes(name));
    assert.equal(await external.locator('.drive-navi__map, .drive-navi__eta').count(), 0);
    await other.evaluate(() => localStorage.removeItem('cw-web-screen-record-v1'));
    await page.locator('.drive-dock__btn--record[aria-pressed="false"]').waitFor();
    assert.equal(await page.locator('.app-rec').count(), 0);
    await other.close();

    // Keep all four actions reachable on the cover display and after rotation.
    const destination = page.locator('.drive-dock').getByRole('button', { name: '목적지', exact: true });
    await destination.focus();
    for (const [width, height] of [[274, 285], [320, 568], [390, 844], [409, 805], [568, 320], [640, 360], [1200, 720]]) {
      await page.setViewportSize({ width, height });
      const dock = await page.locator('.drive-dock').evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const parent = el.closest('.drive-workspace').getBoundingClientRect();
        const buttons = [...el.querySelectorAll('button')];
        const boxes = buttons.map((b) => b.getBoundingClientRect());
        return {
          labels: buttons.map((b) => b.getAttribute('aria-label')),
          readable: buttons.every((button, i) => {
            const label = button.querySelector('.drive-dock__text');
            const text = label.getBoundingClientRect();
            const icon = button.querySelector('.cw-icon').getBoundingClientRect();
            return label.innerText === button.getAttribute('aria-label') &&
              text.height > 1 && text.left >= boxes[i].left && text.right <= boxes[i].right &&
              text.bottom <= boxes[i].bottom && getComputedStyle(label).clipPath === 'none' &&
              (innerWidth >= 640 || (icon.bottom <= text.top && Math.abs(boxes[i].width - boxes[0].width) <= 1));
          }),
          fits: Math.abs(rect.left + rect.right - parent.left - parent.right) <= 1 &&
            rect.left >= 0 && rect.right <= innerWidth && el.scrollWidth <= el.clientWidth + 1 &&
            boxes.every((box, i) => box.width >= 44 && box.height >= 44 && box.top === boxes[0].top &&
              box.left >= (i ? boxes[i - 1].right : rect.left) && box.right <= rect.right),
        };
      });
      assert.deepEqual(dock, { labels: ['화면 구성', '목적지', '소리', '녹화'], readable: true, fits: true }, `Dock ${width}×${height}`);
    }
    await destination.press('Enter');
    await page.waitForURL(url => url.hash === '#/drive?panel=destination');
    const picker = page.locator('dialog.destination-dialog[open]');
    await picker.waitFor();
    assert.equal(await page.evaluate(() => history.state?.fromDrive), true);
    await page.goBack();
    await picker.waitFor({ state: 'hidden' });
    await divider.waitFor();

    // Release mock gateway responses explicitly so the first A fails during the second A.
    await page.evaluate(() => {
      const timeout = window.setTimeout.bind(window);
      window.__CW_WEB_MOCK__.replayDelayMs = 24681;
      window.replayResponses = [];
      window.setTimeout = (fn, ms, ...args) => {
        if (ms !== 24681) return timeout(fn, ms, ...args);
        window.replayResponses.push(fn);
        return -window.replayResponses.length;
      };
    });
    for (const [index, id] of ['seg-1', 'seg-2', 'seg-1'].entries()) {
      await page.evaluate((id) => { location.hash = '#/logs/replay/' + id + '?demo=1'; }, id);
      await page.waitForFunction((count) => window.replayResponses.length === count, index + 1);
    }
    await page.evaluate(async () => {
      window.__CW_WEB_MOCK__.failReplay = true;
      window.replayResponses[0]();
      window.replayResponses[1]();
      await Promise.resolve();
      await Promise.resolve();
      window.__CW_WEB_MOCK__.failReplay = false;
      window.replayResponses[2]();
    });
    await page.locator('.replay-chip').filter({ hasText: '구간 1 / 12' }).waitFor();
    const seek = page.getByRole('slider', { name: '재생 위치' });
    assert.equal(await seek.getAttribute('max'), '180');
    assert.equal(await seek.inputValue(), '0');
    const jump = page.locator('.replay-event__jump').nth(1);
    await jump.press('Enter');
    await page.locator('.replay-event[aria-current="time"] .replay-event__time').filter({ hasText: '1:02' }).waitFor();
    assert.equal(await seek.inputValue(), '62');
    assert.equal(await seek.getAttribute('aria-valuetext'), '전체 3:00 중 1:02');
    const controls = page.locator('.replay-transport.cw-media-controls');
    assert.equal(await controls.locator('.cw-media-controls__time').textContent(), '1:02 / 3:00');
    const progress = await seek.evaluate((input) => {
      const style = getComputedStyle(input);
      return {
        ratio: parseFloat(style.getPropertyValue('--_media-progress')) / 100,
        thumb: parseFloat(style.getPropertyValue('--cw-media-seek-thumb-size')),
        hit: input.getBoundingClientRect().height,
      };
    });
    assert.ok(Math.abs(progress.ratio - 62 / 180) < 0.001 && progress.thumb > 0 && progress.hit >= 44);
    assert.equal(await page.locator('.replay-transport__play').getAttribute('aria-label'), '재생');
    await seek.press('ArrowRight');
    assert.equal(await seek.inputValue(), '63');
    await seek.press('End');
    assert.equal(await seek.inputValue(), '180');
    await seek.press('Home');
    assert.equal(await seek.inputValue(), '0');
    await page.locator('.replay-transport__play').click();
    await jump.click();
    await page.locator('.replay-transport__play[aria-label="일시정지"]').waitFor();
    await page.waitForFunction(() => document.querySelector('.replay-transport__progress').valueAsNumber > 62);
    await seek.press('End');
    await page.locator('.replay-transport__play[aria-label="재생"]').waitFor();
    assert.equal(await seek.inputValue(), '180');
    await page.locator('.replay-hud-toggle .cw-switch').click();
    await page.locator('.replay-stage .replay-hud .chud-t-speed').waitFor();
    await page.locator('.replay-side__tabs .cw-segmented__item').nth(1).click();
    assert.equal(await page.locator('.replay-side > header').count(), 0);
    const chart = page.locator('.replay-graph--speed');
    const marker = chart.locator('.replay-graph__sample');
    const lastX = Number(await marker.getAttribute('cx'));
    assert.equal(await page.locator('.replay-hud .chud-t-speed').textContent(), '46');
    await seek.press('Home');
    assert.equal(await page.locator('.replay-hud .chud-t-speed').textContent(), '42');
    assert.equal(await chart.locator('.replay-graph__value').innerText(), '현재 42 km/h');
    assert.ok(Number(await marker.getAttribute('cx')) < lastX);
    assert.match(await page.locator('.replay-hud').getAttribute('aria-label'), /08:12:04/);
    await page.locator('.replay-side__tabs .cw-segmented__item').first().click();
    for (const [width, height] of [[274, 550], [320, 568], [390, 844], [667, 375], [720, 360], [844, 390], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      // The Carrot Web HUD schedules its layout from ResizeObserver.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const layout = await page.evaluate(() => {
        const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
        const header = rect('.replay-top');
        const transport = rect('.replay-transport');
        const seek = rect('.cw-media-controls__progress');
        const time = rect('.cw-media-controls__time');
        const hud = [...document.querySelectorAll('.replay-hud :is(.chud-t-speed, .chud-limit-num, .chud-t-gear, .chud-t-set)')]
          .map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0);
        const lead = rect('.drive-scene__lead');
        const overlapsLead = (r) => r.left < lead.right && r.right > lead.left && r.top < lead.bottom && r.bottom > lead.top;
        const tabs = [...document.querySelectorAll('.replay-side__tabs button')];
        const workspace = document.querySelector('.replay-workspace');
        return {
          overlap: hud.some((r) => r.top < header.bottom || r.bottom > transport.top || overlapsLead(r)) ||
            overlapsLead(transport),
          clipped: workspace.scrollWidth > workspace.clientWidth + 1 || seek.right > time.left ||
            time.right > transport.right || seek.width < transport.width / 2,
          readableTabs: tabs.length === 4 && tabs.every((tab) =>
            tab.getBoundingClientRect().height >= 44 && tab.scrollWidth <= tab.clientWidth + 1),
        };
      });
      assert.deepEqual(layout, { overlap: false, clipped: false, readableTabs: true }, `Replay ${width}×${height}`);
    }
    await page.getByRole('button', { name: '그래프', exact: true }).click();
    const speed = page.locator('.replay-graph--speed');
    assert.equal(await speed.locator('h3').innerText(), '속도');
    await page.getByRole('button', { name: '이벤트', exact: true }).click();
    await page.locator('.replay-event__jump').first().click();
    await page.getByRole('button', { name: '그래프', exact: true }).click();
    assert.match(await page.locator('.replay-hud').getAttribute('aria-label'), /08:12:26/);
    assert.equal(await speed.locator('.replay-graph__value').innerText(), '현재 45 km/h');
    assert.equal(await page.locator('.replay-hud .chud-t-speed').textContent(), '45');
    assert.equal(await speed.locator('[role="img"]').getAttribute('aria-label'), '속도 추이, 최솟값 42 km/h, 최댓값 52 km/h');
  } finally {
    await context.close();
  }

  // Use a fresh touch context to exercise the clipped, auto-playing recording from Logs.
  const touch = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, locale: 'ko-KR' });
  touch.setDefaultTimeout(5000);
  try {
    await touch.goto(new URL('#/logs', base).href);
    await touch.locator('a.logs-preview[href="#/logs?video=seg-1"]').tap();
    const progress = touch.locator('.log-player .cw-media-controls__progress');
    await touch.locator('.log-player .cw-media-controls__play[aria-label="일시정지"]').waitFor();
    assert.equal(await progress.getAttribute('max'), '60');
    assert.equal(await touch.locator('.replay-event__jump').count(), 0);
    await touch.locator('.log-player__menu .cw-action-menu__trigger').tap();
    await touch.locator('.log-player__menu').getByRole('menuitemcheckbox', { name: '분석' }).tap();
    await touch.locator('.replay-event__jump').waitFor();
    await touch.locator('.log-player .cw-media-controls__play').tap();
    await progress.tap();
    assert.ok(Math.abs(Number(await progress.inputValue()) - 30) <= 1);
    await touch.locator('.replay-event__jump').tap();
    assert.equal(await progress.inputValue(), '22');
    await touch.getByRole('button', { name: '그래프', exact: true }).tap();
    assert.equal(await touch.locator('.replay-graph--speed .replay-graph__value').innerText(), '현재 45 km/h');
    await touch.getByRole('button', { name: '이벤트', exact: true }).tap();
    await touch.getByRole('button', { name: '다음 구간', exact: true }).tap();
    await touch.locator('.log-player__segments [role=combobox]').filter({ hasText: '2 / 12' }).waitFor();
    await touch.waitForFunction(() => document.querySelector('.log-player video')?.duration === 60 &&
      document.querySelector('.log-player .cw-media-controls__progress')?.max === '60');
    assert.equal(await progress.getAttribute('max'), '60');
    assert.equal(await progress.inputValue(), '0');
    await touch.locator('.replay-event__jump').tap();
    assert.equal(await progress.inputValue(), '18');
    await touch.locator('.log-player .cw-dialog__head > .cw-icon-btn').tap();
    await touch.locator('a.logs-preview:focus').waitFor();
  } finally {
    await touch.close();
  }
}

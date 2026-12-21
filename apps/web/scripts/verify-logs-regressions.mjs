import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const server = JSON.parse(readFileSync(new URL('../src/entities/logs/generated/upload.json', import.meta.url), 'utf8')).web_upload_url;

export async function verifyLogsRegressions(browser, base) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  page.setDefaultTimeout(5000);
  try {
    // Count only capture-phase listeners for the two outside-dismiss events.
    await page.addInitScript(() => {
      const counts = [];
      for (const [owner, name] of [[window, 'scroll'], [document, 'pointerdown']]) {
        const active = new Set();
        counts.push(() => active.size);
        for (const method of ['addEventListener', 'removeEventListener']) {
          const original = owner[method];
          owner[method] = function (type, fn, options) {
            if (type === name && (options === true || options?.capture)) {
              if (method === 'addEventListener' && !options.signal?.aborted) {
                active.add(fn);
                options.signal?.addEventListener('abort', () => active.delete(fn), { once: true });
              } else active.delete(fn);
            }
            return original.call(this, type, fn, options);
          };
        }
      }
      window.logsListenerCounts = () => counts.map((read) => read());
    });
    await page.goto(new URL('#/logs', base).href);
    const card = page.locator('.logs-card--dashcam').first();
    const trigger = card.locator('.logs-preview__menu button').first();
    const menu = card.locator('[role="menu"]');
    const counts = () => page.evaluate(() => window.logsListenerCounts());
    await trigger.waitFor();
    const heights = await page.locator('.logs-card--dashcam').evaluateAll(cards =>
      cards.map(card => {
        const list = card.querySelector('.logs-segment-list');
        const row = list.firstElementChild.getBoundingClientRect();
        const count = list.children.length;
        const bottom = s => card.querySelector(s).getBoundingClientRect().bottom;
        return { height: card.getBoundingClientRect().height, count, visible: list.clientHeight / row.height,
          aligned: Math.abs(bottom('.logs-card__info') - bottom('.logs-card__body')) < 1 };
      }));
    assert.ok(heights.some(item => item.count < 3) && heights.some(item => item.count > 3));
    assert.ok(heights.every(item => item.height === heights[0].height && item.aligned && item.visible === 3),
      JSON.stringify(heights));
    const checkTimeFirst = async (item) => {
      const hierarchy = await item.evaluate((node) => {
        const heading = node.querySelector('h2.logs-card__time');
        const name = node.querySelector('.logs-card__title');
        return {
          text: heading.textContent.trim(),
          beforeName: heading.getBoundingClientRect().bottom <= name.getBoundingClientRect().top + 1,
          prominent: parseFloat(getComputedStyle(heading).fontSize) > parseFloat(getComputedStyle(name).fontSize),
        };
      });
      assert.match(hierarchy.text, /^\d{4}[.-]\d\d[.-]\d\d \d\d:\d\d/);
      assert.ok(hierarchy.beforeName && hierarchy.prominent, JSON.stringify(hierarchy));
    };
    await checkTimeFirst(card);
    const idle = await counts();
    for (const [key, next] of [
      ['Tab', card.locator('.logs-selection__all input')],
      ['Shift+Tab', card.locator('a.logs-preview')],
      ['Escape', trigger],
    ]) {
      await trigger.press('ArrowUp');
      await menu.locator('[role="menuitem"]:focus').waitFor();
      assert.ok(await menu.locator('[role="menuitem"]').last().evaluate((el) => el.matches(':focus')));
      assert.deepEqual(await counts(), idle.map((n) => n + 1));
      await page.keyboard.press(key);
      await menu.waitFor({ state: 'detached' });
      assert.ok(await next.evaluate((el) => el.matches(':focus')), key);
      assert.deepEqual(await counts(), idle);
    }

    const rows = card.locator('.logs-segment-tile');
    const selected = () => card.locator('[data-selected="true"]').evaluateAll(
      (nodes) => nodes.map((el) => el.dataset.segment),
    );
    const toolbar = card.locator('.logs-card__selection');
    const master = toolbar.locator('input');
    const trip = toolbar.getByRole('button', { name: 'Drive summary', exact: true });
    const actions = toolbar.locator('button:not(.logs-selection__trip)');
    const checkWholeTrip = async () => {
      const before = await selected();
      await trip.press('Enter');
      const report = page.locator('dialog[open].log-trip');
      await report.locator('.log-trip__metrics').waitFor();
      assert.match(await report.innerText(), /12 segments/);
      await page.keyboard.press('Escape');
      await report.waitFor({ state: 'hidden' });
      assert.deepEqual(await selected(), before);
      assert.ok(await trip.evaluate((el) => el.matches(':focus')));
    };
    assert.ok(await toolbar.isVisible());
    assert.equal(await actions.count(), 3);
    assert.ok(await actions.evaluateAll((buttons) => buttons.every((button) => button.disabled)));
    assert.ok(await toolbar.evaluate((bar) => bar.getBoundingClientRect().bottom <=
      bar.nextElementSibling.getBoundingClientRect().top + 1));
    await checkWholeTrip();
    await master.press('Space');
    assert.equal((await selected()).length, 12);
    assert.equal(await toolbar.locator('.logs-selection__fraction').innerText(), '12 / 12');
    const list = card.locator('.logs-segment-list');
    assert.ok(await list.evaluate((el) => el.scrollHeight > el.clientHeight && el.clientHeight > 0));
    await rows.first().locator('input').press('End');
    await rows.last().locator('input:focus').waitFor({ state: 'attached' });
    await page.waitForFunction(() => document.querySelector('.logs-segment-list').scrollTop > 0);
    await rows.last().locator('input').press('Home');
    await rows.first().locator('input:focus').waitFor({ state: 'attached' });
    await master.press('Space');
    assert.deepEqual(await selected(), []);
    for (const i of [0, 2]) await rows.nth(i).locator('.cw-checkbox').click();
    const ids = await selected();
    assert.equal(new Set(ids).size, 2);
    assert.ok(await master.evaluate((input) => input.indeterminate));
    await checkWholeTrip();
    const send = toolbar.locator('.logs-selection__send');
    await send.click();
    const dialog = page.locator('dialog[open].log-send');
    assert.equal(await dialog.locator('.log-send__server bdi').innerText(), server);
    assert.equal(await dialog.locator('.log-send__summary').innerText(), 'Segments: 2 · Files: 4');
    await dialog.locator('.cw-radio').last().click();
    assert.equal(await dialog.locator('.log-send__summary').innerText(), 'Segments: 2 · Files: 8');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(await selected(), ids);
    await send.click();
    await dialog.waitFor();
    assert.equal(await dialog.locator('input[type="radio"]:checked').inputValue(), 'default');
    assert.equal(await dialog.locator('.log-send__summary').innerText(), 'Segments: 2 · Files: 4');
    await dialog.locator('.cw-btn--primary').click();
    await toolbar.locator('.logs-selection__send:disabled').waitFor();
    assert.ok(await toolbar.isVisible());
    assert.equal(await master.evaluate((input) => input.indeterminate), false);
    assert.deepEqual(await selected(), []);

    await page.setViewportSize({ width: 320, height: 700 });
    await card.locator('.logs-card__toggle').waitFor();
    await checkTimeFirst(card);
    const preview = await card.locator('.logs-preview').boundingBox();
    const heading = await card.locator('h2.logs-card__time').boundingBox();
    const button = card.locator('.logs-card__toggle');
    const play = await card.locator('.logs-preview__play').boundingBox();
    const caption = await card.locator('.logs-card__info').boundingBox();
    assert.ok(preview.y <= heading.y && heading.y + heading.height <= play.y);
    assert.ok(preview.height >= preview.width / 2 && Math.abs(caption.y - preview.y - preview.height) <= 1);
    assert.equal(await button.getAttribute('aria-expanded'), 'true', 'active group stays open across rotation');
    await button.click();
    await card.locator('.logs-card__body').waitFor({ state: 'hidden' });
    // Tap the identifier end of the full-width disclosure, away from the chevron.
    await card.locator('.logs-card__info').click({ position: { x: 16, y: 20 } });
    await page.waitForFunction(() => document.querySelector('.logs-card__toggle').ariaExpanded === 'true');
    await rows.first().waitFor();
    assert.ok(await rows.first().evaluate((row) => row.scrollWidth <= row.clientWidth + 1));

    const previewLink = card.locator('a.logs-preview');
    const popup = page.locator('dialog.log-player[open]');
    const close = popup.locator('.cw-dialog__head > .cw-icon-btn');
    const movie = popup.locator('video');
    const more = popup.locator('.log-player__menu .cw-action-menu__trigger');
    const commands = popup.locator('.log-player__menu [role=menu]');
    const choosePlayerAction = async (name) => {
      await more.click();
      await commands.getByText(name, { exact: true }).click();
    };
    await previewLink.click();
    await popup.locator('.cw-media-controls__play[aria-label="Pause"]').waitFor();
    await popup.locator('.cw-media-controls__play').click();
    assert.equal(await popup.locator('.replay-side').count(), 0);
    await popup.locator('.log-player__rate').click();
    await movie.evaluate((v) => { v.currentTime = 34; window.initialClip = v; });
    const verifyPosition = async () => assert.deepEqual(await movie.evaluate(
      (v) => [v === window.initialClip, v.currentTime, v.paused, v.playbackRate]), [true, 34, true, 2]);
    await page.evaluate(() => { window.__CW_WEB_MOCK__ = { failReplay: true }; });
    await choosePlayerAction('Analysis');
    await popup.locator('[role=alert]').waitFor();
    await verifyPosition();
    await page.evaluate(() => { window.__CW_WEB_MOCK__ = {}; });
    await popup.locator('.log-player__status button').click();
    await popup.locator('.replay-side').waitFor();
    await verifyPosition();
    await choosePlayerAction('Analysis');
    await popup.locator('.replay-side').waitFor({ state: 'detached' });
    await verifyPosition();
    await choosePlayerAction('HUD');
    const speed = popup.locator('.replay-hud .chud-t-speed');
    await speed.waitFor();
    assert.equal(await speed.textContent(), '46');
    await more.press('ArrowDown');
    await commands.locator('[role=menuitemcheckbox]:focus').waitFor();
    assert.equal(await commands.getByText('Drive summary').count(), 0);
    assert.equal(await commands.getByText('HUD', { exact: true }).getAttribute('aria-checked'), 'true');
    await page.keyboard.press('Escape');
    await commands.waitFor({ state: 'hidden' });
    assert.equal(await more.getAttribute('aria-expanded'), 'false');
    await verifyPosition();
    const picker = popup.locator('.log-player__segments [role=combobox]');
    const queue = popup.locator('.log-player__segments [role=listbox]');
    const rect = () => popup.locator('.log-player__viewport').boundingBox();
    const originalRect = await rect();
    await picker.click();
    await queue.waitFor();
    assert.deepEqual(await rect(), originalRect);
    await picker.press('End');
    assert.equal(await picker.getAttribute('aria-activedescendant'), await queue.locator('[role=option]').last().getAttribute('id'));
    await picker.press('Escape');
    await queue.waitFor({ state: 'hidden' });
    assert.equal(await picker.getAttribute('aria-expanded'), 'false');
    assert.ok(await picker.evaluate((el) => el.matches(':focus')));
    assert.deepEqual(await rect(), originalRect);
    await picker.click();
    await queue.locator('[role=option]').nth(1).click();
    await page.waitForURL('**/#/logs?video=seg-2');
    await movie.evaluate((v) => v.readyState >= 1 || new Promise((resolve) =>
      v.addEventListener('loadedmetadata', () => resolve(true), { once: true })));
    assert.deepEqual(await movie.evaluate((v) => [v.currentTime, v.paused, v.playbackRate]), [0, true, 2]);
    await choosePlayerAction('Send this segment');
    const one = page.locator('dialog[open].log-send');
    await one.waitFor();
    assert.match(await one.innerText(), /Segment 2 · 2026-12-19 08:13/);
    await one.locator('.cw-dialog__foot .cw-btn').last().click();
    await popup.locator('.cw-toast').filter({ hasText: '1 → ' + new URL(server).host }).waitFor();
    await choosePlayerAction('HUD');
    await speed.waitFor({ state: 'hidden' });
    await close.click();
    await page.waitForURL('**/#/logs');
    await page.locator('a.logs-preview:focus').waitFor();
    assert.equal(await card.getAttribute('data-expanded'), 'true');
    await rows.first().locator('.cw-checkbox').click();
    const beforeSummary = await selected();
    assert.equal(beforeSummary.length, 1);
    await trigger.click();
    await menu.getByRole('menuitem', { name: 'Drive summary' }).click();
    assert.equal(await popup.count(), 0);
    const summary = page.locator('dialog[open].log-trip');
    await summary.waitFor();
    await summary.locator('.log-trip__metrics').waitFor();
    assert.match(await summary.innerText(), /12 segments/);
    assert.deepEqual(await summary.locator('dd').allInnerTexts().then((items) => items.slice(0, 2)), ['12:00', '9.08 km']);
    await page.keyboard.press('Escape');
    await summary.waitFor({ state: 'hidden' });
    assert.deepEqual(await selected(), beforeSummary);
    await card.locator('.logs-preview__menu button:focus').waitFor();
    assert.equal(await card.getAttribute('data-expanded'), 'true');

    await button.press('Enter');
    await card.locator('.logs-card__body').waitFor({ state: 'hidden' });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await button.press('Enter');
    const older = page.locator('.logs-card--dashcam').nth(1);
    const olderRow = older.locator('.logs-segment-tile').last();
    await older.locator('.logs-card__toggle').press('Space');
    await olderRow.waitFor();
    assert.equal(await older.locator('.logs-card__body').evaluate((el) => el.getAnimations().length), 0);
    await page.setViewportSize({ width: 274, height: 670 });
    await rows.first().locator('input').focus();
    assert.ok(await toolbar.evaluate((bar) => bar.scrollWidth <= bar.clientWidth + 1));
    assert.equal(await toolbar.locator('.logs-selection__fraction').innerText(), '1 / 12');
    await page.setViewportSize({ width: 320, height: 700 });
    const rowTop = () => olderRow.evaluate((row) => row.getBoundingClientRect().top + scrollY);
    await olderRow.scrollIntoViewIfNeeded();
    // Measure both positions after the new viewport and in-view rows have painted.
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const before = await rowTop();
    await olderRow.locator('.cw-checkbox').click();
    await older.locator('.logs-card__selection').waitFor();
    assert.equal(await rowTop(), before, 'selecting should not push the current row down');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await olderRow.evaluate((row) => row.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const previousY = (await olderRow.boundingBox()).y;
    await olderRow.locator('.logs-segment-play').click();
    await page.waitForURL('**/#/logs?video=seg-5');
    await popup.locator('.cw-media-controls__play[aria-label="Pause"]').waitFor();
    assert.ok((await popup.locator('.cw-dialog__title').innerText()).endsWith('19:41'));
    assert.equal(await movie.evaluate((v) => v.duration), 60);
    assert.equal(await popup.getByRole('button', { name: 'Next segment' }).isDisabled(), true);
    await close.click();
    await olderRow.locator('.logs-segment-play:focus').waitFor();
    assert.equal(await olderRow.locator('input').isChecked(), true);
    assert.equal(await button.getAttribute('aria-expanded'), 'true');
    assert.equal(await rows.first().locator('input').isChecked(), true);
    await page.waitForFunction(() => !document.documentElement.dataset.routeTransition);
    assert.ok(Math.abs((await olderRow.boundingBox()).y - previousY) <= 1, 'restore the row at its original position');

    const back = page.locator('.replay-back');
    await page.goto(new URL('#/drive/replay/seg-1', base).href);
    await back.waitFor();
    await page.waitForURL('**/#/logs/replay/seg-1?demo=1');
    assert.equal(await back.getAttribute('aria-label'), 'Back to Logs');
    assert.equal(await page.locator('.app-bottomnav__link[aria-current="page"]').getAttribute('href'), '#/logs');
    assert.equal(await page.locator('.replay-transport__progress').getAttribute('max'), '180');
    await page.goto(new URL('#/logs/replay/seg-2', base).href);
    await page.locator('.replay-chip__time').filter({ hasText: '08:13:04' }).waitFor();
    assert.equal(await page.locator('.replay-transport__progress').getAttribute('max'), '60');
    await page.reload();
    await back.click();
    await page.waitForURL('**/#/logs');
    await card.waitFor();

    await page.setViewportSize({ width: 285, height: 274 });
    await page.goto(new URL('#/logs?video=seg-1', base).href);
    await choosePlayerAction('Analysis');
    await popup.locator('.replay-side__tabs').waitFor();
    await page.waitForFunction(() => {
      const tabs = document.querySelector('.log-player .replay-side__tabs')?.getBoundingClientRect();
      return tabs && tabs.top >= 0 && tabs.bottom <= innerHeight;
    });
    await choosePlayerAction('Analysis');
    await page.waitForFunction(() => document.querySelector('.log-player .cw-dialog__body').scrollTop === 0);
    await close.click();
    await page.setViewportSize({ width: 274, height: 670 });
    await page.goto(new URL('#/logs?filter=screen', base).href);
    const recording = page.locator('.logs-card--screen').nth(1);
    const name = await recording.locator('.logs-card__title').innerText();
    await checkTimeFirst(recording);
    const thumbnail = recording.locator('.logs-screen-card__thumb');
    await thumbnail.locator('img').evaluate((image) => image.decode());
    assert.ok((await thumbnail.boundingBox()).width >= 96);
    assert.equal(await recording.locator('a[download]').getAttribute('download'), name);
    await recording.scrollIntoViewIfNeeded();
    const date = await recording.locator('.logs-card__time').boundingBox();
    await page.mouse.click(date.x + date.width / 2, date.y + date.height / 2);
    await page.locator('dialog[open].log-player').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.log-player video').waitFor({ state: 'detached' });
    assert.ok(await thumbnail.evaluate((node) => node.matches(':focus')));
    await recording.click({ position: { x: 6, y: 18 } });
    const player = page.locator('dialog[open].log-player');
    await page.waitForFunction(() => document.querySelector('dialog[open] video')?.currentTime > 0);
    assert.equal(await player.locator('video').evaluate((video) => video.duration), 75);
    await player.locator('.cw-media-controls__play').click();
    assert.equal(await player.locator('.log-player__menu').count(), 0);
    await player.getByRole('button', { name: 'Previous recording' }).click();
    await page.waitForFunction(() => document.querySelector('dialog[open] video')?.duration === 42);
    await player.getByRole('button', { name: 'Next recording' }).click();
    await page.waitForFunction(() => document.querySelector('dialog[open] video')?.duration === 75);
    await player.locator('.log-player__expand').click();
    await page.setViewportSize({ width: 700, height: 320 });
    assert.ok((await player.locator('video').boundingBox()).height >= 300);
    const seek = player.locator('input[type=range]');
    await seek.press('End');
    await page.waitForFunction(() => document.querySelector('dialog[open] video')?.ended);
    await player.locator('.cw-media-controls__play').click();
    await page.waitForFunction(() => {
      const video = document.querySelector('dialog[open] video');
      return video && !video.paused && video.currentTime < 5;
    });
    await player.locator('.log-player__expand').click();
    await page.keyboard.press('Escape');
    await page.locator('.log-player video').waitFor({ state: 'detached' });
    assert.ok(await thumbnail.evaluate((node) => node.matches(':focus')));
    await page.setViewportSize({ width: 320, height: 700 });
    await recording.locator('.cw-action-menu__trigger').click();
    await recording.locator('[role="menuitem"][data-tone="danger"]').click();
    assert.ok((await page.locator('dialog[open] .confirm-action__message').innerText()).includes(name));
    await page.keyboard.press('Escape');
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
    assert.ok(await recording.locator('.cw-action-menu__trigger').evaluate((el) => el.matches(':focus')));
  } finally {
    await page.close();
  }
}

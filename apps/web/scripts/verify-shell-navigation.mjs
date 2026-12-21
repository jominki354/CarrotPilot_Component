import assert from 'node:assert/strict';

// A tab can still reference deleted files after a rebuild. Exercise a missing
// route with and without a replacement build, including native touch input.
async function verifyRouteRecovery(browser, base, changed) {
  const page = await browser.newPage({ viewport: { width: 491, height: 800 }, hasTouch: true, locale: 'ko-KR' });
  page.setDefaultTimeout(6500);
  let documents = 0;
  let missing = 0;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.isNavigationRequest()) documents++;
    if (documents === 1 && /\/settings-[\w-]+\.js$/.test(path) && !path.includes('settings-catalog')) {
      missing++;
      return route.fulfill({ status: 404, body: 'missing' });
    }
    if (changed && path === new URL(base).pathname && request.resourceType() === 'fetch') {
      return route.fulfill({ contentType: 'text/html', body: '<script type="module" src="./new-entry.js"></script>' });
    }
    return route.continue();
  });
  try {
    await page.goto(base + '#/system');
    await page.locator('.system-page').waitFor();
    await page.locator('.app-bottomnav__link[href="#/settings"]').tap();
    if (changed) {
      await page.locator('.settings-page').waitFor();
      assert.equal(new URL(page.url()).hash, '#/settings');
      assert.equal(documents, 2, 'restore the selected route once');
    } else {
      await page.getByRole('button', { name: '화면 다시 불러오기' }).waitFor();
      await page.locator('.app-bottomnav__link[href="#/logs"]').tap();
      await page.locator('.logs-page').waitFor();
      await page.keyboard.press('Control+k');
      await page.locator('dialog.command-palette[open]').waitFor();
      assert.equal(documents, 1, 'an unchanged build must not reload automatically');
    }
    assert.ok(missing);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

export async function verifyShellNavigation(browser, base) {
  await verifyRouteRecovery(browser, base, false);
  await verifyRouteRecovery(browser, base, true);
  const page = await browser.newPage({
    viewport: { width: 510, height: 901 }, locale: 'ko-KR', colorScheme: 'dark',
    hasTouch: true, reducedMotion: 'no-preference',
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const header = page.locator('.detail-header');
  const navigation = page.locator('a.system-row[href="#/system/navigation"]');
  const metrics = () => header.evaluate(async el => {
    await document.fonts.ready;
    const { x, y, width, height } = el.getBoundingClientRect();
    const title = el.querySelector('.detail-back__title');
    const icon = el.querySelector('.detail-back__icon');
    const style = getComputedStyle(title);
    return {
      x, y, width, height, titleLeft: title.getBoundingClientRect().left,
      iconLeft: icon.getBoundingClientRect().left, font: style.font,
      color: style.color, border: getComputedStyle(el).borderBottom,
    };
  });
  // Locator.tap retries obscured targets until the animation ends. Use a single
  // physical tap and freeze the moving snapshots to exercise the actual overlap.
  async function tapTab(tab, path, direction) {
    const link = page.locator('.app-' + tab + '__link[href="#/' + path + '"]');
    if (direction) {
      await page.waitForFunction(kind => {
        const animations = document.getAnimations().filter(a => a.animationName?.startsWith('cw-vt-' + kind));
        if (!animations.length) return false;
        animations.forEach(a => a.pause());
        return true;
      }, direction);
    }
    const rect = await link.boundingBox();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    assert.ok(await link.evaluate((el, [x, y]) => el.contains(document.elementFromPoint(x, y)), [x, y]),
      tab + ' obstructed during ' + direction);
    await page.touchscreen.tap(x, y);
    await page.waitForURL(url => url.hash === '#/' + path);
    await page.locator('main > .' + path + '-page').waitFor();
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-route-transition'));
    assert.equal(await link.getAttribute('aria-current'), 'page');
  }

  try {
    await page.goto(base + '#/settings/ATC?group=ATC_VNAVI');
    await header.waitFor();
    await page.waitForFunction(() => document.querySelector('.detail-header')?.getBoundingClientRect().x === 0);
    const settings = await metrics();
    await page.goto(base + '#/system/navigation');
    await page.locator('.system-back').waitFor();
    const here = page.url();
    await page.locator('.cw-skip-link').press('Enter');
    await page.locator('main:focus').waitFor();
    assert.equal(page.url(), here, 'Skip link must not replace the hash route');
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-route-transition'));
    assert.deepEqual(await metrics(), settings, 'settings and system must align');
    await header.locator('a').tap();
    await tapTab('bottomnav', 'logs', 'pop');
    const record = page.locator('.logs-records > li').first();
    await record.waitFor();
    assert.equal(await record.evaluate(el => getComputedStyle(el).animationName), 'none',
      'Switching primary tabs must not fade newly mounted log records');
    await tapTab('bottomnav', 'system');
    await navigation.tap();
    await tapTab('bottomnav', 'settings', 'push');
    await page.setViewportSize({ width: 760, height: 600 });
    await tapTab('rail', 'system');
    await navigation.tap();
    await tapTab('rail', 'drive', 'push');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 320, height: 680 });
    await tapTab('bottomnav', 'system');
    await navigation.tap();
    await header.waitFor();
    assert.equal(await page.locator('html').getAttribute('data-route-transition'), null);
    await tapTab('bottomnav', 'logs');
    await page.keyboard.press('Control+k');
    const input = page.locator('dialog.command-palette[open] input[type="search"]');
    await input.fill('auto');
    await page.locator('.palette-item').first().waitFor();
    await page.keyboard.press('Shift+ArrowDown');
    assert.ok(await input.evaluate(el => el === document.activeElement), 'Text selection retains search focus');
    await page.keyboard.press('ArrowDown');
    await page.locator('.palette-item:focus').waitFor();
    await page.goBack();
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
    assert.equal(new URL(page.url()).hash, '#/logs');
    await page.goBack();
    await header.waitFor();
    await page.goto(base + '#/system');
    const update = page.locator('a.system-row[href="#/system/update"]');
    await update.tap();
    const historyButton = page.locator('.maintain-git-log');
    await historyButton.press('Enter');
    const commits = page.locator('dialog.maintenance-git[open]');
    const date = commits.getByRole('combobox');
    await date.press('Enter');
    await commits.getByRole('listbox').waitFor();
    await page.goBack();
    await commits.getByRole('listbox').waitFor({ state: 'hidden' });
    await commits.locator('[role="combobox"]:focus').waitFor();
    await page.goBack();
    await page.locator('.maintain-git-log:focus').waitFor();
    assert.equal(new URL(page.url()).hash, '#/system/update');
    await page.goBack();
    await update.waitFor();
    assert.equal(new URL(page.url()).hash, '#/system');
    await page.goForward();
    await historyButton.waitFor();
    assert.equal(await page.locator('dialog[open]').count(), 0);
    await page.locator('.maintenance-tools a[href="#/system/update/git"]').tap();
    await page.locator('.maintain-reset-repo').waitFor();
    // A new keyboard target can be chosen before the scheduled list restore.
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        const next = document.querySelector('.maintain-switch-branch');
        if (!next) return;
        observer.disconnect();
        next.focus();
      });
      observer.observe(document.querySelector('main'), { subtree: true, childList: true });
      document.querySelector('a.system-back').click();
    });
    const keptFocus = await page.locator('.maintain-switch-branch').evaluate(next => new Promise(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(document.activeElement === next)));
    }));
    assert.ok(keptFocus, 'Returning to a list must respect more recent focus');
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

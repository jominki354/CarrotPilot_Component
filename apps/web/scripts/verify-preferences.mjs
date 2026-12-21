import assert from 'node:assert/strict';

export async function verifyPreferences(browser, base) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 320, height: 710 } });
  page.setDefaultTimeout(5000);
  const requests = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  page.on('request', req => {
    if (req.url().startsWith('http') && new URL(req.url()).origin !== new URL(base).origin) requests.push(req.url());
  });
  try {
    const body = page.locator('.system-page');
    const routes = {
      general: '',
      vision: '',
      navigation: '/navigation',
      upload: '/diagnostics?focus=upload',
    };
    const tab = async id => {
      await page.goto(base + '#/system/web?tab=' + id);
      await page.waitForURL(url => url.hash === '#/system' + routes[id]);
      await body.waitFor();
      assert.ok(await body.evaluate(el => el.scrollWidth <= el.clientWidth + 1), id + ' at 320px');
    };
    const toggle = async name => {
      const control = body.getByRole('switch', { name, exact: true });
      await control.click();
      await body.locator('[role="switch"][aria-checked="true"][aria-label="' + name + '"]').waitFor();
    };
    const choose = async (name, choice) => {
      await body.getByRole('combobox', { name, exact: true }).click();
      await page.getByRole('option', { name: choice, exact: true }).click();
    };
    const deviceState = () => page.evaluate(() =>
      ['cw-web-device-v1', 'cw-web-IsMetric'].map(key => localStorage.getItem(key)));
    await page.goto(base + '#/system');
    await body.waitFor();
    const cards = body.locator('.system-grid > .system-card');
    await cards.last().waitFor();
    assert.deepEqual(await cards.evaluateAll(groups => groups.map(group => ({
      heading: group.getAttribute('aria-labelledby'),
      rows: Array.from(group.querySelectorAll('.system-row'), row => row.getAttribute('href') ?? 'vehicle'),
    }))), [
      { heading: 'system-maintain-title', rows: ['#/system/update', '#/system/models', '#/system/backup'] },
      { heading: 'system-support-title', rows: ['#/system/diagnostics', '#/system/terminal', '#/system/danger'] },
      { heading: 'system-setup-title', rows: ['vehicle', '#/system/device', '#/system/navigation'] },
    ]);
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 710 });
      const [maintenance, support, setup] = await cards.evaluateAll(groups =>
        groups.map(group => group.getBoundingClientRect().toJSON()));
      assert.ok(setup.top >= Math.max(maintenance.bottom, support.bottom), 'preferences last at ' + width);
    }
    const originalDevice = await deviceState();
    await page.evaluate(() => {
      localStorage.setItem('cw-web-preferences-v1', JSON.stringify({
        visionFullscreen: true, naviFullscreen: true, labEnabled: true, arEnabled: true, arDebug: true,
        volume: 0.375, startPage: 'tools',
      }));
      localStorage.setItem('cw-last-page-v1', 'logs');
    });
    await page.goto(base + '#/');
    await page.reload();
    await page.waitForURL(url => url.hash === '#/logs');
    for (const link of ['web', 'display', 'device?group=display']) {
      await page.goto(base + '#/system/' + link);
      await page.waitForURL(url => url.hash === '#/system');
      await body.waitFor();
      assert.equal(await body.locator('a[href="#/system/display"]').count(), 0);
      assert.equal(await body.getByRole('combobox', { name: 'Start page' }).count(), 0);
    }
    await page.goto(base + '#/system/device?group=navigation');
    await page.waitForURL(url => url.hash === '#/system/navigation');
    await page.goto(base + '#/system/update');
    await toggle('Automatic updates');
    await choose('Restart after update', 'In Park');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cw-web-preferences-v1')));
    for (const key of ['startPage', 'visionFullscreen', 'naviFullscreen', 'labEnabled', 'arEnabled', 'arDebug']) {
      assert.ok(!(key in saved), key);
    }
    assert.equal(saved.volume, 0.38);
    await tab('vision');
    await tab('navigation');
    await body.getByRole('combobox', { name: 'Map type' }).waitFor();
    assert.equal(await body.getByRole('switch').count(), 0);
    await choose('Map type', 'Satellite map');
    await choose('Map theme', 'Light');
    await tab('upload');
    const url = body.locator('input[type=url]');
    const original = await url.inputValue();
    await page.waitForFunction(() => {
      const field = document.querySelector('.upload-preferences input[type=url]')?.getBoundingClientRect();
      const bar = document.querySelector('.app-bottomnav')?.getBoundingClientRect();
      return field && bar && field.top >= 0 && field.bottom <= bar.top;
    });
    const check = async (value, result) => {
      await url.fill(value);
      await body.getByRole('button', { name: 'Simulate connection' }).click();
      await body.getByRole('status').filter({ hasText: result }).waitFor();
    };
    await check('ftp://demo.invalid', 'Enter an HTTP');
    await check('https://demo.invalid', 'connection failed');
    await check('https://demo.example/upload/', 'connection succeeded');
    await page.reload();
    await url.waitFor();
    assert.equal(await url.inputValue(), 'https://demo.example/upload');
    await check('', 'connection succeeded');
    assert.equal(await url.inputValue(), original);
    await tab('navigation');
    assert.match(await body.getByRole('combobox', { name: 'Map type' }).innerText(), /Satellite/);
    await tab('general');
    assert.equal(await body.getByRole('combobox', { name: 'Start page' }).count(), 0);
    assert.deepEqual(await deviceState(), originalDevice, 'web preferences must not write stock device settings');
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

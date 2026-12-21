import assert from 'node:assert/strict';

/** Exercise offline job snapshots and the actual maintenance activity feed in an isolated context. */
export async function verifyNotifications(browser, base) {
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 }, locale: 'ko-KR', reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.addInitScript(() => {
      localStorage.setItem('cw-locale', 'ko');
      const timers = new Set();
      const start = window.setInterval;
      const stop = window.clearInterval;
      window.setInterval = (callback, delay, ...args) => {
        const id = start(callback, delay, ...args);
        if (delay === 1000) timers.add(id);
        return id;
      };
      window.clearInterval = id => {
        timers.delete(id);
        stop(id);
      };
      window.notificationTimerCount = () => timers.size;
      const now = Math.floor(Date.now() / 1000);
      window.__CW_WEB_MOCK__ = {
        systemDelayMs: 0, failNotifications: true, failNotificationClear: true,
        notificationJobs: [
          { id: 'running', action: 'git_sync', status: 'running', created_at: now, progress: 42 },
          { id: 'failed', action: 'diagnostics', status: 'failed', created_at: now - 60,
            error: 'Diagnostic failure', error_detail: 'No response', log: '<b>device log</b>' + 'x'.repeat(200) },
        ],
      };
    });
    await page.goto(base + '#/system/update');
    const check = page.locator('.maintain-check');
    await check.waitFor();
    const bell = page.locator('.app-notifications');
    const dialog = page.locator('dialog.notification-center[open]');
    const notice = (id) => dialog.locator('[data-notice="' + id + '"]');
    const toggle = (id) => notice(id).locator('.notification-center__toggle');
    const clear = dialog.locator('.notification-center__clear');
    const confirm = dialog.locator('.cw-btn--danger');
    const timerCount = () => page.evaluate(() => window.notificationTimerCount());
    const baseline = await timerCount();
    const close = async () => {
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await page.locator('.app-notifications:focus').waitFor();
    };

    await bell.click();
    await dialog.getByRole('alert').waitFor();
    assert.equal(await timerCount(), baseline + 1);
    await close();
    assert.equal(await timerCount(), baseline, 'Closing notifications must stop the clock');
    await bell.click();
    await dialog.getByRole('alert').waitFor();
    await page.evaluate(() => { window.__CW_WEB_MOCK__.failNotifications = false; });
    await dialog.getByRole('button', { name: '다시 시도' }).click();
    assert.equal(await dialog.getByRole('progressbar').getAttribute('aria-valuenow'), '42');
    await toggle('job-failed').press('Enter');
    const result = notice('job-failed').locator('.notification-result__log');
    assert.match(await result.innerText(), /No response\s+<b>device log<\/b>/);
    assert.equal(await result.locator('b').count(), 0);
    assert.equal(await notice('job-failed').getAttribute('data-read'), 'true');
    assert.ok(await dialog.evaluate(el => [el, el.querySelector('.cw-dialog__body')].every(
      node => node.scrollWidth <= node.clientWidth + 1)), 'Narrow notification dialog must fit the viewport');
    await toggle('backup').press('Space');
    assert.equal(await toggle('job-failed').getAttribute('aria-expanded'), 'false');
    await clear.click();
    await dialog.locator('.notification-center__cancel:focus').waitFor();
    await confirm.click();
    await dialog.getByRole('alert').waitFor();
    assert.equal(await dialog.locator('.app-notification').count(), 3);
    await page.evaluate(() => { window.__CW_WEB_MOCK__.failNotificationClear = false; });
    await confirm.click();
    await notice('backup').waitFor({ state: 'detached' });
    assert.equal(await dialog.locator('.app-notification').count(), 1);
    assert.equal(await clear.count(), 0);
    await dialog.locator('.cw-dialog__foot button').click();
    await dialog.locator('.cw-dialog__head button:focus').waitFor();
    assert.equal(await notice('job-running').getAttribute('data-read'), 'true');
    await close();

    await page.evaluate(() => {
      const mock = window.__CW_WEB_MOCK__;
      mock.notificationJobs[0] = {
        ...mock.notificationJobs[0], status: 'done', progress: 100, result: { out: 'Finished sync' },
      };
    });
    await bell.click();
    await dialog.locator('[data-status="done"][data-read="false"]').waitFor();
    await toggle('job-running').click();
    assert.equal(await dialog.locator('.notification-result__log').innerText(), 'Finished sync');
    await clear.click();
    await confirm.click();
    await dialog.locator('.app-sheet-empty').waitFor();
    await close();
    const receipts = await page.evaluate(() => localStorage.getItem('cw-web-notifications-v2'));
    assert.doesNotMatch(receipts, /No response|device log|Finished sync/);

    await page.locator('.maintenance-tools a[href="#/system/update/git"]').click();
    await page.locator('.maintenance-simulation summary').click();
    await page.locator('.maintenance-simulation input[type="checkbox"]').check();
    await page.locator('.system-back').click();
    await check.click();
    const failed = page.locator('[data-job="check"][data-status="failed"]');
    await failed.waitFor();
    await bell.click();
    await dialog.locator('[data-notice^="job-system-activity-"][data-status="failed"]').waitFor();
    await close();
    await failed.getByRole('button', { name: '다시 시도', exact: true }).click();
    await page.locator('.maintain-install.cw-btn--primary').waitFor();
    await bell.click();
    await toggle('update').click();
    assert.match(await dialog.locator('.notification-result__changes').innerText(), /04c3bc808 → f10a7d209/);
    await close();
    await page.goto(base + '#/drive');
    await bell.click();
    await toggle('update').click();
    await notice('update').locator('.notification-result button').click();
    await page.waitForURL('**/#/system/update');
    await page.locator('.maintain-install').click();
    await page.locator('dialog[open] .cw-btn--danger').click();
    await page.locator('#maintenance-version').filter({ hasText: '현재 버전 v0.9.3' }).waitFor();
    await bell.click();
    assert.equal(await notice('update').count(), 0);
    const applied = dialog.locator('[data-notice^="job-system-activity-"][data-status="done"]').first();
    await applied.locator('.notification-center__toggle').click();
    assert.match(await applied.locator('.notification-result__log').innerText(), /04c3bc808 → f10a7d209\nf10a7d209 /);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

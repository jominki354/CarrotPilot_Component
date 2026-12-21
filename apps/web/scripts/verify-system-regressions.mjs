import assert from 'node:assert/strict';

/** Exercise the built mock without touching the system clipboard or any device. */
export async function verifySystemRegressions(browser, base) {
  const page = await browser.newPage({ viewport: { width: 320, height: 740 }, locale: 'ko-KR' });
  page.setDefaultTimeout(5000);
  try {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    });
    await page.goto(`${base}#/system`);
    const status = page.getByRole('button', { name: /소프트웨어.*주행 모델.*부팅 후 경과.*기기 정보/ });
    await status.waitFor();
    for (const width of [274, 320, 360, 390, 409, 502, 530]) {
      await page.setViewportSize({ width, height: 901 });
      const grid = await status.evaluate((element) => {
        const cells = [...element.querySelectorAll('.system-status-cell')];
        const values = cells.map((cell) => cell.querySelector('.system-status-value'));
        return {
          singleLine: values.every((el) => el.clientHeight <= parseFloat(getComputedStyle(el).lineHeight) + 1),
          columns: new Set(cells.map((cell) => cell.offsetTop)).size === 1,
          rows: new Set(values.map((el) => Math.round(el.getBoundingClientRect().right))).size === 1,
        };
      });
      assert.deepEqual(grid, { singleLine: true, columns: width >= 360, rows: width < 360 }, 'status ' + width);
    }
    await page.setViewportSize({ width: 320, height: 740 });
    const mobileLayout = await page.evaluate(() => {
      const values = [...document.querySelectorAll('.system-status-label, .system-status-value, .system-row--vehicle .system-row__side')];
      const vehicle = document.querySelector('.system-row--vehicle');
      return {
        allVisible: values.length === 7 && values.every((el) => el.scrollWidth <= el.clientWidth + 1 &&
          el.scrollHeight <= el.clientHeight + 1 && getComputedStyle(el).textOverflow !== 'ellipsis'),
        vehicleStacked: vehicle.querySelector('.system-row__side').getBoundingClientRect().top >=
          vehicle.querySelector('.system-row__copy').getBoundingClientRect().bottom,
      };
    });
    assert.ok(mobileLayout.allVisible && mobileLayout.vehicleStacked, 'status and vehicle values fit at 320px');
    await status.click();
    const dialog = page.locator('dialog[open]');
    const all = dialog.getByRole('button', { name: '전체 복사' });
    const manual = dialog.locator('textarea');
    const imei = dialog.locator('.system-device-info__row').filter({ hasText: 'IMEI' });
    const uptime = await status.locator('.system-status-value').last().innerText();
    assert.match(uptime, /^\d+시간 \d+분$/);
    assert.equal(await dialog.locator('details').count(), 0);
    const raw = await imei.locator('.system-device-info__val').innerText();
    const masked = `${raw.slice(0, 4)}••••••${raw.slice(-4)}`;
    await all.click();
    const summary = await manual.inputValue();
    assert.doesNotMatch(summary, /기기 세부 정보|모뎀 펌웨어|기기 온도|부팅 후 경과/);
    assert.ok(summary.includes(masked) && !summary.includes(raw), 'manual summary masks IMEI');
    assert.equal(await page.locator('.cw-toast:visible').count(), 0);
    await page.waitForFunction(() => {
      const field = document.querySelector('dialog[open] textarea');
      return field && document.activeElement === field && field.selectionStart === 0 &&
        field.selectionEnd === field.value.length;
    });
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async () => { throw new DOMException('Denied', 'NotAllowedError'); } },
      });
    });
    await imei.click();
    await page.waitForFunction((value) => document.querySelector('dialog[open] textarea')?.value === value, raw);
    assert.equal(await page.locator('.cw-toast:visible').count(), 0);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await status.click();
    await all.waitFor();
    assert.equal(await manual.count(), 0, 'raw copy field cleared on close');
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (text) => { window.copiedSummary = text; };
    });
    await all.click();
    await dialog.getByText('기기 정보를 복사했습니다.', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.copiedSummary), summary);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.system-status-value').first().innerText(), 'v0.9.2');
    assert.deepEqual(await page.locator('.system-card').evaluateAll(cards =>
      cards.map(card => card.querySelectorAll('.system-row').length)), [3, 2, 3]);
    await page.locator('a[href="#/system/update"]').first().click();
    await page.getByRole('button', { name: '업데이트 확인', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: '업데이트 설치' }).count(), 0);
    await page.locator('.system-back').click();
    await page.locator('a[href="#/system/update"]:focus').waitFor();
    await page.locator('a[href="#/system/diagnostics"]').click();
    const rows = page.locator('.system-row--button[aria-expanded]');
    const result = page.locator('.system-diagnostic-result');
    await rows.first().waitFor();
    assert.equal(await rows.count(), 7);
    assert.equal(await page.locator('.system-list a.system-row--link').count(), 4);
    assert.equal(await page.getByRole('link', { name: /OBD 진단기/ }).getAttribute('href'), '#/system/diagnostics/obd');
    for (const row of await rows.all()) {
      await row.click();
      await result.waitFor();
      assert.equal(await result.count(), 1);
      assert.equal(await row.getAttribute('aria-controls'), await result.getAttribute('id'));
      assert.ok((await result.locator('.cw-section-label').first().innerText()).trim());
    }
    const send = page.getByRole('button', { name: /tmux 전송/ });
    await send.click();
    assert.match(await result.innerText(), /전송하지 않았습니다/);
    assert.match(await result.locator('pre').innerText(), /git status/);
    const downloadReady = page.waitForEvent('download');
    await page.getByRole('button', { name: '진단 보고서 저장' }).click();
    const download = await downloadReady;
    assert.equal(download.suggestedFilename(), 'carrot-diagnostics-simulated.txt');
    const chunks = [];
    for await (const part of await download.createReadStream()) chunks.push(part);
    const report = Buffer.concat(chunks).toString('utf8');
    assert.match(report, /모의 진단 보고서/);
    assert.match(report, /소프트웨어: v0\.9\.2/);
    assert.match(report, /블루투스 리모컨: 연결 1대/);
    assert.ok(!report.includes(raw));
    assert.doesNotMatch(report, /IMEI|동글 ID|시리얼|로컬 IP|git status|carrot@device/);
    await send.click();
    await result.waitFor({ state: 'hidden' });
    await page.goto(`${base}#/terminal`);
    await page.getByRole('button', { name: '원격 지원 시작' }).click();
    await page.getByText(/모의 지원 세션입니다/).waitFor();
    assert.ok(await page.getByRole('button', { name: '세션 열기', exact: true }).isEnabled());
    assert.equal(await page.locator('.support-preview [name=pin]').count(), 0, 'guest input waits for an open session');
    assert.ok(await page.getByRole('button', { name: '진단 보고서 저장' }).isEnabled());
    await page.getByRole('button', { name: '6999 복구 주소 복사' }).click();
    assert.match(await page.locator('#copy-recovery-address textarea').inputValue(), /\.invalid:6999\//);
    await page.getByRole('button', { name: '지원 종료' }).click();
    await page.locator('.terminal-support').waitFor({ state: 'hidden' });
    await page.goto(`${base}#/system/danger`);
    await page.locator('.system-action-group').first().waitFor();
    assert.deepEqual(await page.locator('.system-action-group').evaluateAll((groups) =>
      groups.map((group) => group.querySelectorAll('button[aria-haspopup="dialog"]').length)), [2, 3, 3]);
    assert.ok(await page.locator('.system-back').evaluate((el) => el.getBoundingClientRect().height >= 44));
    for (const [title, impact] of [
      ['화면 녹화 전체 삭제', '대시캠 구간은 남습니다.'],
      ['주행 로그와 대시캠 전체 삭제', '화면 녹화는 남습니다.'],
    ]) {
      await page.getByRole('button', { name: `삭제 · ${title}`, exact: true }).click();
      assert.ok((await dialog.locator('.confirm-action__message').innerText()).includes(impact));
      assert.equal(await dialog.locator('.cw-btn--danger').innerText(), '삭제');
      await dialog.getByRole('button', { name: '취소' }).click();
      await dialog.waitFor({ state: 'hidden' });
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

    // A long localized title must leave both the warning and the actions reachable.
    await page.setViewportSize({ width: 274, height: 285 });
    for (const locale of ['en', 'ko', 'zh-Hans']) {
      await page.evaluate((value) => localStorage.setItem('cw-locale', value), locale);
      await page.reload();
      const actions = page.locator('.system-action-group').last().locator('button[aria-haspopup="dialog"]');
      await actions.first().waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'), locale);
      for (const action of await actions.all()) {
        await action.click();
        await dialog.waitFor();
        assert.ok(await dialog.evaluate((node) => {
          const box = node.getBoundingClientRect();
          const body = node.querySelector('.cw-dialog__body');
          const footer = node.querySelector('.cw-dialog__foot').getBoundingClientRect();
          return body.clientHeight >= 44 && footer.bottom <= box.bottom + 1 && box.bottom <= innerHeight &&
            node.scrollWidth <= node.clientWidth + 1 && document.activeElement === node.querySelector('.cw-dialog__foot button');
        }), `Confirmation clipped or missing cancel focus in ${locale}`);
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
      }
    }
  } finally {
    await page.close();
  }
}

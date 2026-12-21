import assert from 'node:assert/strict';

export async function verifyDiagnosticDepth(browser, base) {
  const page = await browser.newPage({ locale: 'ko-KR', viewport: { width: 320, height: 810 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const role = (kind, name, scope = page) => scope.getByRole(kind, { name, exact: true });
  const click = (name, scope) => role('button', name, scope).click();
  const choose = async (field, option) => {
    await role('combobox', field).click();
    await role('option', option).click();
  };
  const panel = page.locator('.system-diagnostic-result');
  const dialog = page.locator('dialog[open]');
  const row = (name) => page.locator('button.system-row', { hasText: name }).click();
  const fits = async () => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 &&
      [...document.querySelectorAll('.diag-depth, .bt-panel')].every((node) => node.scrollWidth <= node.clientWidth + 1)));
  };
  try {
    await page.goto(base + '#/system/diagnostics?focus=ssh-keys');
    await choose('GitHub 예시 계정', '-invalid-');
    await click('검사', panel);
    assert.match(await panel.innerText(), /형식이 올바르지/);
    await choose('GitHub 예시 계정', 'empty-demo');
    await click('검사', panel);
    assert.match(await panel.innerText(), /공개 키가 없습니다/);
    await choose('GitHub 예시 계정', 'garage-demo');
    await click('검사', panel);
    await click('변경', panel);
    await click('키 새로고침', panel);
    assert.equal(await panel.locator('li').count(), 2);
    await click('삭제 · garage-demo', panel);
    await click('삭제', dialog);
    await dialog.waitFor({ state: 'hidden' });
    assert.match(await panel.innerText(), /등록된 항목이 없습니다/);
    await row('Mapbox 토큰');
    const publicPanel = role('region', '공개 토큰');
    await choose('공개 토큰', '잘못된 형식');
    await click('검사', publicPanel);
    assert.match(await publicPanel.innerText(), /20자/);
    await choose('공개 토큰', '예시 B');
    await click('검사', publicPanel);
    await click('변경', publicPanel);
    assert.match(await publicPanel.innerText(), /pk.••••B/);
    await click('삭제 · 공개 토큰');
    await click('삭제', dialog);
    assert.equal(await page.locator('#mapbox-demo').getAttribute('aria-checked'), 'false');
    const secretPanel = role('region', '비밀 토큰');
    await click('검사', secretPanel);
    await click('등록', secretPanel);
    assert.match(await secretPanel.innerText(), /sk.••••A/);
    await fits();
    await row('시스템 콘솔');
    await choose('예시 명령', 'uptime');
    await click('결과 보기');
    assert.match(await panel.locator('pre').innerText(), /load average/);
    await click('기록 지우기');
    await panel.locator('pre').waitFor({ state: 'hidden' });
    await row('tmux 캡처');
    const file = page.waitForEvent('download');
    await role('link', '로그 저장').click();
    assert.equal((await file).suggestedFilename(), 'carrot-tmux-sample.txt');
    await row('tmux 전송');
    await click('모의 전송', panel);
    await click('모의 전송', dialog);
    await click('취소', panel);
    assert.match(await panel.innerText(), /취소했습니다/);
    await click('모의 전송', panel);
    await click('모의 전송', dialog);
    await panel.getByText(/모의 전송을 마쳤습니다/).waitFor();
    await row('시간 동기화');
    await click('모의 시간 동기화');
    assert.match(await panel.innerText(), /0초/);
    await row('기기 정보');
    await dialog.locator('.system-device-info__row').first().waitFor();
    assert.equal(await dialog.locator('details').count(), 0);
    assert.deepEqual(await dialog.locator('.system-device-info__title').allInnerTexts(), ['기기 식별', '소프트웨어', '네트워크']);
    await page.keyboard.press('Escape');
    const assistant = page.locator('a[href="#/system/diagnostics/assistant"]');
    assert.match(await assistant.innerText(), /연결 안 됨/);
    await assistant.click();
    await page.locator('#as-connect').waitFor();
    await page.locator('a.cw-page-back').click();
    await page.locator('a[href="#/system/diagnostics/assistant"]:focus').waitFor();
    await page.locator('a[href="#/system/diagnostics/obd"]').click();
    await page.getByText(/모의 동글을 선택한 뒤/).waitFor();
    await role('link', '블루투스 설정').click();
    await click('기기 검색');
    await click('페어링 · Mini Remote');
    await role('switch', '페어링 후 버튼 설정').click();
    await click('페어링', dialog);
    await role('dialog', 'Mini Remote').waitFor();
    await click('입력 시험', dialog);
    await click('키 등록', dialog);
    await choose('추가 버튼 · 짧게', '크루즈 간격');
    await click('저장', dialog);
    await click('입력 시험', dialog);
    await click('짧게', dialog);
    assert.match(await dialog.locator('output').innerText(), /추가 버튼 · 짧게 → 크루즈 간격/);
    await page.keyboard.press('Escape');
    await click('PIN 페어링 · ELM327 SPP');
    await choose('PIN', '0000');
    await click('페어링', dialog);
    assert.match(await dialog.innerText(), /일치하지/);
    await choose('PIN', '4152');
    await click('페어링', dialog);
    await click('사용 안 함 · ELM327 SPP');
    await click('OBD2 동글로 사용 · ELM327 BLE · FFF0');
    await role('link', 'OBD 진단기').click();
    await click('일시 정지');
    await choose('진단 항목', '셀');
    await choose('모듈', 'M32');
    assert.match(await page.locator('.obd-values').innerText(), /셀 192/);
    await choose('진단 항목', 'ECU 데이터');
    await choose('ECU', '7E0 · ECM');
    assert.match(await page.locator('.obd-values').innerText(), /780 rpm/);
    for (const name of ['OBD 표준', '고장 코드', '모듈 정보']) {
      await choose('진단 항목', name);
      await click('모의 조회');
      await page.locator('.obd-values').waitFor();
      await click('결과 지우기');
    }
    await choose('진단 항목', '연결');
    await fits();
    for (const lang of ['en', 'zh-Hans']) {
      await page.evaluate((language) => localStorage.setItem('cw-locale', language), lang);
      await page.setViewportSize({ width: 274, height: 714 });
      await page.reload();
      await page.locator('.obd-values').waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'), lang);
      await fits();
    }
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

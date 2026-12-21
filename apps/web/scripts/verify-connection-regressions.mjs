import assert from 'node:assert/strict';

export async function verifyConnections(browser, base) {
  const page = await browser.newPage({
    locale: 'ko-KR', viewport: { width: 488, height: 901 }, reducedMotion: 'reduce', hasTouch: true,
  });
  page.setDefaultTimeout(6500);
  const role = (role, name) => page.getByRole(role, { name, exact: true });
  const button = name => role('button', name);
  const choose = async (name, value) => {
    await role('combobox', name).click();
    await role('option', value).click();
  };
  const search = async (popup = false) => {
    const field = page.locator('.destination-search input');
    if (popup) {
      await field.fill('서');
      await field.press('Enter');
      await page.locator('.destination-search [role="alert"]').waitFor();
      await page.locator('.destination-search input:focus').waitFor();
      assert.equal(await page.locator('.destination-results').isVisible(), false);
    }
    await field.fill('서울역');
    await field.press('Enter');
    await page.locator('.destination-results h2:focus').waitFor();
    await page.keyboard.press('Tab');
    await page.locator('.destination-result:focus').waitFor();
    await page.keyboard.press('Enter');
    if (popup) await page.locator('dialog.destination-dialog[open]').waitFor({ state: 'hidden' });
    else await page.locator('.destination-current').getByText('서울역', { exact: true }).waitFor();
  };
  const back = page.locator('.destination-heading a');
  const navLink = page.locator('a.system-row[href="#/navigation?from=system"]');
  const mapbox = page.locator('#mapbox-demo');
  try {
    await page.goto(base + '#/drive');
    await page.locator('.drive-dock__btn--destination').click();
    await page.locator('dialog.destination-dialog[open]').waitFor();
    await search(true);
    await page.locator('.drive-dock__btn--destination:focus').waitFor();
    await page.waitForURL(base + '#/drive');
    await page.goto(base + '#/system/diagnostics');
    await navLink.click();
    await button('목적지 취소').click();
    assert.doesNotMatch(await page.locator('.destination-current').innerText(), /서울역/);
    await back.click();
    await page.waitForURL(base + '#/system/diagnostics');
    await page.goto(base + '#/system/diagnostics?focus=mapbox-token');
    await mapbox.click();
    await navLink.click();
    await page.locator('.destination-setup a').click();
    assert.equal(await mapbox.getAttribute('aria-checked'), 'false');
    await mapbox.click();
    await page.keyboard.press('Control+k');
    await page.locator('dialog[open] .cw-search-field__input').fill('블루투스');
    await page.locator('.palette-item').filter({ hasText: '블루투스 리모컨' }).first().click();
    await page.waitForURL(base + '#/system/diagnostics/bluetooth');

    for (const mode of ['주행 중', '크루즈 작동 중', '상태 미확인']) {
      await choose('모의 차량 상태', mode);
      assert.ok(await button('기기 검색').isDisabled());
      assert.ok(await role('switch', '블루투스').isDisabled());
    }
    await choose('모의 차량 상태', '정차 · 크루즈 해제');
    const editor = button('버튼 설정 · Yiser-J6');
    await editor.click();
    await role('switch', '두 번').click();
    await choose('위 · 두 번', '크루즈 간격');
    await button('저장').click();
    await button('입력 시험').click();
    await button('두 번').click();
    assert.match(await page.locator('.bt-test output').innerText(), /위 · 두 번 → 크루즈 간격/);
    await page.keyboard.press('Escape');
    await button('기기 검색').click();
    await button('페어링 · Mini Remote').click();
    await button('페어링').click();
    await button('자동 연결 등록').click();
    await page.reload();
    await button('자동 연결 해제').waitFor();
    await editor.click();
    assert.match(await role('combobox', '위 · 두 번').innerText(), /크루즈 간격/);
    await page.keyboard.press('Escape');
    await page.locator('.bt-page .cw-page-back').click();
    await page.locator('a[href="#/system/diagnostics/bluetooth"]').getByText('연결 2대').waitFor();

    await page.addInitScript(() => { window.__CW_WEB_MOCK__ = { externalNavigation: true }; });
    await page.goto(new URL('/navigation/', base).href);
    await search();
    assert.match(await page.locator('.destination-current').innerText(), /대기 중인 목적지/);
  } finally {
    await page.close();
  }
}

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const cars = JSON.parse(readFileSync(new URL('../src/entities/vehicle/cars.json', import.meta.url), 'utf8'));

export async function verifyVehicle(browser, base) {
  const page = await browser.newPage({ locale: 'ko-KR', viewport: { width: 320, height: 760 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const button = (name) => page.getByRole('button', { name, exact: true });
  const panel = page.locator('.device-panel');
  async function group(name) {
    await panel.getByRole('combobox', { name: '기기 설정 항목' }).click();
    await page.getByRole('option', { name, exact: true }).click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name);
  }
  try {
    await page.goto(base + '#/system/device');
    const groups = panel.getByRole('combobox', { name: '기기 설정 항목' });
    await groups.click();
    assert.deepEqual(await page.getByRole('option').allTextContents(),
      ['기기 정보', '네트워크', '주행 기능', '소프트웨어', '개발자']);
    await page.keyboard.press('Escape');
    assert.equal(await panel.getByRole('combobox', { name: '시작 화면' }).count(), 0);
    const browserPrefs = () => page.evaluate(() =>
      ['cw-web-preferences-v1', 'cw-web-prefs-v1'].map(key => localStorage.getItem(key)));
    const originalPrefs = await browserPrefs();
    await button('사용 안내서').click();
    const guide = page.locator('.device-guide');
    await guide.evaluate((img) => img.decode());
    await button('다음').click();
    await page.locator('img[src$="step1.png"]').evaluate((img) => img.decode());
    await button('이전').click();
    await page.keyboard.press('Escape');
    await group('네트워크');
    assert.equal(await panel.getByRole('switch', { disabled: true }).count(), 3);
    await panel.getByText('Carrot Lab').waitFor();
    await group('소프트웨어');
    await panel.getByText('현재 버전').waitFor();
    await group('개발자');
    const adb = panel.getByRole('switch', { name: 'ADB 사용' });
    await adb.click();
    await button('취소').click();
    assert.equal(await adb.getAttribute('aria-checked'), 'false');
    await adb.click();
    await button('적용').click();
    assert.equal(await adb.getAttribute('aria-checked'), 'true');
    await group('주행 기능');
    const units = panel.getByRole('switch', { name: '미터법 사용' });
    await units.click();
    const personality = panel.getByRole('combobox', { name: '주행 성향' });
    await personality.click();
    assert.deepEqual(await page.getByRole('option').allTextContents(), ['적극적', '표준', '여유롭게', '더 여유롭게']);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    assert.equal(await personality.innerText(), '표준');
    await personality.click();
    await page.getByRole('option', { name: '여유롭게', exact: true }).click();
    await page.reload();
    await group('주행 기능');
    assert.equal(await units.getAttribute('aria-checked'), 'false');
    await personality.getByText('여유롭게', { exact: true }).waitFor();
    assert.deepEqual(await browserPrefs(), originalPrefs, 'device options must not change browser preferences');
    await page.goto(base + '#/system');
    await page.locator('.system-row--vehicle').click();
    const picker = page.getByRole('dialog');
    const search = picker.getByPlaceholder('차량 이름 검색');
    await picker.locator('input[type="search"]:focus').waitFor();
    const field = picker.locator('.cw-search-field');
    assert.equal(await field.evaluate(el => getComputedStyle(el).outlineStyle), 'none', 'Pointer focus has no outer ring');
    await search.press('Tab');
    await page.keyboard.press('Shift+Tab');
    assert.ok(await field.evaluate(el => {
      const style = getComputedStyle(el);
      return el.contains(document.activeElement) && style.outlineStyle === 'solid' &&
        parseFloat(style.outlineOffset) === -parseFloat(style.outlineWidth);
    }), 'Keyboard focus thickens the field edge inward');
    await search.fill('nonexistent model');
    await picker.getByRole('status').waitFor();
    await search.fill('');
    assert.equal(
      await picker.locator('.app-sheet-option').count(),
      new Set(Object.keys(cars).map((name) => name.split(' ')[0])).size + 1,
    );
    await picker.getByRole('button', { name: /^Kia / }).click();
    await search.fill('EV6');
    const model = 'Kia EV6 (with HDA II) 2022–24';
    await button(model).click();
    await picker.getByText('KIA_EV6', { exact: true }).waitFor();
    await button('취소').click();
    await picker.locator('input[type="search"]:focus').waitFor();
    assert.equal(await search.inputValue(), 'EV6');
    assert.equal(await page.evaluate(() => localStorage.getItem('cw-web-vehicle-v1')), null);
    await button(model).click();
    await button('적용').click();
    await picker.getByRole('button', { name: '다시 시작', exact: true }).click();
    await page.reload();
    await page.locator('.system-row--vehicle').getByText(model, { exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

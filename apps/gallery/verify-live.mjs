#!/usr/bin/env node
// Standalone Chrome smoke against the gallery's generated files.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const web = createRequire(new URL('../web/package.json', import.meta.url));
const { chromium } = web('playwright-core');
const { preview } = await import(pathToFileURL(web.resolve('vite')));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
let server;
try {
  server = await preview({
    configFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), build: { outDir: 'site' },
    preview: { host: '127.0.0.1', port: 0, open: false }, appType: 'mpa',
  });
  const base = 'http://127.0.0.1:' + server.httpServer.address().port + '/apps/gallery/';
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', (response) => { if (response.status() >= 400) errors.push(response.url()); });
  await page.goto(base + 'catalog.html#solid');
  const demo = (slug) => page.locator('[data-live-demo="' + slug + '"]');
  const button = (slug, label) => demo(slug).getByRole('button', { name: label, exact: true });
  const links = await page.locator('#solid .live-example').evaluateAll((sections) =>
    sections.map((section) => [section.querySelector('a').href, section.querySelector('[data-live-demo]').dataset.liveDemo]));
  assert(links.length > 0);
  await page.waitForFunction(() => [...document.querySelectorAll('[data-live-demo]')].every((el) => el.childElementCount > 0));
  await page.addScriptTag({ path: web.resolve('axe-core/axe.min.js') });
  for (const [width, theme] of [[1280, 'dark'], [320, 'light']]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.allSettled(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished));
    });
    const overflow = await page.evaluate(() => [...document.querySelectorAll('[data-live-demo], html')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.dataset.liveDemo || 'page'));
    assert.deepEqual(overflow, [], 'Overflow at ' + width + ': ' + overflow);
    const issues = await page.evaluate(async () => (await window.axe.run('#solid')).violations
      .map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])]));
    assert.deepEqual(issues, []);
  }

  await button('button', '추가').click();
  await button('skip-link', '건너뛰기 링크에 포커스').click();
  await demo('skip-link').locator('a:focus').press('Enter');
  await demo('skip-link').locator('p:focus').waitFor();
  assert.equal(new URL(page.url()).hash, '#solid');
  assert.equal(await demo('button').locator('output').innerText(), '1개');
  await button('icon-button', '즐겨찾기').click();
  assert.equal(await button('icon-button', '즐겨찾기').getAttribute('aria-pressed'), 'true');
  const info = button('icon-button', '설정 코드');
  assert.equal(await info.getAttribute('aria-haspopup'), 'dialog');
  await info.press('Enter');
  await page.getByRole('dialog', { name: '설정 코드' }).waitFor();
  await page.keyboard.press('Escape');
  await demo('icon-button').locator('button[aria-haspopup="dialog"]:focus').waitFor();
  await demo('switch').getByRole('switch').click();
  assert.equal(await demo('switch').getByRole('switch').getAttribute('aria-checked'), 'false');
  const boxes = demo('checkbox').getByRole('checkbox');
  const master = boxes.first();
  assert(await master.evaluate((box) => box.indeterminate));
  await master.press('Space');
  assert(await boxes.evaluateAll((list) => list.every((box) => box.checked && !box.indeterminate)));
  await boxes.nth(1).press('Space');
  assert(await master.evaluate((box) => box.indeterminate));
  await demo('radio').getByRole('radio').first().press('ArrowRight');
  assert(await demo('radio').getByRole('radio').last().isChecked());
  for (const slug of ['segmented', 'sliding-indicator']) {
    await button(slug, '상세').click();
    assert.equal(await button(slug, '상세').getAttribute('aria-pressed'), 'true');
    await demo(slug).locator('.cw-indicator[data-ready="true"]').first().waitFor();
  }
  const inset = demo('segmented').getByRole('group', { name: '기간' });
  await inset.getByRole('button', { name: '이번 주' }).click();
  await inset.locator('.cw-indicator[data-ready="true"]').waitFor();
  assert(await inset.evaluate((group) => {
    const button = group.querySelector('[aria-pressed="true"]');
    const fill = getComputedStyle(group.querySelector('.cw-indicator'), '::before');
    const style = getComputedStyle(group);
    const touch = parseFloat(style.getPropertyValue('--cw-size-touch'));
    const border = parseFloat(style.getPropertyValue('--cw-segmented-border-width'));
    return button.textContent === '이번 주' && button.offsetHeight >= touch && button.offsetWidth >= touch &&
      group.offsetHeight === touch + 2 * border && fill.top === style.getPropertyValue('--cw-segmented-padding').trim() &&
      fill.borderRadius === style.getPropertyValue('--cw-segmented-item-radius').trim() && fill.boxShadow === 'none';
  }), 'Inset filter keeps its touch target while the selected fill is padded');
  await button('number-field', '밝기 높이기').click();
  assert.match(await demo('number-field').innerText(), /55/);
  await demo('search-field').getByRole('searchbox').fill('국도');
  assert.equal(await demo('search-field').locator('output').innerText(), '국도');
  await button('search-field', '검색어 지우기').click();
  const select = demo('select').getByRole('combobox');
  await select.press('Enter');
  await select.press('End');
  await page.waitForFunction(() => {
    const trigger = document.activeElement;
    const item = document.getElementById(trigger?.getAttribute('aria-activedescendant'));
    if (!item || item !== item.parentElement.lastElementChild) return false;
    const menu = item.parentElement;
    return item.offsetTop >= menu.scrollTop - 1 &&
      item.offsetTop + item.offsetHeight <= menu.scrollTop + menu.clientHeight + 1;
  });
  await select.press('Enter');
  assert.equal(await select.getAttribute('aria-activedescendant'), null);
  assert.equal(await select.innerText(), '교차로');
  const more = button('dropdown', '기록 더보기');
  const menu = demo('dropdown').getByRole('menu', { name: '기록 목록 작업' });
  const checkTime = menu.getByRole('menuitemcheckbox', { name: '촬영 시각 표시' });
  await more.scrollIntoViewIfNeeded();
  await more.press('ArrowUp');
  await menu.waitFor();
  assert.equal(await more.getAttribute('aria-controls'), await menu.getAttribute('id'));
  assert.equal(await menu.locator(':focus').innerText(), '기본 보기로 복원');
  await page.keyboard.press('Home');
  assert.equal(await menu.locator(':focus').innerText(), '순서 뒤집기');
  await page.keyboard.press('ArrowDown');
  assert(await checkTime.evaluate((el) => el === document.activeElement));
  await page.keyboard.press('Space');
  await menu.waitFor({ state: 'detached' });
  assert.equal(await demo('dropdown').locator('output').innerText(), '도심 09:00, 국도 10:00');
  assert(await more.evaluate((el) => el === document.activeElement));
  await more.press('Enter');
  assert.equal(await checkTime.getAttribute('aria-checked'), 'true');
  await page.keyboard.press('Escape');
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  assert(await more.evaluate((el) => el === document.activeElement));
  const opener = button('dialog', '대화상자 열기');
  await opener.click();
  await demo('dialog').getByRole('dialog').waitFor();
  const road = demo('dialog').getByRole('combobox');
  await road.press('ArrowDown');
  await demo('dialog').getByRole('listbox').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await road.getAttribute('aria-expanded'), 'false');
  assert(await road.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Escape');
  await demo('dialog').getByRole('dialog').waitFor({ state: 'hidden' });
  assert(await opener.evaluate((el) => document.activeElement === el));
  await button('badge', '저장').click();
  assert.match(await demo('badge').innerText(), /저장됨/);
  assert.equal(await demo('spinner').locator('.cw-spinner').evaluate((el) => getComputedStyle(el).animationName), 'none');
  const skeleton = demo('skeleton');
  const lines = skeleton.locator('[aria-busy="true"] .cw-skeleton[aria-hidden="true"] .cw-skeleton__fill');
  assert.equal(await lines.count(), 2);
  assert.equal(await lines.first().evaluate(el => getComputedStyle(el, '::after').animationName), 'none');
  await button('skeleton', '완료').press('Enter');
  await skeleton.locator('[aria-busy="false"]').waitFor();
  assert.equal(await skeleton.locator('.cw-skeleton').count(), 0);
  await button('skeleton', '다시 시작').click();
  await lines.first().waitFor();
  await button('spinner', '완료').click();
  assert.equal(await demo('spinner').getByRole('status').innerText(), '완료');
  await button('toast', '저장 알림 보기').click();
  await demo('toast').getByRole('status').waitFor();
  await demo('tabs').getByRole('tab').first().press('ArrowRight');
  assert.match(await demo('tabs').getByRole('tabpanel').innerText(), /상세 정보/);
  const media = demo('media-controls');
  const seek = media.getByRole('slider', { name: '재생 위치' });
  await seek.press('ArrowRight');
  assert.equal(await seek.inputValue(), '1');
  assert.equal(await seek.getAttribute('aria-valuetext'), '전체 90초 중 1초');
  await seek.press('End');
  assert.equal(await seek.inputValue(), '90');
  assert.match(await media.locator('.cw-media-controls__time').innerText(), /1:30\s*\/\s*1:30/);
  await button('media-controls', '재생').press('Space');
  await button('media-controls', '일시정지').waitFor();
  await page.waitForFunction(() => {
    const value = document.querySelector('[data-live-demo="media-controls"] input[type="range"]').valueAsNumber;
    return value > 0 && value < 90;
  });
  await button('media-controls', '일시정지').press('Enter');
  await button('media-controls', '재생').waitFor();
  await seek.press('Home');
  assert.equal(await seek.inputValue(), '0');
  assert.match(await media.locator('.cw-media-controls__time').innerText(), /0:00\s*\/\s*1:30/);
  await button('progress', '다음 단계').click();
  assert.equal(await demo('progress').getByRole('progressbar').getAttribute('aria-valuenow'), '50');
  const verifyLoading = async (selector) => {
    const board = page.locator(selector);
    await board.getByRole('status').waitFor();
    assert.equal(await board.locator('[aria-busy="true"] [role="status"]').count(), 0);
    assert.equal(await board.locator('[aria-busy="true"] [data-loading-sample][aria-hidden="true"]').count(), 1);
    const fills = board.locator('.cw-skeleton[aria-hidden="true"] .cw-skeleton__fill');
    await fills.first().waitFor();
    assert(await fills.evaluateAll((nodes) =>
      nodes.length > 1 && nodes.every(el => getComputedStyle(el, '::after').animationName === 'none')));
  };
  await page.locator('#tab-extended').click();
  const paletteInput = page.locator('[data-cmdp-input]');
  const paletteMatches = page.locator('.cmdp__item:visible');
  assert.equal(await paletteMatches.count(), 0);
  await paletteInput.fill('로그');
  assert.equal(await paletteMatches.count(), 1);
  await paletteInput.press('ArrowDown');
  assert(await paletteMatches.evaluate(el => el === document.activeElement && el.tagName === 'BUTTON'));
  await page.keyboard.press('Escape');
  assert(await paletteInput.evaluate(el => el === document.activeElement && el.value === ''));
  await paletteInput.fill('   ');
  assert.equal(await page.locator('.cmdp__list:visible, .cmdp__foot:visible').count(), 0);
  await paletteInput.fill('');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Extended board overflow');
  await verifyLoading('.loading-screen');
  await page.goto(base + 'templates/loading.html');
  await verifyLoading('.loading-demo-board');

  await page.goto(base + 'components/index.html');
  assert(await page.evaluate(async () => {
    await document.fonts.ready;
    const topbar = document.querySelector('.docs-topbar');
    const menu = topbar.querySelector('[data-mobile-nav-open]').getBoundingClientRect();
    const theme = topbar.querySelector('[data-theme-toggle]').getBoundingClientRect();
    return document.documentElement.scrollWidth <= innerWidth + 1 && menu.bottom > theme.top && theme.bottom > menu.top;
  }), 'Components directory or toolbar overflow at 320px');

  const manifest = JSON.parse(await readFile(new URL('../../packages/tokens/dist/tokens.manifest.json', import.meta.url)));
  const { primitive, semantic, component, componentFiles } = manifest.counts;
  await page.goto(base + 'foundations/tokens.html#token-directory');
  const directory = page.locator('[data-token-directory]');
  const search = directory.getByRole('searchbox');
  const matches = directory.locator('dl > div:not([hidden])');
  assert.equal(await matches.count(), primitive + semantic + component);
  assert.equal(await directory.locator('details').count(), componentFiles + 2);
  const key = '--cw-fg-muted';
  for (const query of ['fg.muted', key]) {
    await search.fill(query);
    await directory.locator('dt code').getByText(key, { exact: true }).waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  await search.fill('missing-token-for-test');
  assert.equal(await matches.count(), 0);
  await search.press('Escape');
  assert.equal(await matches.count(), primitive + semantic + component);
  assert.equal(await directory.locator('details[open]').count(), 0);

  for (const [url, slug] of links) {
    await page.goto(url);
    await demo(slug).locator(':scope > *').first().waitFor({ state: 'attached' });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), url);
    assert(await page.evaluate(() => {
      const title = document.getElementById(location.hash.slice(1));
      return title && title.getBoundingClientRect().top >= document.querySelector('.docs-topbar').getBoundingClientRect().bottom;
    }), 'Example heading obscured on ' + url);
    // Focusing the separate drilldown example scrolls away from the anchor.
    if (slug === 'sliding-indicator') {
      const opener = page.locator('[data-drill-open="true"]');
      await opener.press('Enter');
      assert(await page.locator('[data-drill-open="false"]').evaluate((el) => el === document.activeElement));
      await page.keyboard.press('Enter');
      assert(await opener.evaluate((el) => el === document.activeElement));
    }
  }
  assert.deepEqual(errors, []);
  console.log('gallery smoke ok: ' + links.length + ' mounted examples and linked docs, interactions, 320/1280px, axe × 2');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
  await server?.close();
}

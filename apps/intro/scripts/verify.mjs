#!/usr/bin/env node
// End-to-end verification for the first-install intro template.
// Runs against the production build by default:
//   node scripts/verify.mjs
// Override the URL with INTRO_URL and screenshots dir with INTRO_SHOTS.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const BASE = process.env.INTRO_URL || 'http://127.0.0.1:4173/apps/intro/dist/';
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SHOTS = process.env.INTRO_SHOTS || path.join(tmpdir(), 'opencode', 'intro_shots');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const makers = JSON.parse(readFileSync(path.join(HERE, '../src/entities/car-catalog/makers.json'), 'utf8'));
const makerCount = Object.keys(makers).length;
const AXE_SOURCE = readFileSync(path.join(HERE, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const TMP = path.join(tmpdir(), 'opencode', 'intro-verify-fixtures');

mkdirSync(SHOTS, { recursive: true });
mkdirSync(TMP, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
let failures = 0;
const summary = [];

function check(name, ok, detail = '') {
  if (ok) {
    console.log(`  ok   ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
  return ok;
}

function section(title) {
  console.log(`\n## ${title}`);
  summary.push(title);
}

function track(page) {
  const state = { errors: [], pageErrors: [], badResponses: [] };
  page.on('console', (message) => {
    if (message.type() === 'error') state.errors.push(message.text().slice(0, 300));
  });
  page.on('pageerror', (error) => state.pageErrors.push(String(error.message).slice(0, 300)));
  page.on('response', (response) => {
    if (response.status() >= 400) state.badResponses.push(`${response.status()} ${response.url()}`);
  });
  return state;
}

async function shot(page, name) {
  // Settle the step entrance animation so screenshots show the final state.
  await page.waitForTimeout(380);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false });
}

async function waitHash(page, expected) {
  await page.waitForFunction((value) => window.location.hash === value, expected, { timeout: 5000 });
}

async function waitHashStarts(page, prefix) {
  await page.waitForFunction((value) => window.location.hash.startsWith(value), prefix, { timeout: 5000 });
}

async function text(page, selector) {
  return (await page.locator(selector).first().textContent())?.trim() ?? '';
}

async function noHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    docSw: document.documentElement.scrollWidth,
    docCw: document.documentElement.clientWidth,
    bodySw: document.body.scrollWidth,
    bodyCw: document.body.clientWidth,
  }));
  const ok = metrics.docSw <= metrics.docCw + 1 && metrics.bodySw <= metrics.bodyCw + 1;
  check(`no horizontal overflow: ${label}`, ok, JSON.stringify(metrics));
  return ok;
}

async function smallTargets(page, label) {
  const small = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('button, input, a')) {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (rect.width === 0 || rect.height === 0 || style.visibility === 'hidden') continue;
      if (rect.height < 44 - 0.5 || rect.width < 24 - 0.5) {
        out.push(`${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24)}" ${Math.round(rect.width)}x${Math.round(rect.height)}`);
      }
    }
    return out;
  });
  check(`touch targets >= 44px high / 24px wide: ${label}`, small.length === 0, small.slice(0, 5).join('; '));
}

async function axeScan(page, label) {
  // Let the step entrance animation finish before measuring colors.
  await page.waitForTimeout(450);
  if (!(await page.evaluate(() => Boolean(window.axe)))) {
    await page.addScriptTag({ content: AXE_SOURCE });
  }
  const result = await page.evaluate(async () => {
    const report = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return {
      violations: report.violations.map((item) => ({
        id: item.id,
        impact: item.impact,
        help: item.help,
        nodes: item.nodes.slice(0, 3).map((node) => node.target.join(' ')),
      })),
      incomplete: report.incomplete.length,
    };
  });
  check(`axe violations = 0: ${label}`, result.violations.length === 0, JSON.stringify(result.violations).slice(0, 500));
  return result;
}

const newContext = (options) => browser.newContext({
  viewport: { width: 1440, height: 900 },
  colorScheme: 'dark',
  locale: 'ko-KR',
  ...options,
});

async function gotoIntro(page, hash = '#/intro') {
  await page.goto(`${BASE}${hash}`, { waitUntil: 'load' });
  await page.waitForSelector('h1', { timeout: 8000 });
}

async function clickLanguage(page, name) {
  await page.locator('.intro-lang', { hasText: name }).first().click();
  await waitHash(page, '#/intro/car');
  await page.waitForSelector('.intro-row', { timeout: 5000 });
}

// ────────────────────────────────────────────────────────────────────────
section('1. HKG full flow, edit from review, apply, completion guard (ko, dark, desktop)');
{
  const context = await newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', locale: 'ko-KR' });
  const page = await context.newPage();
  const logs = track(page);

  await page.goto(BASE, { waitUntil: 'load' });
  await waitHash(page, '#/intro');
  await page.waitForSelector('h1');
  check('"/" gate lands on #/intro', page.url().endsWith('#/intro'));
  check('welcome title (ko)', (await text(page, 'h1')) === '어서 오세요.');
  check('<html lang> is ko', (await page.evaluate(() => document.documentElement.lang)) === 'ko');
  check('document.title has step + app', (await page.title()).includes('어서 오세요') && (await page.title()).includes('Carrot Pilot'));
  check('progress is 1 / 6', (await text(page, '.intro-progress')) === '1 / 6');
  check('detected language is highlighted', await page.locator('.intro-lang.is-active', { hasText: '한국어' }).isVisible());
  check('initial paint does not force heading focus', (await page.evaluate(() => document.activeElement?.tagName)) !== 'H1');
  await shot(page, '01-welcome-ko-dark-1440');

  // Theme toggle round-trip.
  await page.locator('.intro-theme-toggle').click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  check('theme toggle switches to light and persists', (await page.evaluate(() => localStorage.getItem('cw-theme'))) === 'light');
  await shot(page, '02-welcome-ko-light-1440');
  await page.locator('.intro-theme-toggle').click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');

  // Selecting a language only changes the selection; Next advances.
  await page.locator('.intro-lang', { hasText: 'English' }).first().click();
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  check('selecting a language switches UI without leaving the step', page.url().endsWith('#/intro') && (await text(page, 'h1')) === 'Welcome.');
  await page.locator('.intro-lang', { hasText: '한국어' }).first().click();
  await page.waitForFunction(() => document.documentElement.lang === 'ko');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === '어서 오세요.');
  check('next is enabled with the detected language selected', await page.locator('.intro-actions .cw-btn--primary').isEnabled());
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/car');
  await page.waitForSelector('.intro-row');
  check('car step title', (await text(page, 'h1')) === '차량 선택');
  check('progress is 2 / 6', (await text(page, '.intro-progress')) === '2 / 6');
  check('all synced makers listed', (await page.locator('.intro-row').count()) === makerCount);
  check('step change focuses heading', (await page.evaluate(() => document.activeElement?.tagName)) === 'H1');
  const carSearchTop = (await page.locator('.intro-search').boundingBox())?.y ?? 0;
  const carNextTop = (await page.locator('.intro-actions .cw-btn--primary').boundingBox())?.y ?? 0;
  await shot(page, '03-car-ko-dark-1440');

  // Search across makers/models. The fixed results area must keep the step still.
  const search = page.locator('.intro-search .cw-search-field__input');
  await search.fill('hyundai');
  await page.waitForFunction((count) => document.querySelectorAll('.intro-row').length === count, makers.Hyundai.length);
  check('search shows all Hyundai variants', await page.locator('.intro-row').count() === makers.Hyundai.length);
  await search.fill('sonata 2020-23');
  await page.waitForSelector('.intro-row');
  check('search finds one Sonata', (await page.locator('.intro-row').count()) === 1);
  const rowText = await text(page, '.intro-row');
  check('search row shows model + maker', rowText.includes('Sonata 2020-23') && rowText.includes('Hyundai'), rowText);
  check('aria-live result count', (await text(page, '.intro-car__results [role=status]')).includes('검색 결과 1개'));
  check('car step stays still while searching', Math.abs(((await page.locator('.intro-search').boundingBox())?.y ?? 0) - carSearchTop) < 1 && Math.abs(((await page.locator('.intro-actions .cw-btn--primary').boundingBox())?.y ?? 0) - carNextTop) < 1);
  await search.fill('zzzz');
  await page.waitForSelector('.intro-empty');
  check('empty search result keeps the fixed area', Math.abs(((await page.locator('.intro-search').boundingBox())?.y ?? 0) - carSearchTop) < 1 && (await text(page, '.intro-empty')) === '검색 결과가 없습니다.');
  await shot(page, '04-car-search-ko-dark-1440');
  await page.locator('.intro-search .cw-search-field__clear').click();
  check('clear button returns focus to search', await search.evaluate((el) => el === document.activeElement && !el.value));
  check('clearing search returns maker list', (await page.locator('.intro-row').count()) === makerCount);

  await page.locator('.intro-row', { hasText: 'Hyundai' }).first().click();
  await waitHash(page, '#/intro/car?maker=Hyundai');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Hyundai');
  check('maker view heading is maker', (await text(page, 'h1')) === 'Hyundai');
  check('all synced Hyundai models listed', (await page.locator('.intro-row').count()) === makers.Hyundai.length);
  check('drilling into a maker does not shift the step', Math.abs(((await page.locator('.intro-search').boundingBox())?.y ?? 0) - carSearchTop) < 1 && Math.abs(((await page.locator('.intro-actions .cw-btn--primary').boundingBox())?.y ?? 0) - carNextTop) < 1);
  check('maker view back label', (await text(page, '.intro-back')).includes('전체 제조사'));
  await shot(page, '05-models-ko-dark-1440');
  await page.locator('.intro-back').click();
  await waitHash(page, '#/intro/car');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === '차량 선택');

  await page.locator('.intro-row', { hasText: 'Hyundai' }).first().click();
  await waitHash(page, '#/intro/car?maker=Hyundai');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Hyundai');
  check('next is disabled before a car is selected', await page.locator('.intro-actions .cw-btn--primary').isDisabled());
  await page.locator('.intro-row', { hasText: 'Sonata 2020-23' }).first().click();
  check('selecting a model stays on the step with the row marked', page.url().endsWith('#/intro/car?maker=Hyundai') && await page.locator('.intro-row.is-active', { hasText: 'Sonata 2020-23' }).isVisible());
  check('next is enabled after a model is selected', await page.locator('.intro-actions .cw-btn--primary').isEnabled());
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/hda');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'HDA 종류');
  check('HKG shows HDA step', true);
  check('progress is 3 / 6', (await text(page, '.intro-progress')) === '3 / 6');
  check('HDA lead includes selected car', (await text(page, '.intro-lead')).includes('Hyundai Sonata 2020-23'));
  await shot(page, '06-hda-ko-dark-1440');
  check('HDA next is disabled until an option is selected', await page.locator('.intro-actions .cw-btn--primary').isDisabled());
  await page.locator('.intro-option', { hasText: 'HDA2' }).click();
  check('selecting HDA stays on the step', page.url().endsWith('#/intro/hda') && await page.locator('.intro-option.is-active', { hasText: 'HDA2' }).isVisible());
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/control');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === '주행 제어 방식');
  check('progress is 4 / 6', (await text(page, '.intro-progress')) === '4 / 6');
  check('3 driving control options', (await page.locator('.intro-option').count()) === 3);
  await shot(page, '07-control-ko-dark-1440');
  check('control next is disabled until an option is selected', await page.locator('.intro-actions .cw-btn--primary').isDisabled());
  await page.locator('.intro-option', { hasText: '카메라 롱컨' }).click();
  check('selecting control stays on the step', page.url().endsWith('#/intro/control'));
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/legal');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === '법적 고지');
  check('progress is 5 / 6', (await text(page, '.intro-progress')) === '5 / 6');
  check('3 legal paragraphs', (await page.locator('.intro-legal p').count()) === 3);
  check('legal copy starts with amended act', (await text(page, '.intro-legal p')).startsWith('대한민국 자동차관리법'));
  await shot(page, '08-legal-ko-dark-1440');
  await page.getByRole('button', { name: '확인했습니다' }).click();
  await waitHash(page, '#/intro/review');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === '설정 확인');
  check('progress is 6 / 6', (await text(page, '.intro-progress')) === '6 / 6');
  const rowPairs = await page.locator('.intro-summary__row').evaluateAll((rows) => rows.map((row) => [
    row.querySelector('.intro-summary__label')?.textContent?.trim(),
    row.querySelector('.intro-summary__text')?.textContent?.trim(),
  ]));
  check('summary lists four rows', JSON.stringify(rowPairs) === JSON.stringify([
    ['언어', '한국어'], ['차량', 'Hyundai Sonata 2020-23'], ['HDA', 'HDA2'], ['주행 제어', '카메라 롱컨'],
  ]), JSON.stringify(rowPairs));
  const deviceBefore = await page.evaluate(() => ({ ...window.__CW_INTRO_DEVICE__ }));
  check('nothing written before final apply', Object.keys(deviceBefore).length === 0, JSON.stringify(deviceBefore));
  for (const [label] of rowPairs) {
    check(`review action identifies ${label}`, await page.getByRole('button', { name: `${label} 변경`, exact: true }).count() === 1);
  }
  await shot(page, '09-review-ko-dark-1440');

  // Cancelled edits must not silently change the final preset.
  await page.locator('.intro-summary__row', { hasText: '주행 제어' }).locator('.intro-link').click();
  await waitHash(page, '#/intro/control?edit=1');
  await page.locator('.intro-option', { hasText: '순정' }).click();
  await page.locator('.intro-back').click();
  await waitHash(page, '#/intro/review');
  check('back discards unconfirmed preset', (await text(page, '.intro-summary')).includes('카메라 롱컨'));

  // Edit mode: changes return straight to review.
  await page.locator('.intro-summary__row', { hasText: 'HDA' }).locator('.intro-link').click();
  await waitHash(page, '#/intro/hda?edit=1');
  check('edit mode keeps HDA2 highlighted', await page.locator('.intro-option.is-active', { hasText: 'HDA2' }).isVisible());
  await page.locator('.intro-option', { hasText: 'HDA1' }).click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/review');
  check('edit HDA returns to review with HDA1', (await text(page, '.intro-summary__row:has-text("HDA") .intro-summary__text')) === 'HDA1');

  await page.locator('.intro-summary__row', { hasText: '주행 제어' }).locator('.intro-link').click();
  await waitHash(page, '#/intro/control?edit=1');
  await page.locator('.intro-option', { hasText: '순정' }).click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/review');
  check('edit control returns to review with stock', (await text(page, '.intro-summary__row:has-text("주행 제어") .intro-summary__text')) === '순정');

  await page.locator('.intro-summary__row', { hasText: '차량' }).locator('.intro-link').click();
  await waitHash(page, '#/intro/car?maker=Hyundai&edit=1');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Hyundai');
  await page.locator('.intro-row', { hasText: 'Ioniq 5 (without HDA II) 2022-24' }).first().click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/review');
  check('edit car returns to review with Ioniq 5', (await text(page, '.intro-summary__row:has-text("차량") .intro-summary__text')) === 'Hyundai Ioniq 5 (without HDA II) 2022-24');

  await page.locator('.intro-summary__row', { hasText: '언어' }).locator('.intro-link').click();
  await waitHash(page, '#/intro?edit=1');
  await page.locator('.intro-lang', { hasText: '한국어' }).first().click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/review');

  await page.getByRole('button', { name: '설정 적용하고 시작' }).click();
  await waitHash(page, '#/drive');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === '설정을 마쳤습니다.');
  check('apply lands on /drive placeholder', (await text(page, 'h1')) === '설정을 마쳤습니다.');
  const deviceAfter = await page.evaluate(() => ({ ...window.__CW_INTRO_DEVICE__ }));
  check('preset stock + car + HDA written', JSON.stringify({
    preset: deviceAfter.IntroPreset,
    cameraScc: deviceAfter.HyundaiCameraSCC,
    speedFromPcm: deviceAfter.SpeedFromPCM,
    corner: deviceAfter.EnableCornerRadar,
    acc: deviceAfter.AutoCruiseControl,
    car: deviceAfter.CarSelected3,
    hda: deviceAfter.CanfdHDA2,
  }) === JSON.stringify({
    preset: 'stock', cameraScc: 0, speedFromPcm: 2, corner: 0, acc: 0, car: 'Hyundai Ioniq 5 (without HDA II) 2022-24', hda: 0,
  }), JSON.stringify(deviceAfter));
  const driveRows = await page.locator('.intro-summary__row').evaluateAll((rows) => rows.map((row) => [
    row.querySelector('.intro-summary__label')?.textContent?.trim(),
    row.querySelector('.intro-summary__text')?.textContent?.trim(),
  ]));
  check('drive placeholder shows applied summary', JSON.stringify(driveRows) === JSON.stringify([
    ['언어', '한국어'], ['차량', 'Hyundai Ioniq 5 (without HDA II) 2022-24'], ['HDA', 'HDA1'], ['주행 제어', '순정'],
  ]), JSON.stringify(driveRows));
  check('completion stored', await page.evaluate(() => Boolean(localStorage.getItem('cw-intro-demo-v1'))));
  await shot(page, '10-drive-ko-dark-1440');

  // Completion guard: reload "/" and direct /intro both end at /drive.
  await page.goto(BASE, { waitUntil: 'load' });
  await waitHash(page, '#/drive');
  check('completed device: "/" goes to /drive', page.url().endsWith('#/drive'));
  await page.goto(`${BASE}#/intro`, { waitUntil: 'load' });
  await waitHash(page, '#/drive');
  check('completed device: /intro redirects to /drive', page.url().endsWith('#/drive'));
  // Preview still opens the intro.
  await page.goto(`${BASE}#/intro?preview=1`, { waitUntil: 'load' });
  await page.waitForSelector('h1');
  check('preview bypasses completion guard', (await text(page, 'h1')) === '어서 오세요.');
  check('preview marker visible', await page.locator('.intro-preview').isVisible());

  // Replay from the placeholder clears completion and returns to step 1.
  await page.goto(`${BASE}#/drive`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === '설정을 마쳤습니다.');
  await page.getByRole('button', { name: '인트로 다시 보기' }).click();
  await waitHash(page, '#/intro');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === '어서 오세요.');
  check('replay clears completion', await page.evaluate(() => !localStorage.getItem('cw-intro-demo-v1')));

  check('no console errors', logs.errors.length === 0, logs.errors.join(' | '));
  check('no page errors', logs.pageErrors.length === 0, logs.pageErrors.join(' | '));
  check('no failed requests', logs.badResponses.length === 0, logs.badResponses.join(' | '));
  await context.close();
}

// ────────────────────────────────────────────────────────────────────────
section('2. Non-HKG flow skips HDA (en, light, 1024x768) + keyboard start');
{
  const context = await newContext({ viewport: { width: 1024, height: 768 }, colorScheme: 'light', locale: 'en-US' });
  const page = await context.newPage();
  const logs = track(page);
  await gotoIntro(page);
  check('welcome title (en)', (await text(page, 'h1')) === 'Welcome.');
  check('<html lang> is en', (await page.evaluate(() => document.documentElement.lang)) === 'en');
  check('system light theme applied', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light');
  check('progress is 1 / 6', (await text(page, '.intro-progress')) === '1 / 6');
  await shot(page, '11-welcome-en-light-1024');

  const introUrl = page.url();
  await page.keyboard.press('Tab');
  check('skip link is first in the keyboard order', await page.locator('.cw-skip-link:focus').count() === 1);
  await page.keyboard.press('Enter');
  check('skip preserves the current step', page.url() === introUrl && await page.locator('#intro-main:focus').count() === 1);
  check('step count is announced', await page.getByRole('progressbar', { name: 'Step 1 of 6' }).count() === 1);

  // Keyboard: choose English with Enter, then activate Next with Enter.
  await page.locator('.intro-lang', { hasText: 'English' }).first().focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  check('keyboard selection updates language without navigating', page.url().endsWith('#/intro'));
  const nextButton = page.locator('.intro-actions .cw-btn--primary');
  await nextButton.focus();
  await page.keyboard.press('Enter');
  await waitHash(page, '#/intro/car');
  await page.waitForSelector('.intro-row');
  const tesla = page.locator('.intro-row', { hasText: 'Tesla' }).first();
  await tesla.press('Enter');
  await waitHash(page, '#/intro/car?maker=Tesla');
  check('maker drill-down focuses its heading', await page.locator('h1').evaluate((el) => document.activeElement === el));
  await page.locator('.intro-back').press('Enter');
  await waitHash(page, '#/intro/car');
  check('return to makers focuses the heading', await page.locator('h1').evaluate((el) => document.activeElement === el));
  await tesla.press('Enter');
  await waitHash(page, '#/intro/car?maker=Tesla');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Tesla');
  await page.locator('.intro-row', { hasText: 'Model 3 (with HW3) 2019-23' }).first().click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/control');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Driving control');
  check('non-HKG skips HDA and shortens progress to 3 / 5', (await text(page, '.intro-progress')) === '3 / 5');
  await shot(page, '12-control-en-light-1024');
  await page.locator('.intro-option', { hasText: 'Radar long' }).click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/legal');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Legal notice');
  check('progress is 4 / 5', (await text(page, '.intro-progress')) === '4 / 5');
  await page.getByRole('button', { name: 'I understand' }).click();
  await waitHash(page, '#/intro/review');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Review your setup');
  check('progress is 5 / 5', (await text(page, '.intro-progress')) === '5 / 5');
  const rows = await page.locator('.intro-summary__row').evaluateAll((items) => items.map((row) => row.querySelector('.intro-summary__label')?.textContent?.trim()));
  check('no HDA row for non-HKG', JSON.stringify(rows) === JSON.stringify(['Language', 'Car', 'Driving control']), JSON.stringify(rows));
  await shot(page, '13-review-en-light-1024');
  await page.getByRole('button', { name: 'Apply and start' }).click();
  await waitHash(page, '#/drive');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Setup complete.');
  const device = await page.evaluate(() => ({ ...window.__CW_INTRO_DEVICE__ }));
  check('non-HKG apply writes car + preset without HDA', device.CarSelected3 === 'Tesla Model 3 (with HW3) 2019-23' && device.IntroPreset === 'radar_long' && device.EnableCornerRadar === 1 && !('CanfdHDA2' in device), JSON.stringify(device));
  check('no console/page errors', logs.errors.length === 0 && logs.pageErrors.length === 0 && logs.badResponses.length === 0, [...logs.errors, ...logs.pageErrors, ...logs.badResponses].join(' | '));
  await shot(page, '14-drive-en-light-1024');
  await context.close();
}

// ────────────────────────────────────────────────────────────────────────
section('3. Restore path with invalid + valid backup (zh-Hans, dark, 1280x800)');
{
  const context = await newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', locale: 'zh-CN' });
  const page = await context.newPage();
  const logs = track(page);
  await gotoIntro(page);
  check('welcome title (zh-Hans)', (await text(page, 'h1')) === '欢迎。');
  check('<html lang> is zh-Hans', (await page.evaluate(() => document.documentElement.lang)) === 'zh-Hans');
  check('welcome badge band is visible on narrow? (desktop hides it)', !(await page.locator('.intro-welcome__badge').isVisible()));
  await shot(page, '15-welcome-zh-dark-1280');
  await page.locator('.intro-lang', { hasText: '简体中文' }).first().click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/car');
  await page.waitForSelector('.intro-row');
  await page.locator('.intro-back').click();
  await waitHash(page, '#/intro');
  await page.locator('.intro-restore-link').click();
  await waitHash(page, '#/intro/restore');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === '恢复设置');
  check('restore branch progress is 2 / 4', (await text(page, '.intro-progress')) === '2 / 4');
  await shot(page, '16-restore-zh-dark-1280');

  const invalidPath = path.join(TMP, 'invalid.json');
  writeFileSync(invalidPath, '{ not json');
  await page.locator('input[type=file]').setInputFiles(invalidPath);
  await page.waitForSelector('.intro-error');
  check('invalid backup shows alert', (await text(page, '[role=alert]')).startsWith('无法读取此备份'));
  check('still on restore step after invalid file', page.url().endsWith('#/intro/restore'));
  await shot(page, '17-restore-error-zh-dark-1280');

  const backupPath = path.join(TMP, 'backup_test.json');
  writeFileSync(backupPath, JSON.stringify({ UnknownFixture: 1, DriverMonitoringEnabled: true, CarSelected3: 'Hyundai Sonata 2020-23', HyundaiCameraSCC: 1, SpeedFromPCM: 0, AutoEngage: 2 }));
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.intro-dropzone .cw-btn--secondary').press('Enter'),
  ]);
  await picker.setFiles(backupPath);
  await page.waitForSelector('.intro-restored');
  check('backup confirmation receives focus after the picker disappears', await page.locator('.intro-restored:focus').count() === 1);
  const restoredText = await text(page, '.intro-restored');
  check('valid backup shows file name + count', restoredText.includes('backup_test.json') && restoredText.includes('4 项设置'), restoredText);
  check('error cleared after success', (await page.locator('.intro-error').count()) === 0);
  await shot(page, '18-restore-done-zh-dark-1280');
  await page.getByRole('button', { name: '继续' }).click();
  await waitHash(page, '#/intro/legal');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === '法律声明');
  check('restore path legal progress 3 / 4', (await text(page, '.intro-progress')) === '3 / 4');
  await page.locator('.intro-back').click();
  await waitHash(page, '#/intro/restore');
  await page.waitForSelector('.intro-restored');
  await page.getByRole('button', { name: '继续' }).click();
  await waitHash(page, '#/intro/legal');
  await page.getByRole('button', { name: '我已知悉' }).click();
  await waitHash(page, '#/intro/review');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === '确认设置');
  const pairs = await page.locator('.intro-summary__row').evaluateAll((rows) => rows.map((row) => [
    row.querySelector('.intro-summary__label')?.textContent?.trim(),
    row.querySelector('.intro-summary__text')?.textContent?.trim(),
  ]));
  check('restore summary rows', JSON.stringify(pairs) === JSON.stringify([
    ['备份文件', 'backup_test.json'], ['车辆与驾驶控制', '使用备份中的值'],
  ]), JSON.stringify(pairs));
  check('restore note visible', (await text(page, '.intro-note')).includes('备份中保存的值'));
  await shot(page, '19-review-restore-zh-dark-1280');
  await page.getByRole('button', { name: '应用并开始' }).click();
  await waitHash(page, '#/drive');
  const device = await page.evaluate(() => ({ ...window.__CW_INTRO_DEVICE__ }));
  check('restore records only the backup marker', device.RestoredFrom === 'backup_test.json' && !('IntroPreset' in device) && !('CarSelected3' in device), JSON.stringify(device));
  check('no console/page errors', logs.errors.length === 0 && logs.pageErrors.length === 0 && logs.badResponses.length === 0, [...logs.errors, ...logs.pageErrors, ...logs.badResponses].join(' | '));
  await context.close();
}

// ────────────────────────────────────────────────────────────────────────
section('4. Failure states, retry, and preview mode');
{
  const context = await newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', locale: 'ko-KR' });
  const page = await context.newPage();
  const logs = track(page);
  await page.addInitScript(() => {
    window.__CW_INTRO_MOCK__ = { failApply: true, emptyCars: true, delayMs: 30 };
  });
  await gotoIntro(page);
  await page.locator('.intro-lang', { hasText: '한국어' }).first().click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/car');
  await page.waitForSelector('.intro-load-error');
  check('empty car list shows error + retry', (await text(page, '.intro-error')) === '차량 목록을 불러오지 못했습니다.');
  await shot(page, '20-car-error-ko-dark');
  await page.evaluate(() => { Object.assign(window.__CW_INTRO_MOCK__, { emptyCars: false, delayMs: 500 }); });
  await page.getByRole('button', { name: '다시 시도' }).press('Enter');
  check('catalog retry announces loading', await page.locator('.intro-status[role=status]').isVisible());
  check('catalog retry keeps focus on the step heading', await page.locator('h1:focus').count() === 1);
  await page.waitForSelector('.intro-row');
  await page.evaluate(() => { window.__CW_INTRO_MOCK__.delayMs = 30; });
  check('retry recovers the car list', (await page.locator('.intro-row').count()) === makerCount);

  await page.locator('.intro-row', { hasText: 'Tesla' }).first().click();
  await waitHash(page, '#/intro/car?maker=Tesla');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Tesla');
  await page.locator('.intro-row', { hasText: 'Model 3 (with HW3) 2019-23' }).first().click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/control');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === '주행 제어 방식');
  await page.locator('.intro-option', { hasText: '카메라 롱컨' }).click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/legal');
  await page.getByRole('button', { name: '확인했습니다' }).click();
  await waitHash(page, '#/intro/review');
  await page.getByRole('button', { name: '설정 적용하고 시작' }).click();
  await page.waitForSelector('.intro-error');
  check('apply failure shows alert and stays on review', (await text(page, '.intro-error')) === '설정을 적용하지 못했습니다. 잠시 후 다시 시도하세요.' && page.url().endsWith('#/intro/review'));
  const buttonText = await text(page, '.intro-actions .cw-btn--primary');
  check('apply button returns to idle label', buttonText === '설정 적용하고 시작', buttonText);
  const partial = await page.evaluate(() => ({ ...window.__CW_INTRO_DEVICE__ }));
  check('pre-write failure leaves device values unchanged', Object.keys(partial).length === 0, JSON.stringify(partial));
  await shot(page, '21-review-error-ko-dark');
  await page.evaluate(() => {
    window.__CW_INTRO_MOCK__.failApply = false;
    window.__CW_INTRO_MOCK__.failedPresetKeys = ['SpeedFromPCM'];
  });
  await page.getByRole('button', { name: '설정 적용하고 시작' }).click();
  await page.getByRole('alert').filter({ hasText: '1개는 저장하지 못했습니다' }).waitFor();
  const interrupted = await page.evaluate(() => ({
    values: { ...window.__CW_INTRO_DEVICE__ },
    complete: localStorage.getItem('cw-intro-demo-v1'),
    summary: sessionStorage.getItem('cw-intro-demo-last'),
  }));
  check('partial preset reports failure and does not write car, completed status or summary',
    page.url().endsWith('#/intro/review') && interrupted.values.HyundaiCameraSCC === 1 &&
    !('SpeedFromPCM' in interrupted.values) && !('CarSelected3' in interrupted.values) &&
    !('IntroPreset' in interrupted.values) && !interrupted.complete && !interrupted.summary, JSON.stringify(interrupted));
  await page.evaluate(() => { window.__CW_INTRO_MOCK__.failedPresetKeys = []; });
  await page.getByRole('button', { name: '설정 적용하고 시작' }).click();
  await waitHash(page, '#/drive');
  const applied = await page.evaluate(() => ({ ...window.__CW_INTRO_DEVICE__ }));
  check('retry after failure applies everything', applied.CarSelected3 === 'Tesla Model 3 (with HW3) 2019-23' && applied.IntroPreset === 'camera_long', JSON.stringify(applied));
  check('failure test: no page errors / failed requests', logs.pageErrors.length === 0 && logs.badResponses.length === 0, [...logs.pageErrors, ...logs.badResponses].join(' | '));
  await context.close();
}
{
  const context = await newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', locale: 'ko-KR' });
  const page = await context.newPage();
  const logs = track(page);
  await gotoIntro(page, '#/intro?preview=1');
  check('preview marker visible', (await text(page, 'h1')) === '어서 오세요.' && await page.locator('.intro-preview').isVisible());
  await page.locator('.intro-lang', { hasText: '한국어' }).first().click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/car');
  await page.locator('.intro-row', { hasText: 'Tesla' }).first().click();
  await waitHash(page, '#/intro/car?maker=Tesla');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Tesla');
  await page.locator('.intro-row', { hasText: 'Model 3 (with HW3) 2019-23' }).first().click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/control');
  await page.locator('.intro-option', { hasText: '순정' }).click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/legal');
  await page.getByRole('button', { name: '확인했습니다' }).click();
  await waitHash(page, '#/intro/review');
  await page.getByRole('button', { name: '미리보기 닫기' }).click();
  await waitHash(page, '#/drive');
  check('closing preview does not record completion', await page.evaluate(() => !localStorage.getItem('cw-intro-demo-v1')));
  const device = await page.evaluate(() => ({ ...window.__CW_INTRO_DEVICE__ }));
  check('preview wrote nothing to the device model', Object.keys(device).length === 0, JSON.stringify(device));
  await page.goto(BASE, { waitUntil: 'load' });
  await waitHash(page, '#/intro');
  check('after preview, "/" opens intro again', page.url().endsWith('#/intro'));
  check('preview: no page errors / failed requests', logs.pageErrors.length === 0 && logs.badResponses.length === 0, [...logs.pageErrors, ...logs.badResponses].join(' | '));
  await context.close();
}

// ────────────────────────────────────────────────────────────────────────
section('5. Deep links and guards');
{
  const context = await newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' });
  for (const [sample, expected] of [['hkg', 'HDA2'], ['stock', 'Toyota'], ['backup', 'params_backup_demo.json']]) {
    const page = await context.newPage();
    await gotoIntro(page, '#/intro/review?preview=1&sample=' + sample);
    await page.waitForSelector('.intro-summary');
    await noHorizontalOverflow(page, 'preview review ' + sample);
    check('preview review ' + sample, (await text(page, '.intro-summary')).includes(expected));
    await page.close();
  }
  const page = await context.newPage();
  await gotoIntro(page, '#/intro/restore?preview=1');
  await page.getByRole('button', { name: '예시 백업 사용' }).click();
  await page.waitForSelector('.intro-restored');
  for (const hash of ['#/intro/legal', '#/intro/review', '#/drive']) {
    await page.locator('.intro-actions .cw-btn--primary').click();
    await waitHash(page, hash);
  }
  check('backup preview stays read-only', await page.evaluate(() =>
    !Object.keys(window.__CW_INTRO_DEVICE__).length && !localStorage.getItem('cw-intro-demo-v1')));
  await noHorizontalOverflow(page, 'preview landing');
  await shot(page, '22-preview-landing-ko');
  await page.route('**/web/dist/', route => route.fulfill({ contentType: 'text/html', body: '<main>Drive</main>' }));
  await page.getByRole('button', { name: '주행 화면 열기' }).click();
  check('opens sibling Drive route', page.url() === new URL('../../web/dist/#/drive', BASE).href);
  await context.close();
}
{
  const context = await newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', locale: 'ko-KR' });
  const page = await context.newPage();
  const logs = track(page);
  await gotoIntro(page, '#/intro/review');
  await waitHash(page, '#/intro');
  check('direct /intro/review without draft redirects to /intro', page.url().endsWith('#/intro'));
  await gotoIntro(page, '#/intro/legal');
  await waitHash(page, '#/intro');
  check('direct /intro/legal without draft redirects to /intro', page.url().endsWith('#/intro'));
  await page.goto(`${BASE}#/intro/car?maker=Hyundai`, { waitUntil: 'load' });
  await page.waitForSelector('.intro-row');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Hyundai');
  check('deep-linked maker view shows models', (await page.locator('.intro-row').count()) === makers.Hyundai.length);
  // Search across all makers resets to the global result list, then pick a non-HKG model.
  const search = page.locator('.intro-search .cw-search-field__input');
  await search.fill('model y (with hw3)');
  await page.waitForSelector('.intro-row');
  check('search with active maker shows cross-maker models', (await text(page, '.intro-row')).includes('Model Y (with HW3) 2020-23'));
  await page.locator('.intro-row', { hasText: 'Model Y (with HW3) 2020-23' }).first().click();
  check('selecting a searched model stays on the step', page.url().endsWith('#/intro/car?maker=Hyundai'));
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/control');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === '주행 제어 방식');
  check('progress updates to 3 / 5 after non-HKG model chosen', (await text(page, '.intro-progress')) === '3 / 5');
  await page.locator('.intro-back').click();
  await waitHash(page, '#/intro/car?maker=Tesla');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Tesla');
  check('back from control returns to the maker model list', await page.locator('.intro-row.is-active', { hasText: 'Model Y (with HW3) 2020-23' }).isVisible());
  check('deep-link: no page errors / failed requests', logs.pageErrors.length === 0 && logs.badResponses.length === 0, [...logs.pageErrors, ...logs.badResponses].join(' | '));
  await context.close();
}

// ────────────────────────────────────────────────────────────────────────
section('6. Responsive overflow + touch target matrix');
const MATRIX = [
  { name: '320x640 dark', width: 320, height: 640, scheme: 'dark', locale: 'ko-KR', mobile: true },
  { name: '360x740 light', width: 360, height: 740, scheme: 'light', locale: 'en-US', mobile: true },
  { name: '390x844 dark', width: 390, height: 844, scheme: 'dark', locale: 'zh-CN', mobile: true },
  { name: '768x1024 light', width: 768, height: 1024, scheme: 'light', locale: 'ko-KR', mobile: false },
  { name: '934x704 fold main dark', width: 934, height: 704, scheme: 'dark', locale: 'en-US', mobile: false },
  { name: '1280x800 light', width: 1280, height: 800, scheme: 'light', locale: 'zh-CN', mobile: false },
  { name: '1440x900 dark', width: 1440, height: 900, scheme: 'dark', locale: 'ko-KR', mobile: false },
];
for (const device of MATRIX) {
  const context = await newContext({
    viewport: { width: device.width, height: device.height },
    colorScheme: device.scheme,
    locale: device.locale,
    hasTouch: device.mobile,
    isMobile: device.mobile,
  });
  const page = await context.newPage();
  const logs = track(page);
  await gotoIntro(page);
  const tag = device.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  await noHorizontalOverflow(page, `${device.name} welcome`);
  await smallTargets(page, `${device.name} welcome`);
  if (device.width === 320 || device.width === 390) await shot(page, `30-welcome-${tag}`);

  // Walk the non-HKG branch: language + Next → Tesla → Model 3 + Next → control + Next → legal → review.
  await page.locator('.intro-lang').nth(device.locale.startsWith('zh') ? 2 : device.locale.startsWith('ko') ? 0 : 1).click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/car');
  await page.waitForSelector('.intro-row');
  await noHorizontalOverflow(page, `${device.name} car makers`);
  await smallTargets(page, `${device.name} car makers`);
  if (device.width === 320 || device.width === 390) await shot(page, `31-car-${tag}`);
  await page.locator('.intro-row', { hasText: 'Tesla' }).first().click();
  await waitHash(page, '#/intro/car?maker=Tesla');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Tesla');
  await noHorizontalOverflow(page, `${device.name} car models`);
  await page.locator('.intro-row', { hasText: 'Model 3 (with HW3) 2019-23' }).first().click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/control');
  await page.waitForFunction(() => document.querySelector('.intro-option'));
  await noHorizontalOverflow(page, `${device.name} control`);
  await smallTargets(page, `${device.name} control`);
  await page.locator('.intro-option').nth(2).click();
  if (device.width === 390) await shot(page, `32-control-${tag}`);
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/legal');
  await page.waitForFunction(() => document.querySelector('.intro-legal'));
  await noHorizontalOverflow(page, `${device.name} legal`);
  await smallTargets(page, `${device.name} legal`);
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/review');
  await page.waitForFunction(() => document.querySelector('.intro-summary'));
  await noHorizontalOverflow(page, `${device.name} review`);
  await smallTargets(page, `${device.name} review`);
  if (device.width === 320 || device.width === 390 || device.width === 1440) await shot(page, `33-review-${tag}`);
  check(`${device.name}: no page errors / failed requests`, logs.pageErrors.length === 0 && logs.badResponses.length === 0, [...logs.pageErrors, ...logs.badResponses].join(' | '));
  await context.close();
}

// ────────────────────────────────────────────────────────────────────────
section('7. Reduced motion');
{
  const context = await newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', locale: 'ko-KR', hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await gotoIntro(page);
  const duration = await page.evaluate(() => getComputedStyle(document.querySelector('.intro-step')).animationDuration);
  check('reduced motion collapses step animation', parseFloat(duration) <= 0.001, duration);
  await page.locator('.intro-lang', { hasText: '한국어' }).first().click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/car');
  await page.waitForSelector('.intro-row');
  check('reduced motion flow still navigates', true);
  await context.close();
}

// ────────────────────────────────────────────────────────────────────────
section('8. axe-core accessibility scans (WCAG 2.0/2.1/2.2 A+AA)');
{
  const context = await newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', locale: 'ko-KR' });
  const page = await context.newPage();
  await gotoIntro(page);
  await axeScan(page, 'welcome (desktop dark)');
  await page.locator('.intro-lang', { hasText: '한국어' }).first().click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/car');
  await page.waitForSelector('.intro-row');
  await axeScan(page, 'car makers (desktop dark)');
  await page.locator('.intro-row', { hasText: 'Hyundai' }).first().click();
  await waitHash(page, '#/intro/car?maker=Hyundai');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Hyundai');
  await page.locator('.intro-row', { hasText: 'Sonata 2020-23' }).first().click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/hda');
  await axeScan(page, 'hda (desktop dark)');
  await page.locator('.intro-option', { hasText: 'HDA2' }).click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/control');
  await axeScan(page, 'control (desktop dark)');
  await page.locator('.intro-option', { hasText: '카메라 롱컨' }).click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/legal');
  await axeScan(page, 'legal (desktop dark)');
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/review');
  await axeScan(page, 'review (desktop dark)');
  await page.goto(`${BASE}#/intro/restore`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === '설정 가져오기');
  await axeScan(page, 'restore (desktop dark)');
  await context.close();
}
{
  const context = await newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light', locale: 'en-US', hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await gotoIntro(page);
  await axeScan(page, 'welcome (mobile light)');
  await page.locator('.intro-lang', { hasText: 'English' }).first().click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/car');
  await page.waitForSelector('.intro-row');
  await axeScan(page, 'car makers (mobile light)');
  await context.close();
}
{
  const context = await newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', locale: 'zh-CN', hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await gotoIntro(page);
  await page.locator('.intro-lang', { hasText: '简体中文' }).first().click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/car');
  await page.waitForSelector('.intro-row');
  await page.locator('.intro-row', { hasText: 'Tesla' }).first().click();
  await waitHash(page, '#/intro/car?maker=Tesla');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Tesla');
  await page.locator('.intro-row', { hasText: 'Model 3 (with HW3) 2019-23' }).first().click();
  await page.locator('.intro-actions .cw-btn--primary').click();
  await waitHash(page, '#/intro/control');
  await page.waitForFunction(() => document.querySelector('.intro-option'));
  await page.locator('.intro-option').first().click();
  await axeScan(page, 'control selected (mobile dark zh)');
  await context.close();
}

await browser.close();
console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`} — screenshots: ${SHOTS}`);
process.exit(failures === 0 ? 0 : 1);

#!/usr/bin/env node
// End-to-end verification for the App Shell + Settings Solid slice.
// Runs against the production build by default:
//   corepack pnpm --filter @carrot/web verify
// Override with WEB_URL / CHROME_PATH / WEB_SHOTS.
import { mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const BASE = process.env.WEB_URL || 'http://127.0.0.1:4173/apps/web/dist/';
const firstTripTimes = Array.from({ length: 12 }, (_, index) => '08:' + (12 + index));
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SHOTS = process.env.WEB_SHOTS || path.join(tmpdir(), 'opencode', 'web-solid-shots');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const uploadServer = JSON.parse(readFileSync(path.join(HERE, '../src/entities/logs/generated/upload.json'), 'utf8')).web_upload_url;
const uploadHost = new URL(uploadServer).host;
const AXE_SOURCE = readFileSync(path.join(HERE, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');

mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const results = [];
let axeScans = 0;
const axeFailures = [];

function check(name, ok, detail = '') {
  results.push({ ok: Boolean(ok), name, detail: String(detail) });
  return Boolean(ok);
}

function track(page, errors) {
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text().slice(0, 220)}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${String(error.message).slice(0, 240)}`));
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${response.url()}`);
  });
}

async function axe(page, label) {
  await page.evaluate(() => Promise.allSettled(document.getAnimations()
    .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime <= 1000)
    .map((a) => a.finished)));
  await page.addScriptTag({ content: AXE_SOURCE });
  const violations = await page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return result.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.length,
      sample: v.nodes[0]?.html?.slice(0, 170),
    }));
  });
  axeScans += 1;
  if (violations.length) axeFailures.push(`${label}: ${JSON.stringify(violations).slice(0, 1000)}`);
}

const noOverflow = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

const waitHash = (page, expected) =>
  page.waitForFunction((value) => location.hash === value, expected);

const waitHashStarts = (page, prefix) =>
  page.waitForFunction((value) => location.hash.startsWith(value), prefix);

const waitToast = (page, text) =>
  page.waitForFunction(
    (value) => document.querySelector('.cw-toast')?.textContent?.includes(value) ?? false,
    text,
  );

const waitDialogClosed = (page) =>
  page.waitForFunction(
    () =>
      !document.querySelector('dialog[open]') &&
      [...document.querySelectorAll('dialog')].every(
        (dialog) => getComputedStyle(dialog).display === 'none',
      ),
  );

async function chooseSelectOption(page, trigger, optionLabel) {
  await trigger.click();
  const menuId = await trigger.getAttribute('aria-controls');
  await page.locator(`#${menuId} .cw-select__option`).filter({ hasText: optionLabel }).first().click();
  await page.waitForFunction((id) => document.getElementById(id)?.getAttribute('data-open') !== 'true', menuId);
}

async function readFileInfoDialog(page) {
  await page.waitForSelector('dialog[open].logs-file-dialog');
  await page.waitForTimeout(220);
  return page.evaluate(() => {
    const dialog = document.querySelector('dialog[open].logs-file-dialog');
    const rect = dialog?.getBoundingClientRect();
    const closeBox = dialog?.querySelector('.cw-dialog__head .cw-icon-btn')?.getBoundingClientRect();
    return {
      title: dialog?.querySelector('.cw-dialog__title')?.textContent?.trim(),
      name: dialog?.querySelector('.logs-file-dialog__name')?.textContent?.trim(),
      rows: [...(dialog?.querySelectorAll('.logs-kv__row') ?? [])].map((el) =>
        el.innerText.replace(/\s+/g, ' ').trim(),
      ),
      rowRects: [...(dialog?.querySelectorAll('.logs-kv__row') ?? [])].map((el) => {
        const box = el.getBoundingClientRect();
        return { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height) };
      }),
      footer: [...(dialog?.querySelectorAll('.cw-dialog__foot .cw-btn') ?? [])].map((el) => ({
        text: el.textContent?.trim(),
        h: Math.round(el.getBoundingClientRect().height),
      })),
      closeBox: closeBox ? { w: Math.round(closeBox.width), h: Math.round(closeBox.height) } : null,
      rect: rect
        ? {
            left: Math.round(rect.left),
            right: Math.round(rect.right),
            top: Math.round(rect.top),
            bottom: Math.round(rect.bottom),
            w: Math.round(rect.width),
            h: Math.round(rect.height),
          }
        : null,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      dialogOverflow: dialog ? dialog.scrollWidth - dialog.clientWidth : -1,
      focusedInside: Boolean(dialog && document.activeElement && dialog.contains(document.activeElement)),
    };
  });
}

async function readActionMenu(page, scope) {
  await page.waitForSelector(`${scope} .cw-action-menu__panel[data-positioned="true"]`);
  await page.waitForTimeout(180);
  return page.evaluate((scopeSelector) => {
    const menu = document.querySelector(`${scopeSelector} .cw-action-menu__panel`);
    const rect = menu?.getBoundingClientRect();
    return {
      role: menu?.getAttribute('role'),
      label: menu?.getAttribute('aria-label'),
      items: [...(menu?.querySelectorAll('[role="menuitem"]') ?? [])].map((el) => ({
        text: el.textContent?.trim(),
        height: Math.round(el.getBoundingClientRect().height),
        tone: el.getAttribute('data-tone'),
        tabindex: el.getAttribute('tabindex'),
      })),
      separators: menu?.querySelectorAll('[role="separator"]').length ?? 0,
      rect: rect
        ? { left: Math.round(rect.left), right: Math.round(rect.right), top: Math.round(rect.top), bottom: Math.round(rect.bottom), width: Math.round(rect.width), height: Math.round(rect.height) }
        : null,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      activeText: document.activeElement?.textContent?.trim(),
      activeRole: document.activeElement?.getAttribute('role'),
    };
  }, scope);
}

async function closeActionMenu(page) {
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.cw-action-menu__panel'));
  await page.waitForTimeout(60);
}

async function shot(page, name) {
  await page.waitForTimeout(160);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false });
}

const DESKTOP = { viewport: { width: 1440, height: 900 }, colorScheme: 'dark', locale: 'ko-KR' };
const errors = [];

try {
  // ---------- Desktop: initial Settings view ----------
  const ctx = await browser.newContext(DESKTOP);
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  track(page, errors);

  await page.goto(`${BASE}#/settings`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.setting-row');
  await page.evaluate(() => document.fonts?.ready);

  check('initial: h1 설정 + title + lang ko + dark system theme', (await page.locator('h1').first().innerText()) === '설정' && (await page.title()) === '설정 · Carrot Web' && (await page.evaluate(() => document.documentElement.lang)) === 'ko' && (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
  const skipInfo = await page.evaluate(() => {
    const link = document.querySelector('.cw-skip-link');
    const rect = link.getBoundingClientRect();
    return { bottom: rect.bottom, href: link.getAttribute('href'), target: Boolean(document.querySelector(link.getAttribute('href'))) };
  });
  check('a11y: skip link is fully off-screen at rest and targets main', skipInfo.bottom <= 0 && skipInfo.href === '#main-content' && skipInfo.target, JSON.stringify(skipInfo));
  const catInfo = await page.evaluate(() =>
    [...document.querySelectorAll('.settings-cat-link')].map((el) => ({
      text: el.querySelector('.settings-cat-link__label')?.textContent?.trim(),
      count: el.querySelector('.settings-cat-link__count')?.textContent?.trim(),
      current: el.getAttribute('aria-current'),
    })),
  );
  check('initial: settings code in page title, favorites and 25 groups in the sidebar',
    await page.locator('.settings-head .cw-icon-btn[aria-label="설정 코드"][aria-haspopup="dialog"]').count() === 1 &&
    catInfo.length === 26 && catInfo[0].text === '즐겨찾기' && catInfo[1].text === '공통 ATC' &&
    catInfo[1].count === '4' && catInfo[1].current === 'page' && catInfo[2].current === null, JSON.stringify(catInfo.slice(0, 3)));
  const headCount = (await page.locator('.settings-head__count').innerText()).replace(/\s+/g, ' ').trim();
  check('initial: Hyundai excludes three brand-restricted settings', headCount === '215개 항목', headCount);
  check('initial: 공통 ATC visible rows = 4', (await page.locator('.setting-row').count()) === 4);
  const nav = await page.evaluate(() => ({
    rail: [...document.querySelectorAll('.app-rail__link')].map((el) => el.textContent.trim()),
    bottom: [...document.querySelectorAll('.app-bottomnav__link')].map((el) => el.textContent.trim()),
    railCurrent: document.querySelector('.app-rail__link[aria-current="page"]')?.textContent?.trim(),
    bottomCurrent: document.querySelector('.app-bottomnav__link[aria-current="page"]')?.textContent?.trim(),
  }));
  check('shell: 5 destinations in rail + bottomnav, Settings current', nav.rail.join('/') === '주행/로그/설정/시스템/터미널' && nav.bottom.join('/') === '주행/로그/설정/시스템/터미널' && nav.railCurrent === '설정' && nav.bottomCurrent === '설정', JSON.stringify(nav));
  check('initial: default favorites render pressed state in ATC (1)', (await page.locator('.setting-row__favorite[aria-pressed="true"]').count()) === 1 && (await page.locator('.setting-row__favorite').first().getAttribute('aria-label')) === '즐겨찾기에서 제거');
  await shot(page, 'settings-1440-dark');
  await axe(page, 'settings desktop dark');

  // ---------- Theme + language preferences (app bar preferences dialog) ----------
  const prefsButton = page.locator('.app-topbar .app-theme-toggle');
  const openPrefs = async () => {
    if ((await page.locator('dialog[open] .app-prefs-sheet').count()) === 0) {
      await prefsButton.click();
      await page.waitForSelector('dialog[open] .app-prefs-sheet');
      await page.waitForTimeout(140);
    }
  };
  const closePrefs = async () => {
    if ((await page.locator('dialog[open]').count()) > 0) {
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('dialog[open]'));
      await page.waitForTimeout(120);
    }
  };
  const chooseTheme = async (value) => {
    await openPrefs();
    await page.locator('dialog[open] .cw-segmented__item').nth(['system', 'light', 'dark'].indexOf(value)).click();
    await page.waitForTimeout(160);
  };
  const chooseLocale = async (name) => {
    await openPrefs();
    await page.locator('dialog[open] .app-sheet-option', { hasText: name }).click();
    await page.waitForTimeout(160);
  };
  check('prefs: app bar exposes theme/language dialog trigger (no separate locale or direct toggle button)', (await prefsButton.getAttribute('aria-label')) === '테마 · 언어' && (await prefsButton.locator('svg').count()) === 1 && (await page.locator('.app-locale-btn').count()) === 0);
  await openPrefs();
  await page.keyboard.press('Control+k');
  check('prefs: Ctrl+K cannot stack search over a modal',
    (await page.locator('dialog[open]').count()) === 1 && (await page.locator('dialog[open] .app-prefs-sheet').count()) === 1);
  const prefsDialog = await page.evaluate(() => ({
    title: document.querySelector('dialog[open] .cw-dialog__title')?.textContent?.trim(),
    themes: [...document.querySelectorAll('dialog[open] .cw-segmented__item')].map((b) => ({ text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed') })),
    locales: [...document.querySelectorAll('dialog[open] .app-sheet-option')].map((b) => ({ text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed') })),
  }));
  check('prefs: dialog offers system/light/dark theme (system selected) and 3 locales (한국어 selected)', prefsDialog.title === '테마 · 언어' && prefsDialog.themes.map((item) => item.text).join('/') === '시스템/라이트/다크' && prefsDialog.themes.map((item) => item.pressed).join('/') === 'true/false/false' && prefsDialog.locales.map((l) => l.text).join('/') === '한국어/English/简体中文' && prefsDialog.locales.map((l) => l.pressed).join('/') === 'true/false/false', JSON.stringify(prefsDialog));
  await shot(page, 'settings-prefs-1440-dark');
  await axe(page, 'settings prefs dialog dark');
  await chooseTheme('light');
  check('theme: prefs dialog switches to light and persists mode while staying open', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light' && (await page.evaluate(() => localStorage.getItem('cw-theme-mode'))) === 'light' && (await page.locator('dialog[open] .cw-segmented__item[aria-pressed="true"]').innerText()) === '라이트');
  await axe(page, 'settings prefs dialog light');
  await closePrefs();
  await shot(page, 'settings-1440-light');
  await axe(page, 'settings desktop light');
  await chooseTheme('dark');
  check('theme: prefs dialog switches back to dark', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark' && (await page.evaluate(() => localStorage.getItem('cw-theme-mode'))) === 'dark' && (await page.locator('dialog[open] .cw-segmented__item[aria-pressed="true"]').innerText()) === '다크');
  await closePrefs();

  await chooseLocale('English');
  check('locale: English translates shell + Settings + open dialog and sets lang/title', (await page.locator('h1').innerText()) === 'Settings' && (await page.evaluate(() => document.documentElement.lang)) === 'en' && (await page.title()) === 'Settings · Carrot Web' && (await page.locator('.app-rail__link').allInnerTexts()).join('/') === 'Drive/Logs/Settings/System/Terminal' && (await page.locator('dialog[open] .cw-dialog__title').innerText()) === 'Theme · Language');
  await chooseLocale('简体中文');
  check('locale: zh-Hans translates shell + Settings and sets lang', (await page.locator('h1').innerText()) === '设置' && (await page.evaluate(() => document.documentElement.lang)) === 'zh-Hans');
  await chooseLocale('한국어');
  check('locale: returns to Korean', (await page.locator('h1').innerText()) === '설정' && (await page.evaluate(() => document.documentElement.lang)) === 'ko' && (await page.locator('dialog[open] .cw-dialog__title').innerText()) === '테마 · 언어');
  await closePrefs();

  // ---------- Group navigation + inline controls + detail sheet ----------
  await page.locator('.settings-cat-link', { hasText: '시작·오토' }).click();
  await waitHashStarts(page, '#/settings/DRIVING?group=');
  await page.waitForSelector('.setting-row');
  check('group: 시작·오토 renders 9 rows from real snapshot', (await page.locator('.settings-content .settings-category-title').innerText()) === '시작·오토' && (await page.locator('.setting-row').count()) === 9 && (await page.locator('.settings-cat-link[aria-current="page"]').innerText()).includes('시작·오토'));

  await page.locator('.settings-cat-link', { hasText: '공통 ATC' }).click();
  await waitHashStarts(page, '#/settings/ATC?group=');
  await page.waitForSelector('.setting-row[data-setting="AutoTurnControlSpeedTurn"]');
  const numericRow = page.locator('.setting-row[data-setting="AutoTurnControlSpeedTurn"]');
  const valueBefore = await numericRow.locator('.cw-number-field__readout').innerText();
  check('inline: numeric row renders its control directly in the list', (await numericRow.locator('.setting-row__control .cw-number-field').count()) === 1 && valueBefore === '20');
  await numericRow.locator('.cw-number-field').getByRole('button', { name: /증가/ }).click();
  await page.waitForTimeout(180);
  const valueAfter = await numericRow.locator('.cw-number-field__readout').innerText();
  const inlineState = await page.evaluate(() => ({
    hash: location.hash,
    dialog: Boolean(document.querySelector('dialog[open]')),
    value: JSON.parse(localStorage.getItem('cw-web-settings-v1') || '{}').AutoTurnControlSpeedTurn,
    history: JSON.parse(localStorage.getItem('cw-web-settings-history-v1') || '[]')[0],
  }));
  check('inline: stepper updates the value immediately, persists it and records history without opening a dialog', valueAfter === '21' && inlineState.hash.startsWith('#/settings/ATC?group=') && inlineState.dialog === false && inlineState.value === 21 && inlineState.history?.previous === 20 && inlineState.history?.next === 21 && inlineState.history?.source === 'web_ui', JSON.stringify(inlineState));

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.setting-row');
  check('persistence: inline-edited value survives reload', (await page.locator('.setting-row[data-setting="AutoTurnControlSpeedTurn"] .cw-number-field__readout').innerText()) === valueAfter);

  // Detail sheet: metadata + Description / Popular / History tabs, no duplicate main control.
  await page.locator('.setting-row[data-setting="AutoTurnControlSpeedTurn"] .setting-row__main').click();
  await waitHashStarts(page, '#/settings/ATC?');
  await page.waitForSelector('dialog[open] .setting-dialog');
  await page.waitForTimeout(160);
  const detailInfo = await page.evaluate(() => {
    const d = document.querySelector('dialog[open]');
    return {
      title: d.querySelector('.cw-dialog__title')?.textContent?.trim(),
      tabs: [...d.querySelectorAll('[role="tab"]')].map((t) => ({ text: t.textContent.trim(), sel: t.getAttribute('aria-selected') })),
      numberFields: d.querySelectorAll('.cw-number-field').length,
      kv: [...d.querySelectorAll('.setting-dialog__kv > div')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()),
      pid: d.querySelector('.setting-dialog__pid')?.textContent?.trim(),
      foot: [...d.querySelectorAll('.cw-dialog__foot button')].map((x) => ({ text: x.textContent.trim(), disabled: x.disabled })),
    };
  });
  check('detail: title omits the verified default, 3 tabs and one source for each value', detailInfo.title === 'ATC: 턴속도' && detailInfo.pid === 'AutoTurnControlSpeedTurn' && detailInfo.tabs[0].text === '설명' && detailInfo.tabs[1].text === '인기값' && detailInfo.tabs[2].text === '이력1' && detailInfo.tabs.map((t) => t.sel).join('/') === 'true/false/false' && detailInfo.numberFields === 0 && detailInfo.kv[0].includes(valueAfter) && detailInfo.kv[1].includes('20') && detailInfo.foot.map((b) => b.text).join('/') === '기본값으로/닫기', JSON.stringify(detailInfo));
  await shot(page, 'editor-detail-dark');
  await axe(page, 'editor detail dialog');

  // Popular tab: ProgressBar buckets, apply changes value and closes over history.
  await page.locator('dialog[open] [role="tab"]', { hasText: '인기' }).click();
  await page.waitForTimeout(180);
  const popularInfo = await page.evaluate(() => {
    const d = document.querySelector('dialog[open]');
    const panels = [...d.querySelectorAll('[role="tabpanel"]')].map((p) => ({ id: p.id, hidden: p.hidden }));
    return {
      panels,
      rows: [...d.querySelectorAll('.setting-popular-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
      bars: [...d.querySelectorAll('[role="progressbar"]')].map((p) => ({ label: p.getAttribute('aria-label'), now: p.getAttribute('aria-valuenow'), max: p.getAttribute('aria-valuemax'), width: p.querySelector('.cw-progress__bar')?.style.width })),
    };
  });
  check('detail popular: 3 popular-value rows render with ProgressBar metrics and panel switches', popularInfo.panels[1].hidden === false && popularInfo.panels[0].hidden === true && popularInfo.rows.length === 3 && popularInfo.rows[0].startsWith('30 km/h') && popularInfo.bars.length === 3 && popularInfo.bars[0].now === popularInfo.bars[0].max && popularInfo.bars[0].width === '100%' && popularInfo.bars[1].now === '200' && popularInfo.bars[2].now === '86', JSON.stringify(popularInfo));
  await axe(page, 'editor popular tab');
  await page.locator('dialog[open] .setting-popular-row', { hasText: '30 km/h' }).click();
  await page.waitForTimeout(200);
  const popularApplied = await page.evaluate(() => ({
    value: JSON.parse(localStorage.getItem('cw-web-settings-v1') || '{}').AutoTurnControlSpeedTurn,
    toast: document.querySelector('.cw-toast')?.textContent?.trim() ?? '',
    history: JSON.parse(localStorage.getItem('cw-web-settings-history-v1') || '[]')[0],
    dialog: Boolean(document.querySelector('dialog[open]')),
    rowValue: document.querySelector('.setting-row[data-setting="AutoTurnControlSpeedTurn"] .cw-number-field__readout')?.textContent?.trim(),
  }));
  check('detail popular: applying a bucket updates value, persists popular source, shows toast and keeps sheet open', popularApplied.value === 30 && popularApplied.rowValue === '30' && popularApplied.toast.includes('30 km/h') && popularApplied.history?.source === 'popular' && popularApplied.history?.previous === Number(valueAfter) && popularApplied.history?.next === 30 && popularApplied.dialog === true, JSON.stringify(popularApplied));

  // History tab: rows with source badge/time, undo on latest row only.
  await page.locator('dialog[open] [role="tab"]', { hasText: '이력' }).click();
  await page.waitForTimeout(180);
  const historyInfo = await page.evaluate(() => {
    const d = document.querySelector('dialog[open]');
    const rows = [...d.querySelectorAll('.setting-history-row')];
    return {
      selected: d.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim(),
      rows: rows.map((r) => ({ text: r.textContent.replace(/\s+/g, ' ').trim(), time: r.querySelector('time')?.getAttribute('datetime') ?? '', badge: r.querySelector('.cw-badge')?.textContent?.trim() ?? '', hasUndo: Boolean(r.querySelector('button')) })),
    };
  });
  check('detail history: tab lists change records with time, source badges and undo only on the latest row', historyInfo.selected.startsWith('이력') && historyInfo.rows.length >= 2 && historyInfo.rows[0].hasUndo === true && historyInfo.rows[1].hasUndo === false && historyInfo.rows[0].text.includes('30 km/h') && historyInfo.rows[0].time.length > 0 && historyInfo.rows[0].badge === '인기값' && historyInfo.rows[1].badge === '웹', JSON.stringify(historyInfo));
  await shot(page, 'editor-history-dark');
  await axe(page, 'editor history tab');
  await page.locator('dialog[open] .setting-history-row button', { hasText: '되돌리기' }).first().click();
  await page.waitForTimeout(200);
  const undone = await page.evaluate(() => ({
    value: JSON.parse(localStorage.getItem('cw-web-settings-v1') || '{}').AutoTurnControlSpeedTurn,
    toast: document.querySelector('.cw-toast')?.textContent?.trim() ?? '',
    history: JSON.parse(localStorage.getItem('cw-web-settings-history-v1') || '[]')[0],
    rowValue: document.querySelector('.setting-row[data-setting="AutoTurnControlSpeedTurn"] .cw-number-field__readout')?.textContent?.trim(),
  }));
  check('detail history: undo restores previous value with toast and records undo source', undone.value === 21 && undone.rowValue === '21' && undone.toast.includes('이전 값으로 되돌림') && undone.history?.source === 'undo' && undone.history?.previous === 30 && undone.history?.next === 21, JSON.stringify(undone));

  // Reset to default from the sheet footer (no save step; main value lives in the list).
  const resetButton = page.locator('dialog[open] .cw-dialog__foot').getByRole('button', { name: '기본값으로', exact: true });
  check('detail footer: reset is enabled for a non-default value', (await resetButton.isDisabled()) === false);
  await resetButton.click();
  await page.waitForTimeout(200);
  const resetInfo = await page.evaluate(() => ({
    value: JSON.parse(localStorage.getItem('cw-web-settings-v1') || '{}').AutoTurnControlSpeedTurn,
    rowValue: document.querySelector('.setting-row[data-setting="AutoTurnControlSpeedTurn"] .cw-number-field__readout')?.textContent?.trim(),
    toast: document.querySelector('.cw-toast')?.textContent?.trim() ?? '',
    history: JSON.parse(localStorage.getItem('cw-web-settings-history-v1') || '[]')[0],
    dialog: Boolean(document.querySelector('dialog[open]')),
  }));
  check('detail footer: 기본값으로 restores the default, shows toast, records reset source and disables itself', resetInfo.value === 20 && resetInfo.rowValue === '20' && resetInfo.toast.includes('기본값으로 되돌림') && resetInfo.history?.source === 'reset_defaults' && resetInfo.history?.next === 20 && resetInfo.dialog === true && (await resetButton.isDisabled()) === true, JSON.stringify(resetInfo));
  await page.locator('dialog[open] .cw-dialog__foot').getByRole('button', { name: '닫기', exact: true }).click();
  await waitHashStarts(page, '#/settings/ATC?group=');
  await page.waitForTimeout(160);
  check('detail: closing the sheet returns to the group route and keeps the default value', (await page.locator('dialog[open]').count()) === 0 && (await numericRow.locator('.cw-number-field__readout').innerText()) === valueBefore);

  // Detail children: parent row links to the child's own detail sheet; the child sheet embeds its control.
  const parentRow = page.locator('.setting-row[data-setting="AutoTurnControl"]');
  check('detail links: parent row exposes a detail child link', (await parentRow.locator('.setting-row__detail-link').count()) === 1 && (await parentRow.locator('.setting-row__detail-link').first().innerText()).startsWith('세부 설정 · '));
  await parentRow.locator('.setting-row__main').click();
  await page.waitForSelector('dialog[open] .setting-dialog');
  check('detail: parent sheet stays on Description tab and does not embed the child control', (await page.locator('dialog[open] [role="tab"][aria-selected="true"]').innerText()).startsWith('설명') && (await page.locator('dialog[open] .setting-dialog__child-control').count()) === 0 && (await page.locator('dialog[open] .setting-dialog__desc-line').count()) >= 1);
  await page.keyboard.press('Escape');
  await waitHashStarts(page, '#/settings/ATC?group=');
  await page.waitForTimeout(160);
  await parentRow.locator('.setting-row__detail-link').first().click();
  await waitHashStarts(page, '#/settings/ATC?');
  await page.waitForSelector('dialog[open] .setting-dialog__child-control .cw-number-field');
  const childInput = page.locator('dialog[open] .setting-dialog__child-control .cw-number-field');
  const childBefore = await childInput.locator('.cw-number-field__readout').innerText();
  await childInput.getByRole('button', { name: /증가/ }).click();
  await page.waitForTimeout(200);
  const childAfter = await childInput.locator('.cw-number-field__readout').innerText();
  check('detail child: child sheet opens with its own control; editing updates value, toast and storage', (await page.locator('dialog[open] .setting-dialog__pid').innerText()) === 'AutoTurnControlRightLaneChange' && childAfter !== childBefore && (await page.locator('.cw-toast').innerText()).includes('변경됨') && (await page.evaluate(() => JSON.parse(localStorage.getItem('cw-web-settings-v1') || '{}').AutoTurnControlRightLaneChange)) === Number(childAfter), `${childBefore} -> ${childAfter}`);
  await page.keyboard.press('Escape');
  await waitHashStarts(page, '#/settings/ATC?group=');
  await page.waitForTimeout(160);

  // ---------- Favorites persistence ----------
  const targetRow = page.locator('.setting-row[data-setting="AutoTurnControlSpeedTurn"]');
  const favBefore = await targetRow.locator('.setting-row__favorite').getAttribute('aria-pressed');
  await targetRow.locator('.setting-row__favorite').click();
  await page.waitForTimeout(180);
  check('favorite: star toggles pressed state and label', favBefore === 'false' && (await targetRow.locator('.setting-row__favorite').getAttribute('aria-pressed')) === 'true' && (await targetRow.locator('.setting-row__favorite').getAttribute('aria-label')) === '즐겨찾기에서 제거');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.setting-row');
  check('favorite: toggled favorite survives reload', (await page.locator('.setting-row[data-setting="AutoTurnControlSpeedTurn"] .setting-row__favorite').getAttribute('aria-pressed')) === 'true');
  await shot(page, 'settings-light-after-edit');

  // ---------- Command palette search + option edit + string select + Esc ----------
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await page.keyboard.press('Control+k');
  await page.waitForSelector('dialog[open] .cw-search-field__input');
  await page.waitForTimeout(140);
  check('palette: Ctrl+K opens dialog with search input focused', (await page.locator('dialog[open]').count()) === 1 && (await page.evaluate(() => document.activeElement?.classList.contains('cw-search-field__input'))) === true && (await page.locator('dialog[open] .cw-search-field__input').getAttribute('data-autofocus')) === 'true');
  await axe(page, 'command palette light');
  await page.keyboard.type('SoundLanguage');
  await page.waitForTimeout(220);
  const paletteHits = await page.locator('.palette-item').allInnerTexts();
  await page.locator('.palette-item').first().focus();
  await page.keyboard.press('Control+k');
  check('palette: global title, visible result count and repeat shortcut preserve the query',
    (await page.locator('dialog[open] .cw-dialog__title').innerText()) === '전체 검색' &&
    (await page.locator('dialog[open] .palette-hint[role="status"]').innerText()) === `검색 결과 ${paletteHits.length}개 표시` &&
    await page.evaluate(() => document.activeElement?.value === 'SoundLanguage'));
  check('palette: search finds real SoundLanguageSetting row', paletteHits.some((text) => text.includes('사운드 언어')), paletteHits.slice(0, 2).join(' | '));
  await page.locator('.palette-item').first().click();
  await page.waitForFunction(() => location.hash.startsWith('#/settings/SYSTEM?group=') && location.hash.includes('item=SoundLanguageSetting'));
  await page.waitForSelector('dialog[open] .setting-dialog');
  await page.waitForTimeout(140);
  check('palette: selecting a hit opens its detail sheet (3 tabs) without duplicating the main control', (await page.locator('dialog[open] .cw-dialog__title').innerText()) === '사운드 언어' && (await page.locator('dialog[open] [role="tab"]').count()) === 3 && (await page.locator('dialog[open] select.cw-select').count()) === 0);
  await page.keyboard.press('Escape');
  await waitHashStarts(page, '#/settings/SYSTEM?group=');
  await page.waitForTimeout(160);
  const soundRow = page.locator('.setting-row[data-setting="SoundLanguageSetting"]');
  const soundTrigger = soundRow.locator('.cw-select[role="combobox"]');
  check('inline: string setting renders localized select with 4 choices in the row', (await soundRow.locator('.cw-select__option').count()) === 4 && (await soundTrigger.getAttribute('data-value')) === 'auto');
  await chooseSelectOption(page, soundTrigger, 'English');
  await page.waitForTimeout(200);
  check('inline: string select saves immediately and reflects new choice', (await soundTrigger.getAttribute('data-value')) === 'en' && (await page.evaluate(() => JSON.parse(localStorage.getItem('cw-web-settings-v1') || '{}').SoundLanguageSetting)) === 'en');

  // Option segmented edit directly in the row after jumping via palette.
  await page.keyboard.press('Control+k');
  await page.waitForSelector('dialog[open] .cw-search-field__input');
  await page.waitForTimeout(120);
  await page.keyboard.type('CarrotVision');
  await page.waitForTimeout(200);
  await page.locator('.palette-item').first().click();
  await page.waitForFunction(() => location.hash.startsWith('#/settings/VEHICLE?group=') && location.hash.includes('item=CarrotVisionEnabled'));
  await page.waitForSelector('dialog[open] .setting-dialog');
  await page.keyboard.press('Escape');
  await waitHashStarts(page, '#/settings/VEHICLE?group=');
  await page.waitForTimeout(180);
  const visionRow = page.locator('.setting-row[data-setting="CarrotVisionEnabled"]');
  check('inline: option row renders its segmented control in the list', (await visionRow.locator('.cw-segmented__item').count()) >= 2);
  await visionRow.locator('.cw-segmented__item').filter({ hasText: '켜기' }).click();
  await page.waitForTimeout(200);
  check('inline: segmented option saves immediately and updates pressed item', (await visionRow.locator('.cw-segmented__item[aria-pressed="true"]').innerText()) === '켜기' && (await page.evaluate(() => JSON.parse(localStorage.getItem('cw-web-settings-v1') || '{}').CarrotVisionEnabled)) === 1);

  await page.keyboard.press('Control+k');
  await page.waitForSelector('dialog[open] .cw-search-field__input');
  await page.waitForTimeout(120);
  await page.keyboard.type('zzzzzz');
  await page.waitForTimeout(200);
  check('palette: no results message appears for unknown query', (await page.locator('.palette-empty').innerText()) === '검색 결과가 없습니다.');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(180);
  check('palette: Escape closes dialog', (await page.locator('dialog[open]').count()) === 0);

  // ---------- Settings profiles (localStorage snapshot mock) ----------
  await page.locator('.settings-profiles-trigger').click();
  await page.waitForSelector('dialog[open] .profile-sheet');
  const profileInitial = await page.evaluate(() => ({
    title: document.querySelector('dialog[open] .cw-dialog__title')?.textContent?.trim(),
    builtin: document.querySelector('dialog[open] .profile-row[data-default] .profile-row__name')?.textContent?.trim(),
    compact: Boolean(document.querySelector('dialog[open] .profile-add')) && !document.querySelector('dialog[open] form'),
    rows: document.querySelectorAll('dialog[open] .profile-row:not([data-default])').length,
  }));
  await axe(page, 'profiles dialog');
  await page.locator('dialog[open] .profile-add').click();
  await page.locator('dialog[open] .profile-create__input').fill('테스트 프로필');
  await page.locator('dialog[open] .profile-create .cw-btn--primary').click();
  await page.waitForSelector('dialog[open] .profile-row:not([data-default])');
  await page.waitForTimeout(140);
  const profileCreated = await page.evaluate(() => {
    const profiles = JSON.parse(localStorage.getItem('cw-web-profiles-v1') || '[]');
    const active = localStorage.getItem('cw-web-active-profile-v1');
    const row = document.querySelector('dialog[open] .profile-row:not([data-default])');
    return {
      title: document.querySelector('dialog[open] .cw-dialog__title')?.textContent?.trim(),
      rows: document.querySelectorAll('dialog[open] .profile-row:not([data-default])').length,
      name: row?.querySelector('.profile-row__name')?.textContent?.trim(),
      activeBadge: row?.querySelector('.profile-row__active')?.textContent?.trim(),
      profiles: profiles.length,
      snapshotName: profiles[0]?.name,
      hasValues: Boolean(profiles[0]?.values && Object.keys(profiles[0].values).length > 0),
      activeMatches: Boolean(profiles[0]?.id && active === profiles[0].id),
      formClosed: !document.querySelector('dialog[open] .profile-create'),
      menuClosed: row?.querySelector('.cw-action-menu__trigger')?.getAttribute('aria-expanded') === 'false',
    };
  });
  check('profiles: dialog creates a snapshot, marks it active and persists both profile keys', profileInitial.title === '설정 프로필' && profileInitial.builtin === '기본' && profileInitial.compact && profileInitial.rows === 0 && profileCreated.title === '설정 프로필' && profileCreated.rows === 1 && profileCreated.name === '테스트 프로필' && profileCreated.activeBadge === '적용됨' && profileCreated.profiles === 1 && profileCreated.snapshotName === '테스트 프로필' && profileCreated.hasValues && profileCreated.activeMatches && profileCreated.formClosed && profileCreated.menuClosed, JSON.stringify({ profileInitial, profileCreated }));
  await page.locator('dialog[open] .cw-dialog__head > .cw-icon-btn').click();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.keyboard.press('Control+k');
  await page.waitForSelector('dialog[open] .cw-search-field__input');
  await page.keyboard.type('CarrotVision');
  await page.waitForTimeout(200);
  await page.locator('.palette-item').first().click();
  await page.waitForFunction(() => location.hash.startsWith('#/settings/VEHICLE?group=') && location.hash.includes('item=CarrotVisionEnabled'));
  await page.waitForSelector('dialog[open] .setting-dialog');
  await page.keyboard.press('Escape');
  await waitHashStarts(page, '#/settings/VEHICLE?group=');
  await page.waitForTimeout(180);
  const profileVisionRow = page.locator('.setting-row[data-setting="CarrotVisionEnabled"]');
  await profileVisionRow.locator('.cw-segmented__item').filter({ hasText: '끄기' }).click();
  await page.waitForTimeout(160);
  await page.locator('.settings-profiles-trigger').click();
  await page.waitForSelector('dialog[open] .profile-row:not([data-default])');
  const savedProfile = page.locator('dialog[open] .profile-row:not([data-default])');
  const profileActions = savedProfile.locator('.cw-action-menu__trigger');
  await profileActions.click();
  const firstAction = savedProfile.getByRole('menuitem').first();
  check('profiles: Apply is the first menu item on a changed profile', await firstAction.innerText() === '적용');
  await firstAction.click();
  await page.locator('dialog[open].confirm-action').getByRole('button', { name: '적용', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('dialog[open].confirm-action'));
  await page.waitForTimeout(180);
  const profileApplied = await page.evaluate(() => ({
    storedValue: JSON.parse(localStorage.getItem('cw-web-settings-v1') || '{}').CarrotVisionEnabled,
    pressed: document.querySelector('.setting-row[data-setting="CarrotVisionEnabled"] .cw-segmented__item[aria-pressed="true"]')?.textContent?.trim(),
    toast: [...document.querySelectorAll('[role="status"]')].map((el) => el.textContent?.trim() ?? '').filter(Boolean).join(' | '),
  }));
  check('profiles: applying a snapshot restores current values and reports the changed count', profileApplied.storedValue === 1 && profileApplied.pressed === '켜기' && profileApplied.toast.includes('테스트 프로필') && profileApplied.toast.includes('1개 변경'), JSON.stringify(profileApplied));
  await profileActions.click();
  await page.getByRole('menuitem', { name: '이름 변경', exact: true }).click();
  await page.locator('dialog[open] .profile-rename .profile-create__input').fill('고속도로');
  await page.locator('dialog[open] .profile-rename').getByRole('button', { name: '저장', exact: true }).click();
  await page.waitForTimeout(140);
  const profileRenamed = await page.evaluate(() => ({
    names: JSON.parse(localStorage.getItem('cw-web-profiles-v1') || '[]').map((item) => item.name),
    rowName: document.querySelector('dialog[open] .profile-row:not([data-default]) .profile-row__name')?.textContent?.trim(),
  }));
  await profileActions.click();
  await page.getByRole('menuitem', { name: '삭제', exact: true }).click();
  await page.locator('dialog[open].confirm-action').getByRole('button', { name: '삭제', exact: true }).click();
  await page.locator('.profile-add:focus').waitFor();
  const profileDeleted = await page.evaluate(() => ({
    rows: document.querySelectorAll('dialog[open] .profile-row:not([data-default])').length,
    profiles: JSON.parse(localStorage.getItem('cw-web-profiles-v1') || '[]').length,
    active: localStorage.getItem('cw-web-active-profile-v1'),
    builtin: document.querySelector('dialog[open] .profile-row[data-default] .profile-row__name')?.textContent?.trim(),
  }));
  check('profiles: rename updates the snapshot name and delete clears snapshots and the active profile key', profileRenamed.names.join('/') === '고속도로' && profileRenamed.rowName === '고속도로' && profileDeleted.rows === 0 && profileDeleted.profiles === 0 && profileDeleted.active === null && profileDeleted.builtin === '기본', JSON.stringify({ profileRenamed, profileDeleted }));
  await page.locator('dialog[open] .cw-dialog__head > .cw-icon-btn').click();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));

  // ---------- Logs + System smoke + route titles ----------
  await page.locator('.app-rail__link', { hasText: '로그' }).click();
  await waitHash(page, '#/logs');
  await page.waitForSelector('.logs-card');
  check('logs: rail route renders Settings-pattern header with log actions and dashcam/recording tabs and inline route cards',
    (await page.locator('h1').innerText()) === '로그' &&
      (await page.title()) === '로그 · Carrot Web' &&
      (await page.locator('.logs-header__meta').innerText()) === '12개 기록' &&
      (await page.locator('.app-rail__link[aria-current="page"]').innerText()).includes('로그') &&
      (await page.locator('.logs-card--dashcam').count()) === 6 &&
      (await page.locator('.logs-header .logs-tools .cw-action-menu__trigger').count()) === 1 &&
      (await page.locator('.logs-tabbar .logs-tabs .cw-segmented__item').allInnerTexts()).join('/') === '대시캠/녹화');
  await axe(page, 'logs desktop dark');
  await page.locator('.app-rail__link', { hasText: '시스템' }).click();
  await waitHash(page, '#/system');
  await page.waitForSelector('.system-row');
  check('system: rail route renders 7 task links with derived danger count', (await page.locator('h1').innerText()) === '시스템' && (await page.title()) === '시스템 · Carrot Web' && (await page.locator('.app-rail__link[aria-current="page"]').innerText()).includes('시스템') && (await page.locator('a.system-row').count()) === 7 && (await page.locator('button.system-row[aria-haspopup=dialog]').count()) === 1 && (await page.locator('a.system-row[href="#/system/danger"] .system-row__side').innerText()) === '8개');
  await axe(page, 'system desktop dark');
  await page.locator('.app-rail__link', { hasText: '설정' }).click();
  await waitHash(page, '#/settings');
  await page.waitForSelector('.setting-row');

  await page.evaluate(() => { location.hash = '#/no-such-route'; });
  await waitHash(page, '#/no-such-route');
  await page.waitForSelector('.not-found');
  check('not-found: unknown route shows Korean 404 copy and settings CTA', (await page.locator('.not-found h1').innerText()) === '페이지를 찾을 수 없습니다.' && (await page.locator('.not-found__body').innerText()).includes('요청한 경로가 없습니다') && (await page.getByRole('button', { name: 'Settings로 이동' }).count()) === 1);
  await axe(page, 'not-found light');
  await page.getByRole('button', { name: 'Settings로 이동' }).click();
  await waitHash(page, '#/settings');
  await page.waitForSelector('.setting-row');

  // Restore persistent prefs for reload check: light + English.
  await chooseTheme('light');
  await chooseLocale('English');
  await closePrefs();
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.setting-row');
  check('persistence: English locale and light theme survive reload with localized settings', (await page.locator('h1').innerText()) === 'Settings' && (await page.evaluate(() => document.documentElement.lang)) === 'en' && (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light' && (await page.locator('.settings-cat-section__title').first().innerText()).includes('ATC · Auto Turn') && (await prefsButton.getAttribute('aria-label')) === 'Theme · Language');
  await axe(page, 'settings desktop English light');
  await chooseTheme('dark');
  await chooseLocale('한국어');
  await closePrefs();
  check('persistence: prefs dialog restores Korean locale and dark theme', (await page.locator('h1').innerText()) === '설정' && (await page.evaluate(() => document.documentElement.lang)) === 'ko' && (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark' && (await prefsButton.getAttribute('aria-label')) === '테마 · 언어');

  // ---------- Responsive overflow + mobile ----------
  const overflowBad = [];
  const routes = ['#/settings', '#/settings/DRIVING', '#/drive', '#/logs/replay/seg-1', '#/logs', '#/logs/trips/t1', '#/logs/trips/t3', '#/system', '#/system/update', '#/terminal', '#/system/danger'];
  for (const width of [320, 390, 600, 768, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: width < 700 ? 760 : 900 });
    for (const route of routes) {
      await page.evaluate((hash) => { location.hash = hash; }, route);
      await page.waitForTimeout(170);
      const diff = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (diff > 1) overflowBad.push(`${width} ${route} +${diff}`);
    }
  }
  check('responsive: settings/DRIVING/drive/replay/logs/system × 8 widths (320–1920) no horizontal overflow', overflowBad.length === 0, overflowBad.join('; '));

  await ctx.close();

  const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', locale: 'ko-KR' });
  const mobile = await mobileCtx.newPage();
  mobile.setDefaultTimeout(6000);
  track(mobile, errors);
  await mobile.goto(`${BASE}#/settings`, { waitUntil: 'networkidle' });
  await mobile.waitForSelector('.settings-drill-row');
  const mobileChrome = await mobile.evaluate(() => ({
    rail: getComputedStyle(document.querySelector('.app-rail')).display,
    bottom: getComputedStyle(document.querySelector('.app-bottomnav')).display,
    searchWidth: Math.round(document.querySelector('.app-search').getBoundingClientRect().width),
    searchIconButton: document.querySelector('.app-search')?.classList.contains('cw-icon-btn'),
    searchLabel: document.querySelector('.app-search')?.getAttribute('aria-label'),
    topbarHeight: Math.round(document.querySelector('.app-topbar').getBoundingClientRect().height),
    prefsWidth: Math.round(document.querySelector('.app-theme-toggle').getBoundingClientRect().width),
    prefsLabel: document.querySelector('.app-theme-toggle')?.getAttribute('aria-label'),
    bellWidth: Math.round(document.querySelector('.app-notifications').getBoundingClientRect().width),
    accelerator: document.querySelector('.app-gpu')?.textContent.trim(),
    brandNameWidth: Math.round(document.querySelector('.app-brand__name')?.getBoundingClientRect().width ?? 0),
    localeButtons: document.querySelectorAll('.app-locale-btn').length,
    barOverflow: document.querySelector('.app-topbar').scrollWidth - document.querySelector('.app-topbar').clientWidth,
  }));
  check('mobile 390: rail hidden, bottomnav grid, compact 44px icon controls, topbar 64', mobileChrome.rail === 'none' && mobileChrome.bottom === 'grid' && mobileChrome.searchWidth === 44 && mobileChrome.searchIconButton === true && mobileChrome.searchLabel === '전체 검색 Ctrl K' && mobileChrome.topbarHeight <= 72 && mobileChrome.prefsWidth === 44 && mobileChrome.prefsLabel === '테마 · 언어' && mobileChrome.bellWidth === 44 && mobileChrome.accelerator === 'eGPU' && mobileChrome.brandNameWidth <= 1 && mobileChrome.localeButtons === 0 && mobileChrome.barOverflow <= 1, JSON.stringify(mobileChrome));
  await shot(mobile, 'settings-390-dark');
  await axe(mobile, 'settings mobile dark');
  await mobile.locator('.app-theme-toggle').click();
  await mobile.waitForSelector('dialog[open] .app-prefs-sheet');
  await mobile.waitForTimeout(140);
  const mobilePrefs = await mobile.evaluate(() => {
    const dialog = document.querySelector('dialog[open]');
    const rect = dialog.getBoundingClientRect();
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, w: window.innerWidth, h: window.innerHeight, scrollW: dialog.scrollWidth, clientW: dialog.clientWidth };
  });
  check('mobile 390: prefs dialog fits viewport without horizontal scroll', mobilePrefs.left >= 0 && mobilePrefs.right <= mobilePrefs.w && mobilePrefs.top >= 0 && mobilePrefs.bottom <= mobilePrefs.h && mobilePrefs.scrollW <= mobilePrefs.clientW + 1, JSON.stringify(mobilePrefs));
  await mobile.screenshot({ path: path.join(SHOTS, 'prefs-dialog-390-dark.png') });
  await mobile.keyboard.press('Escape');
  await mobile.waitForFunction(() => !document.querySelector('dialog[open]'));
  await mobile.waitForTimeout(100);
  await mobile.keyboard.press('Control+k');
  await mobile.waitForSelector('dialog[open] .cw-search-field__input');
  await mobile.waitForTimeout(160);
  const mobileDialog = await mobile.evaluate(() => {
    const dialog = document.querySelector('dialog[open]');
    const rect = dialog.getBoundingClientRect();
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, w: window.innerWidth, h: window.innerHeight };
  });
  check('mobile 390: command palette fits viewport', mobileDialog.left >= 0 && mobileDialog.right <= mobileDialog.w && mobileDialog.top >= 0 && mobileDialog.bottom <= mobileDialog.h, JSON.stringify(mobileDialog));
  await axe(mobile, 'command palette mobile dark');
  await mobile.screenshot({ path: path.join(SHOTS, 'palette-390-dark.png') });
  await mobile.keyboard.press('Escape');
  await mobile.waitForTimeout(140);
  await mobileCtx.close();

  const smallCtx = await browser.newContext({ viewport: { width: 320, height: 700 }, colorScheme: 'light', locale: 'ko-KR' });
  const small = await smallCtx.newPage();
  small.setDefaultTimeout(6000);
  track(small, errors);
  await small.goto(`${BASE}#/settings`, { waitUntil: 'networkidle' });
  await small.waitForSelector('.settings-drill-row');
  const smallInfo = await small.evaluate(() => {
    const bar = document.querySelector('.app-topbar');
    const brand = document.querySelector('.app-brand');
    const brandName = document.querySelector('.app-brand__name');
    const rect = bar.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      topbarHeight: Math.round(rect.height),
      barOverflow: bar.scrollWidth - bar.clientWidth,
      brandWidth: Math.round(brand.getBoundingClientRect().width),
      touchTargets: [...bar.querySelectorAll('a, button')].filter((el) => el.getClientRects().length)
        .map((el) => [el.offsetWidth, el.offsetHeight]),
      brandNameClipped: getComputedStyle(brandName).position === 'absolute',
    };
  });
  check('320: topbar stays single row with no bar overflow', smallInfo.overflow <= 1 && smallInfo.topbarHeight <= 72 && smallInfo.barOverflow <= 1 && smallInfo.brandNameClipped, JSON.stringify(smallInfo));
  check('320: topbar retains 44px targets', smallInfo.touchTargets.length >= 4 &&
    smallInfo.touchTargets.every(([w, h]) => w >= 44 && h >= 44), JSON.stringify(smallInfo.touchTargets));
  await shot(small, 'settings-320-light');
  await axe(small, 'settings 320 light');
  await smallCtx.close();

  // ---------- Loading skeleton, error, and retry states via mock gateway ----------
  const loadCtx = await browser.newContext({ viewport: { width: 1024, height: 800 }, colorScheme: 'light', locale: 'ko-KR' });
  const loadPage = await loadCtx.newPage();
  loadPage.setDefaultTimeout(6000);
  track(loadPage, errors);
  await loadPage.addInitScript(() => {
    window.__CW_WEB_MOCK__ = { settingsDelayMs: 700 };
  });
  await loadPage.goto(`${BASE}#/settings`, { waitUntil: 'domcontentloaded' });
  await loadPage.waitForSelector('.page-loading [role="status"]');
  check('loading: skeleton status announces loading before rows arrive', (await loadPage.locator('.page-loading [role="status"]').innerText()).includes('설정을 불러오는 중') && (await loadPage.locator('.settings-skeleton__row').count()) === 6 && (await loadPage.locator('.setting-row').count()) === 0);
  await loadPage.waitForSelector('.setting-row');
  check('loading: delayed snapshot resolves into the catalog', (await loadPage.locator('.setting-row').count()) === 4);
  await loadCtx.close();

  const failCtx = await browser.newContext({ viewport: { width: 1024, height: 800 }, colorScheme: 'light', locale: 'ko-KR' });
  const failPage = await failCtx.newPage();
  failPage.setDefaultTimeout(6000);
  track(failPage, errors);
  await failPage.addInitScript(() => {
    window.__CW_WEB_MOCK__ = { failSettings: true, settingsDelayMs: 10 };
  });
  await failPage.goto(`${BASE}#/settings`, { waitUntil: 'networkidle' });
  await failPage.waitForSelector('.settings-error[role="alert"]');
  check('error: failed snapshot shows alert heading and retry action', (await failPage.locator('.settings-error').innerText()).includes('설정을 불러오지 못했습니다') && (await failPage.getByRole('button', { name: '다시 시도', exact: true }).count()) === 1 && (await failPage.locator('.settings-layout').count()) === 0);
  await axe(failPage, 'settings error state');
  await failPage.evaluate(() => {
    window.__CW_WEB_MOCK__.failSettings = false;
  });
  await failPage.getByRole('button', { name: '다시 시도', exact: true }).click();
  await failPage.waitForSelector('.setting-row');
  check('error: retry recovers into the full catalog', (await failPage.locator('.settings-error').count()) === 0 && (await failPage.locator('.setting-row').count()) === 4 && (await failPage.locator('.settings-cat-link').count()) === catInfo.length &&
    (await failPage.locator('.settings-head .settings-audit-trigger').count()) === 1);
  await failCtx.close();

  // ---------- Logs (legacy-style inline route cards + screen cards) ----------
  const logsCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  const logs = await logsCtx.newPage();
  logs.setDefaultTimeout(6000);
  track(logs, errors);
  await logs.addInitScript(() => {
    window.__CW_WEB_MOCK__ = { logsDelayMs: 10, systemDelayMs: 10, recordingDelayMs: 10 };
  });
  await logs.goto(`${BASE}#/logs`, { waitUntil: 'networkidle' });
  await logs.waitForSelector('.logs-card');
  await logs.waitForTimeout(120);

  const logsInitial = await logs.evaluate(() => {
    const rect = (sel) => {
      const box = document.querySelector(sel)?.getBoundingClientRect();
      return box ? { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height), right: Math.round(box.right), bottom: Math.round(box.bottom) } : null;
    };
    const box = (el) => {
      const b = el?.getBoundingClientRect();
      return b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) } : null;
    };
    const tabs = [...document.querySelectorAll('.logs-header .logs-tabbar .logs-tabs .cw-segmented__item')];
    const first = document.querySelector('.logs-card--dashcam');
    const preview = first?.querySelector('.logs-preview');
    const previewTrigger = first?.querySelector('.logs-preview__menu .cw-action-menu__trigger');
    const rows = [...(first?.querySelectorAll('.logs-segment-tile') ?? [])];
    return {
      title: document.title,
      h1: document.querySelector('h1')?.textContent?.trim(),
      rail: document.querySelector('.app-rail__link[aria-current="page"]')?.textContent?.trim(),
      cardCount: document.querySelectorAll('.logs-card').length,
      badgeCount: document.querySelectorAll('.logs-card .cw-badge').length,
      firstTitle: first?.querySelector('.logs-card__title')?.textContent?.trim(),
      firstMeta: first?.querySelector('.logs-card__meta')?.textContent?.trim(),
      previewLabel: preview?.getAttribute('aria-label'),
      previewHref: preview?.getAttribute('href'),
      previewRect: box(preview),
      previewTrigger: previewTrigger
        ? {
            label: previewTrigger.getAttribute('aria-label'),
            title: previewTrigger.getAttribute('title'),
            haspopup: previewTrigger.getAttribute('aria-haspopup'),
            expanded: previewTrigger.getAttribute('aria-expanded'),
            button: previewTrigger.classList.contains('cw-btn') && previewTrigger.classList.contains('cw-btn--secondary') && previewTrigger.classList.contains('cw-btn--sm'),
            rect: box(previewTrigger),
            insidePreviewWrap: Boolean(previewTrigger.closest('.logs-preview-wrap')),
            nestedInLink: Boolean(previewTrigger.closest('a')),
          }
        : null,
      headerMenuCount: document.querySelectorAll('.logs-header .logs-tools .cw-action-menu__trigger').length,
      headerActionButtons: document.querySelectorAll('.logs-header__actions .cw-btn').length,
      infoActions: first?.querySelectorAll('.logs-card__info .logs-card__actions .cw-btn').length ?? 0,
      segmentInlineActions: first?.querySelectorAll('.logs-segment-tile__actions').length ?? 0,
      sectionTitle: Boolean(first?.querySelector('.logs-section-title')),
      selectionBar: Boolean(first?.querySelector('.logs-card__selection')?.getClientRects().length),
      defaultCheckboxes: first?.querySelectorAll('.logs-segment-tile .cw-checkbox').length ?? 0,
      selectingAttr: first?.hasAttribute('data-selecting') ?? false,
      firstExpanded: first?.getAttribute('data-expanded'),
      rowCount: rows.length,
      rows: rows.map((row) => {
        const main = row.querySelector('.logs-segment-tile__main');
        const menuTrigger = row.querySelector('.logs-segment-tile__menu .cw-action-menu__trigger');
        const checkbox = row.querySelector('.cw-checkbox');
        const input = row.querySelector('.cw-checkbox__input');
        const thumb = row.querySelector('.logs-segment-tile__thumb');
        const cbBox = checkbox?.getBoundingClientRect();
        const mainBox = main?.getBoundingClientRect();
        const thumbBox = thumb?.getBoundingClientRect();
        const menuBox = menuTrigger?.getBoundingClientRect();
        return {
          folder: row.getAttribute('data-segment'),
          title: row.querySelector('.logs-segment-tile__title')?.textContent?.trim(),
          meta: row.querySelector('.logs-segment-tile__meta')?.textContent?.trim(),
          mainTag: main?.tagName,
          mainHeight: Math.round(mainBox?.height ?? 0),
          mainText: main?.innerText.replace(/\s+/g, ' ').trim(),
          menuLabel: menuTrigger?.getAttribute('aria-label'),
          menuWidth: Math.round(menuBox?.width ?? 0),
          menuHeight: Math.round(menuBox?.height ?? 0),
          checkbox: cbBox ? { x: Math.round(cbBox.x), w: Math.round(cbBox.width), h: Math.round(cbBox.height) } : null,
          checkboxLabel: input?.getAttribute('aria-label'),
          checked: input?.checked,
          checkboxBeforeMain: Boolean(cbBox && mainBox && cbBox.right <= mainBox.left && cbBox.left < (thumbBox?.left ?? mainBox.left)),
          rowOverflow: row.scrollWidth - row.clientWidth,
        };
      }),
      recordingAbsent:
        !document.querySelector('.logs-record-toggle') &&
        !document.querySelector('.logs-header .cw-switch') &&
        !document.querySelector('.logs-header .logs-record-trigger') &&
        !document.querySelector('.logs-card--dashcam .logs-card__actions'),
      cardToggleDisplay: first?.querySelector('.logs-card__toggle')
        ? getComputedStyle(first.querySelector('.logs-card__toggle')).display
        : null,
      summaryBlocks: document.querySelectorAll('.logs-summary, .logs-summary-details').length,
      tabbarInHeader:
        Boolean(document.querySelector('.logs-header .logs-tabbar')) &&
        document.querySelectorAll('.logs-page > .logs-tabbar').length === 0,
      filters: tabs.map((b) => ({ text: b.textContent?.trim(), pressed: b.getAttribute('aria-pressed') })),
      tabWidths: tabs.map((tab) => Math.round(tab.getBoundingClientRect().width)),
      tabItemHeights: tabs.map((tab) => Math.round(tab.getBoundingClientRect().height)),
      tabsClass: document.querySelector('.logs-tabs')?.className ?? '',
      tabsHeight: Math.round(document.querySelector('.logs-tabs')?.getBoundingClientRect().height ?? 0),
      layout: {
        header: rect('.logs-header'),
        actions: rect('.logs-header__actions'),
        tabbar: rect('.logs-tabbar'),
        tabs: rect('.logs-tabs'),
        records: rect('.logs-records'),
        firstCard: rect('.logs-card--dashcam'),
      },
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  check(
    'logs: root renders Settings-pattern header with log actions and dashcam/recording tabs, left checkboxes, rule-based route cards and no recording control, badges or drive summary',
    logsInitial.title === '로그 · Carrot Web' &&
      logsInitial.h1 === '로그' &&
      logsInitial.rail === '로그' &&
      logsInitial.cardCount === 6 &&
      logsInitial.badgeCount === 0 &&
      logsInitial.firstTitle === 'd--c4ed939d0d' &&
      logsInitial.firstMeta?.includes('2026.12.19 08:12:04 – 08:24:04') &&
      logsInitial.firstMeta?.includes('12개 구간') &&
      logsInitial.previewLabel === '주행 영상 · d--c4ed939d0d · 재생' &&
      logsInitial.filters.map((f) => f.text).join('/') === '대시캠/녹화' &&
      logsInitial.filters[0].pressed === 'true' &&
      logsInitial.filters[1].pressed === 'false' &&
      logsInitial.headerMenuCount === 1 &&
      logsInitial.headerActionButtons === 0 &&
      logsInitial.recordingAbsent &&
      logsInitial.firstExpanded === 'false' &&
      logsInitial.summaryBlocks === 0 &&
      logsInitial.overflowX <= 1,
    JSON.stringify(logsInitial),
  );
  const logsLayout = logsInitial.layout;
  check(
    'logs header: the dashcam/recording switcher is the only control in the Settings-profile right slot, edge-aligned with 44px items and a separate log menu',
    logsLayout.header &&
      logsLayout.actions &&
      logsLayout.tabbar &&
      logsLayout.tabs &&
      logsLayout.header.h >= 44 &&
      logsLayout.header.h <= 48 &&
      logsLayout.actions.right === logsLayout.header.right &&
      logsLayout.actions.x > logsLayout.header.x + 200 &&
      logsLayout.tabbar.right === logsLayout.actions.right &&
      logsLayout.tabs.right === logsLayout.tabbar.right &&
      Math.abs(logsLayout.tabs.y + logsLayout.tabs.h / 2 - (logsLayout.header.y + logsLayout.header.h / 2)) <= 1 &&
      logsInitial.tabsClass.includes('cw-segmented--sm') &&
      logsInitial.tabsClass.includes('logs-tabs') &&
      logsInitial.tabWidths.length === 2 &&
      logsInitial.tabWidths[0] === logsInitial.tabWidths[1] &&
      logsInitial.tabsHeight === 46 &&
      logsInitial.tabItemHeights.every((h) => h >= 44) &&
      logsInitial.tabbarInHeader &&
      logsLayout.tabs.x === logsLayout.tabbar.x &&
      logsLayout.tabs.w === logsLayout.tabbar.w &&
      logsLayout.tabs.h === 46 &&
      logsLayout.tabs.y >= logsLayout.header.y &&
      logsLayout.tabs.bottom <= logsLayout.header.bottom &&
      logsLayout.records.y >= logsLayout.header.bottom + 8 &&
      logsLayout.firstCard.w === logsLayout.header.w,
    JSON.stringify({ widths: logsInitial.tabWidths, itemHeights: logsInitial.tabItemHeights, height: logsInitial.tabsHeight, className: logsInitial.tabsClass, layout: logsLayout }),
  );
  const initialPreviewTrigger = logsInitial.previewTrigger;
  check(
    'logs preview: 44px overflow menu trigger sits in the preview top-right corner with menu semantics while the preview stays the direct replay link',
    initialPreviewTrigger &&
      initialPreviewTrigger.label === '더보기' &&
      initialPreviewTrigger.title === '더보기' &&
      initialPreviewTrigger.haspopup === 'menu' &&
      initialPreviewTrigger.expanded === 'false' &&
      initialPreviewTrigger.button &&
      initialPreviewTrigger.rect.w === 44 &&
      initialPreviewTrigger.rect.h === 44 &&
      initialPreviewTrigger.insidePreviewWrap &&
      !initialPreviewTrigger.nestedInLink &&
      logsInitial.previewRect &&
      initialPreviewTrigger.rect.right <= logsInitial.previewRect.right &&
      initialPreviewTrigger.rect.x >= logsInitial.previewRect.x + 100 &&
      logsInitial.previewHref === '#/logs?video=seg-1',
    JSON.stringify({ previewTrigger: initialPreviewTrigger, previewRect: logsInitial.previewRect }),
  );
  check(
    'logs route card: every segment row shows an always-visible 44px checkbox on the left, 44px play button and 44px row menu with real 60s folders, with a persistent selection bar',
    logsInitial.infoActions === 0 &&
      logsInitial.segmentInlineActions === 0 &&
      !logsInitial.sectionTitle &&
      logsInitial.selectionBar &&
      !logsInitial.selectingAttr &&
      logsInitial.defaultCheckboxes === firstTripTimes.length &&
      logsInitial.rowCount === firstTripTimes.length &&
      logsInitial.rows.every((row, index) => {
        const times = firstTripTimes;
        return (
          row.folder === `0000000d--c4ed939d0d--${index}` &&
          row.meta === `구간 ${index + 1} · 1:00` &&
          row.title === times[index] &&
          row.mainTag === 'BUTTON' &&
          row.mainHeight >= 44 &&
          row.mainText.includes(times[index]) &&
          row.mainText.includes(row.meta) &&
          row.mainText.includes('재생') &&
          row.menuLabel === `구간 ${times[index]} 작업 메뉴` &&
          row.menuWidth === 44 &&
          row.menuHeight === 44 &&
          row.checkbox &&
          row.checkbox.w === 44 &&
          row.checkbox.h === 44 &&
          row.checkboxBeforeMain &&
          row.checked === false &&
          row.checkboxLabel === `구간 ${times[index]} 선택` &&
          row.rowOverflow <= 1
        );
      }),
    JSON.stringify(logsInitial.rows),
  );

  await shot(logs, 'logs-1440-dark');
  await axe(logs, 'logs desktop dark');

  // Preview menu
  const firstCard = logs.locator('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"]');
  const previewTrigger = firstCard.locator('.logs-preview__menu .cw-action-menu__trigger');
  await previewTrigger.click();
  const previewMenu = await readActionMenu(logs, '.logs-preview__menu');
  const previewViewport = await logs.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
  check(
    'logs preview menu: opens with Drive summary/Send/Download only, 44px text items and one separator before transfers',
    previewMenu.role === 'menu' &&
      previewMenu.label === '작업 메뉴' &&
      previewMenu.items.map((i) => i.text).join('/') === '주행 요약/전송/다운로드' &&
      previewMenu.items.every((i) => i.height >= 44 && i.tabindex === '-1') &&
      previewMenu.separators === 1 &&
      previewMenu.rect &&
      previewMenu.rect.left >= 0 &&
      previewMenu.rect.right <= previewViewport.w &&
      previewMenu.rect.top >= 0 &&
      previewMenu.rect.bottom <= previewViewport.h &&
      previewMenu.overflowX <= 1 &&
      previewMenu.activeRole === 'menuitem' &&
      previewMenu.activeText === '주행 요약' &&
      (await previewTrigger.getAttribute('aria-expanded')) === 'true',
    JSON.stringify(previewMenu),
  );
  await shot(logs, 'logs-preview-menu-1440-dark');
  await axe(logs, 'logs preview menu dark');
  await closeActionMenu(logs);
  check('logs preview menu: Escape closes and restores focus to the trigger', await previewTrigger.evaluate((el) => document.activeElement === el && el.getAttribute('aria-expanded') === 'false'));

  await previewTrigger.click();
  await logs.waitForSelector('.logs-preview__menu .cw-action-menu__panel[data-positioned="true"]');
  await logs.waitForTimeout(180);
  await logs.locator('.logs-preview__menu [role="menuitem"]').filter({ hasText: '전송' }).click();
  await logs.waitForSelector('dialog[open].log-send');
  await logs.waitForTimeout(140);
  check(
    'logs route send: preview menu Send opens transfer sheet for all 12 dashcam segments with scope option',
    (await logs.locator('dialog[open] .log-send__summary').innerText()) === '12개 구간 · 파일 24개' &&
      (await logs.locator('dialog[open] .log-send__scope .cw-radio__label').last().innerText()) === '모든 파일' &&
      (await logs.locator('.logs-preview__menu .cw-action-menu__panel').count()) === 0,
    await logs.locator('dialog[open] .log-send__summary').innerText(),
  );
  await logs.keyboard.press('Escape');
  await waitDialogClosed(logs);

  await previewTrigger.click();
  await logs.waitForSelector('.logs-preview__menu .cw-action-menu__panel[data-positioned="true"]');
  await logs.waitForTimeout(180);
  await logs.locator('.logs-preview__menu [role="menuitem"]').filter({ hasText: '다운로드' }).click();
  await logs.locator('dialog[open].log-download').waitFor();
  const tripDownload = logs.locator('dialog[open].log-download');
  check('logs route download: all three file types, without time inputs',
    (await tripDownload.locator('.log-download__summary').innerText()) === '12개 구간 · 파일 24개' &&
    (await tripDownload.getByRole('heading', { name: '선택 다운로드' }).count()) === 1 &&
    (await tripDownload.getByRole('checkbox', { checked: true }).count()) === 3 &&
    (await tripDownload.locator('input:not([type=checkbox])').count()) === 0);
  await logs.keyboard.press('Escape');
  await waitDialogClosed(logs);

  // Row menu
  const rowTrigger = firstCard.locator('.logs-segment-tile__menu .cw-action-menu__trigger').first();
  await rowTrigger.click();
  const rowMenu = await readActionMenu(logs, '.logs-segment-tile__menu');
  check(
    'logs segment menu: row overflow exposes Play and Analysis, then Send and Download, with 44px items',
    rowMenu.role === 'menu' &&
      rowMenu.label === '작업 메뉴' &&
      rowMenu.items.map((i) => i.text).join('/') === '재생/분석/전송/다운로드' &&
      rowMenu.items.every((i) => i.height >= 44) &&
      rowMenu.separators === 1 &&
      rowMenu.rect &&
      rowMenu.rect.left >= 0 &&
      rowMenu.rect.right <= previewViewport.w &&
      rowMenu.rect.top >= 0 &&
      rowMenu.rect.bottom <= previewViewport.h &&
      rowMenu.overflowX <= 1 &&
      rowMenu.activeText === '재생',
    JSON.stringify(rowMenu),
  );
  await shot(logs, 'logs-row-menu-1440-dark');
  await axe(logs, 'logs row menu dark');
  await closeActionMenu(logs);
  check('logs segment menu: Escape closes and restores focus to the row trigger', await rowTrigger.evaluate((el) => document.activeElement === el && el.getAttribute('aria-expanded') === 'false'));

  await rowTrigger.click();
  await logs.waitForSelector('.logs-segment-tile__menu .cw-action-menu__panel[data-positioned="true"]');
  await logs.waitForTimeout(180);
  await logs.locator('.logs-segment-tile__menu [role="menuitem"]').first().click();
  const checkSegmentVideo = async (index, start, focus) => {
    await waitHash(logs, '#/logs?video=seg-' + (index + 1));
    const popup = logs.locator('dialog[open].log-player');
    await popup.locator('.cw-media-controls__play[aria-label="일시정지"]').waitFor();
    check('logs: play opens one minute of video without analysis at ' + start,
      (await popup.locator('.cw-dialog__title').textContent()).endsWith(start) &&
      (await popup.locator('video').evaluate((v) => v.duration)) === 60 &&
      (await popup.locator('.replay-side').count()) === 0);
    await popup.locator('.cw-dialog__head > .cw-icon-btn').click();
    await waitHash(logs, '#/logs');
    check('logs: closing playback returns focus to the opener at ' + start, await focus.evaluate((button) => button.matches(':focus')));
  };
  await checkSegmentVideo(0, '08:12', rowTrigger);
  await firstCard.locator('.logs-segment-tile__main').nth(1).click();
  await checkSegmentVideo(1, '08:13', firstCard.locator('.logs-segment-play').nth(1));
  await rowTrigger.click();
  await logs.waitForSelector('.logs-segment-tile__menu .cw-action-menu__panel[data-positioned="true"]');
  await logs.waitForTimeout(180);
  await logs.locator('.logs-segment-tile__menu [role="menuitem"]').filter({ hasText: '다운로드' }).click();
  await logs.locator('dialog[open].log-download .log-download__single').waitFor();
  check('logs segment actions: row menu offers individual files including two unavailable angles',
    (await logs.locator('dialog[open] .log-download__single button').count()) === 6 &&
    (await logs.locator('dialog[open] .log-download__single button:disabled').count()) === 2);
  await logs.keyboard.press('Escape');
  await waitDialogClosed(logs);

  // The toolbar stays above the rows. Selection only changes its state.
  const segmentTiles = firstCard.locator('.logs-segment-tile');
  await segmentTiles.nth(0).locator('.cw-checkbox').click();
  await logs.waitForFunction(() => document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-selection__count')?.textContent?.trim() === '1개 선택');
  const selectionState = await firstCard.evaluate((card) => ({
    bar: Boolean(card.querySelector('.logs-card__selection')),
    selectingAttr: card.hasAttribute('data-selecting'),
    mixed: card.querySelector('.logs-selection__all input')?.indeterminate,
    count: card.querySelector('.logs-selection__count')?.textContent?.trim(),
    checked: [...card.querySelectorAll('.logs-segment-tile .cw-checkbox__input')].map((input) => input.checked),
    selectedRows: card.querySelectorAll('.logs-segment-tile[data-selected="true"]').length,
    buttons: [...card.querySelectorAll('.logs-card__selection .cw-btn')].map((b) => ({
      text: b.getAttribute('aria-label'),
      height: Math.round(b.getBoundingClientRect().height),
      disabled: b.disabled,
    })),
    checkboxes: card.querySelectorAll('.logs-segment-tile .cw-checkbox').length,
    rowMenus: card.querySelectorAll('.logs-segment-tile__menu').length,
    rowMainButtons: card.querySelectorAll('button.logs-segment-tile__main').length,
  }));
  check(
    'logs selection: checking a left row checkbox activates the persistent toolbar with 44px actions while row play buttons and row menus stay in place',
    selectionState.bar &&
      !selectionState.selectingAttr &&
      selectionState.count === '1개 선택' &&
      selectionState.checked.every((value, index) => value === (index === 0)) &&
      selectionState.selectedRows === 1 &&
      selectionState.checkboxes === firstTripTimes.length &&
      selectionState.rowMenus === firstTripTimes.length &&
      selectionState.rowMainButtons === firstTripTimes.length &&
      selectionState.buttons.map((b) => b.text).join('/') === '선택 전송/선택 다운로드/선택 해제' &&
      selectionState.buttons.every((b) => b.height >= 44 && !b.disabled) &&
      selectionState.mixed,
    JSON.stringify(selectionState),
  );
  await shot(logs, 'logs-selection-1440-dark');
  await axe(logs, 'logs selection bar dark');

  await firstCard.locator('.logs-selection__all').filter({ hasText: '전체 선택' }).click();
  await logs.waitForFunction(() => document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-selection__count')?.textContent?.trim() === '12개 선택');
  const allSelectedState = await firstCard.evaluate((card) => ({
    count: card.querySelector('.logs-selection__count')?.textContent?.trim(),
    toggleText: card.querySelector('.logs-selection__all')?.textContent?.trim(),
    masterChecked: card.querySelector('.logs-selection__all input')?.checked,
    checked: [...card.querySelectorAll('.logs-segment-tile .cw-checkbox__input')].map((input) => input.checked),
  }));
  check('logs selection: Select all marks every checkbox and switches the toggle to Deselect all', allSelectedState.count === '12개 선택' && allSelectedState.toggleText === '전체 해제' && allSelectedState.masterChecked && allSelectedState.checked.length === firstTripTimes.length && allSelectedState.checked.every(Boolean), JSON.stringify(allSelectedState));
  await firstCard.locator('.logs-selection__all').filter({ hasText: '전체 해제' }).click();
  await logs.waitForFunction(() => !!document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-card__selection .logs-selection__send:disabled'));
  await logs.waitForTimeout(120);
  const clearedState = await firstCard.evaluate((card) => ({
    bar: Boolean(card.querySelector('.logs-card__selection')),
    checked: [...card.querySelectorAll('.logs-segment-tile .cw-checkbox__input')].every((input) => !input.checked),
    checkboxes: card.querySelectorAll('.logs-segment-tile .cw-checkbox').length,
    focusedCheckbox: document.activeElement?.classList.contains('cw-checkbox__input') ?? false,
  }));
  check('logs selection: Deselect all clears every checkbox, resets the toolbar and returns focus to the first row checkbox', clearedState.bar && clearedState.checked && clearedState.checkboxes === firstTripTimes.length && clearedState.focusedCheckbox, JSON.stringify(clearedState));

  await segmentTiles.nth(0).locator('.cw-checkbox').click();
  await segmentTiles.nth(1).locator('.cw-checkbox').click();
  await logs.waitForFunction(() => document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-selection__count')?.textContent?.trim() === '2개 선택');
  await firstCard.locator('.logs-card__selection').getByRole('button', { name: '선택 전송' }).click();
  await logs.waitForSelector('dialog[open].log-send');
  await logs.waitForTimeout(160);
  const selectedSend = await logs.evaluate(() => ({
    summary: document.querySelector('dialog[open] .log-send__summary')?.textContent?.trim(),
    server: document.querySelector('dialog[open] .log-send__server bdi')?.textContent,
    hitMin: Math.min(...[...document.querySelectorAll('dialog[open] .cw-radio')].map((el) => Math.round(el.getBoundingClientRect().height))),
    scopes: [...document.querySelectorAll('dialog[open] .cw-radio__label')].map((el) => el.textContent?.trim()),
  }));
  check('logs selected send: configured server and two 44px file scopes', selectedSend.summary === '2개 구간 · 파일 4개' &&
    selectedSend.server === uploadServer && selectedSend.scopes.join('/') === '기본 파일/모든 파일' &&
    selectedSend.hitMin >= 44, JSON.stringify(selectedSend));
  await axe(logs, 'logs selected send dialog dark');
  await logs.locator('dialog[open] .cw-radio').nth(1).click();
  await logs.locator('dialog[open] .cw-dialog__foot .cw-btn--primary').click();
  await waitDialogClosed(logs);
  await waitToast(logs, '모의 전송 · 2개 구간 → ' + uploadHost + ' · 모든 파일');
  await logs.waitForFunction(() => !!document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-card__selection .logs-selection__send:disabled'));
  await logs.waitForTimeout(140);
  check('logs selected send: confirming reports simulated toast, clears selection and keeps the always-visible checkboxes/menus with focus on first checkbox', await logs.evaluate(() => document.querySelector('.cw-toast')?.textContent?.includes('2개 구간 → ') && document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-card__selection .logs-selection__send:disabled') && document.querySelectorAll('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-segment-tile .cw-checkbox').length === 12 && [...document.querySelectorAll('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-segment-tile .cw-checkbox__input')].every((input) => !input.checked) && document.querySelectorAll('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-segment-tile__menu').length === 12 && document.activeElement?.classList.contains('cw-checkbox__input')));

  await segmentTiles.nth(0).locator('.cw-checkbox').click();
  await logs.waitForFunction(() => document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-selection__count')?.textContent?.trim() === '1개 선택');
  await firstCard.locator('.logs-card__selection').getByRole('button', { name: '선택 다운로드' }).click();
  const exportDialog = logs.locator('dialog[open].log-download');
  await exportDialog.waitFor();
  await exportDialog.getByRole('checkbox', { name: '전체 로그' }).press('Space');
  check('logs selected download: one available camera clip',
    (await exportDialog.locator('.log-download__summary').innerText()) === '1개 구간 · 파일 1개');
  const [videoDownload] = await Promise.all([
    logs.waitForEvent('download'),
    exportDialog.getByRole('button', { name: '다운로드', exact: true }).click(),
  ]);
  const videoSample = readFileSync(await videoDownload.path());
  await logs.waitForFunction(() => !!document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-card__selection .logs-selection__send:disabled'));
  await logs.waitForTimeout(140);
  check('logs selection download: selected download saves a single MP4, clears selection and returns focus to the first row checkbox', videoDownload.suggestedFilename().endsWith('.mp4') && videoSample.toString('ascii', 4, 8) === 'ftyp' && await logs.evaluate(() => document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-card__selection .logs-selection__send:disabled') && document.querySelectorAll('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-segment-tile .cw-checkbox').length === 12 && document.activeElement?.classList.contains('cw-checkbox__input')));

  await segmentTiles.nth(1).locator('.cw-checkbox').click();
  await logs.waitForFunction(() => document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-selection__count')?.textContent?.trim() === '1개 선택');
  await firstCard.locator('.logs-card__selection').getByRole('button', { name: '선택 해제' }).click();
  await logs.waitForFunction(() => !!document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-card__selection .logs-selection__send:disabled'));
  await logs.waitForTimeout(140);
  check('logs selection cancel: Cancel clears the checked rows, resets the toolbar and restores focus to the first row checkbox', await firstCard.evaluate((card) => card.querySelector('.logs-card__selection .logs-selection__send:disabled') && card.querySelectorAll('.logs-segment-tile .cw-checkbox').length === 12 && [...card.querySelectorAll('.logs-segment-tile .cw-checkbox__input')].every((input) => !input.checked) && card.querySelectorAll('.logs-segment-tile__menu').length === 12 && (document.activeElement?.classList.contains('cw-checkbox__input') ?? false)));

  await previewTrigger.focus();
  await logs.keyboard.press('ArrowDown');
  await logs.waitForSelector('.logs-preview__menu .cw-action-menu__panel[data-positioned="true"]');
  await logs.waitForTimeout(180);
  const keyOpen = await logs.evaluate(() => ({ expanded: document.querySelector('.logs-preview__menu .cw-action-menu__trigger')?.getAttribute('aria-expanded'), active: document.activeElement?.textContent?.trim(), role: document.activeElement?.getAttribute('role') }));
  await logs.keyboard.press('ArrowDown');
  const keyNext = await logs.evaluate(() => document.activeElement?.textContent?.trim());
  await logs.keyboard.press('End');
  const keyLast = await logs.evaluate(() => document.activeElement?.textContent?.trim());
  await logs.keyboard.press('Home');
  const keyFirst = await logs.evaluate(() => document.activeElement?.textContent?.trim());
  await logs.keyboard.press('Escape');
  await logs.waitForFunction(() => !document.querySelector('.cw-action-menu__panel'));
  check('logs preview menu keyboard: ArrowDown opens and focuses first item, arrows/Home/End cycle and Escape restores trigger focus', keyOpen.expanded === 'true' && keyOpen.role === 'menuitem' && keyOpen.active === '주행 요약' && keyNext === '전송' && keyLast === '다운로드' && keyFirst === '주행 요약' && await previewTrigger.evaluate((el) => document.activeElement === el), JSON.stringify({ keyOpen, keyNext, keyLast, keyFirst }));
  await previewTrigger.click();
  await logs.waitForSelector('.logs-preview__menu .cw-action-menu__panel[data-positioned="true"]');
  await logs.waitForTimeout(120);
  await logs.locator('.logs-header__title').click();
  await logs.waitForFunction(() => !document.querySelector('.cw-action-menu__panel'));
  check('logs preview menu: outside click closes the menu', (await previewTrigger.getAttribute('aria-expanded')) === 'false');

  await firstCard.locator('.logs-preview').click();
  await waitHash(logs, '#/logs?video=seg-1');
  await logs.locator('.log-player .cw-media-controls__play[aria-label="일시정지"]').waitFor();
  await logs.locator('.log-player .cw-media-controls__play').click();
  await logs.locator('.log-player__menu .cw-action-menu__trigger').click();
  await logs.locator('.log-player__menu').getByRole('menuitemcheckbox', { name: '분석' }).click();
  await logs.locator('.log-player .replay-event__jump').first().waitFor();
  check('logs replay: preview opens the requested clip and can reveal analysis',
    (await logs.locator('.log-player__segments [role=combobox]').innerText()).trim() === '1 / 12' &&
    (await logs.title()) === '로그 · Carrot Web');
  check('logs replay: Logs stays current in the desktop rail',
    await logs.locator('.app-rail__link[aria-current="page"]').getAttribute('href') === '#/logs');
  await axe(logs, 'dashcam video with replay analysis');
  await logs.keyboard.press('Escape');
  await waitHash(logs, '#/logs');
  await logs.goto(`${BASE}#/logs/trips/t1`, { waitUntil: 'networkidle' });
  await logs.waitForSelector('.logs-card');
  check('logs compat: legacy detail URL renders the inline root route cards', (await logs.locator('.logs-card--dashcam').count()) === 6 && (await logs.locator('.logs-tabs .cw-segmented__item[aria-pressed="true"]').innerText()) === '대시캠' && (await logs.title()) === '로그 · Carrot Web' && (await logs.locator('.logs-tools .cw-action-menu__trigger').count()) === 1, await logs.title());

  // Filter tabs + one compact header menu
  await logs.locator('.logs-tabs .cw-segmented__item').filter({ hasText: '녹화' }).click();
  await waitHash(logs, '#/logs?filter=screen');
  await logs.waitForFunction(() => document.querySelectorAll('.logs-card--screen').length === 8 && document.querySelector('.logs-card--screen .logs-card__title')?.textContent?.trim() === '20261219-075500.mp4');
  await logs.waitForTimeout(100);
  check('logs filter: recording tab syncs ?filter=screen, shows timestamp-named cards and keeps one top menu trigger', (await logs.locator('.logs-card--screen .logs-card__title').allInnerTexts()).slice(0, 2).join('/') === '20261219-075500.mp4/20261218-211000.mp4' && (await logs.locator('.logs-tabs .cw-segmented__item[aria-pressed="true"]').innerText()) === '녹화' && (await logs.locator('.logs-tabs .cw-segmented__item').allInnerTexts()).join('/') === '대시캠/녹화' && (await logs.locator('.logs-tools .cw-action-menu__trigger').count()) === 1);
  await logs.evaluate(() => { location.hash = '#/logs?filter=dashcam'; });
  await logs.waitForFunction(() => location.hash === '#/logs?filter=dashcam' && document.querySelectorAll('.logs-card--dashcam').length === 6);
  check('logs filter: dashcam query from URL selects the dashcam tab and route cards', (await logs.locator('.logs-card--dashcam .logs-card__title').allInnerTexts()).slice(0, 2).join('/') === 'd--c4ed939d0d/c--7a1f8b2c4e' && (await logs.locator('.logs-tabs .cw-segmented__item[aria-pressed="true"]').innerText()) === '대시캠');
  await logs.evaluate(() => { location.hash = '#/logs?filter=invalid&sort=invalid'; });
  await logs.waitForFunction(() => location.hash === '#/logs?filter=invalid&sort=invalid' && document.querySelectorAll('.logs-card--dashcam').length === 6 && document.querySelector('.logs-card--dashcam .logs-card__title')?.textContent?.trim() === 'd--c4ed939d0d');
  check('logs filter: unknown query values fall back to dashcam newest-first with no All option and one header menu', (await logs.locator('.logs-tabs .cw-segmented__item[aria-pressed="true"]').innerText()) === '대시캠' && (await logs.locator('.logs-tabs .cw-segmented__item').allInnerTexts()).join('/') === '대시캠/녹화' && (await logs.locator('.logs-card--dashcam .logs-card__title').first().innerText()) === 'd--c4ed939d0d' && (await logs.locator('.logs-tools .cw-action-menu__trigger').count()) === 1);
  await logs.locator('.logs-tabs .cw-segmented__item').filter({ hasText: '대시캠' }).click();
  await waitHash(logs, '#/logs');
  await logs.waitForFunction(() => document.querySelectorAll('.logs-card--dashcam').length === 6);

  check('logs: no recording control or app REC badge exists in Logs', await logs.evaluate(() => !document.querySelector('.logs-record-toggle') && !document.querySelector('.logs-header .cw-switch') && !document.querySelector('.logs-header .logs-record-trigger') && !document.querySelector('.logs-tabbar .logs-menu-trigger') && !document.querySelector('.logs-card--dashcam .logs-card__actions') && !document.querySelector('.app-rec') && localStorage.getItem('cw-web-screen-record-v1') === null));

  // Screen recording cards
  await logs.locator('.logs-tabs .cw-segmented__item').filter({ hasText: '녹화' }).click();
  await waitHash(logs, '#/logs?filter=screen');
  await logs.waitForFunction(() => document.querySelectorAll('.logs-card--screen').length === 8 && document.querySelector('.logs-card--screen .logs-card__title')?.textContent?.trim() === '20261219-075500.mp4');
  await logs.waitForTimeout(100);
  const sample = readFileSync(path.join(HERE, '../src/entities/logs/media/graphs.mp4'));
  const sampleSize = (sample.byteLength / 1024).toFixed(1) + ' KB';
  const checkRecordings = async (tab, downloadLabel, moreLabel, infoLabel) => {
    const cards = tab.locator('.logs-card--screen');
    const first = cards.first();
    const menu = first.locator('.logs-screen-card__menu .cw-action-menu__trigger');
    const state = await cards.evaluateAll((list) => list.map((card) => {
      const thumb = card.querySelector('.logs-screen-card__thumb');
      const download = card.querySelector('a[download]');
      const more = card.querySelector('.cw-action-menu__trigger');
      return {
        title: card.querySelector('.logs-card__title').textContent.trim(),
        meta: card.querySelector('.logs-card__meta').textContent,
        filename: download.download, label: download.textContent.trim(),
        thumb: [thumb.offsetWidth, thumb.offsetHeight],
        downloadHeight: download.offsetHeight, moreLabel: more.ariaLabel,
        menu: [more.offsetWidth, more.offsetHeight],
        controls: card.querySelectorAll('.logs-screen-card__actions .cw-btn').length,
        fields: card.querySelectorAll('dialog.logs-file-dialog .logs-kv__row').length,
        unexpected: card.querySelectorAll('dialog[open], .cw-badge, .logs-info-trigger, .logs-screen-card__send, .log-send, .logs-file-details, :scope > .logs-kv').length,
        fits: card.scrollWidth <= card.clientWidth + 1,
      };
    }));
    check('logs recordings: playable thumbnail, Download and More · ' + downloadLabel,
      state.length === 8 && state.slice(0, 2).map((c) => c.title).join('/') === '20261219-075500.mp4/20261218-211000.mp4' &&
      state[0].meta.includes('2026-12-19 07:55') && state[0].meta.includes(sampleSize) &&
      state[1].meta.includes('2026-12-18 21:10') && state.every((card) =>
        card.fits && card.thumb[0] >= 96 && card.thumb[1] >= 56 && card.meta.includes('MP4') &&
        card.filename === card.title && card.label === downloadLabel && card.downloadHeight >= 44 &&
        card.moreLabel === moreLabel && card.menu.every((n) => n === 44) &&
        card.controls === 2 && card.unexpected === 0 && card.fields === 8), JSON.stringify(state));
    await menu.click();
    await first.getByRole('menuitem', { name: infoLabel, exact: true }).click();
    return menu;
  };
  await shot(logs, 'logs-screen-1440-dark');
  const firstScreen = logs.locator('.logs-card--screen').first();
  const infoTrigger = await checkRecordings(logs, '다운로드', '더보기', '파일 정보');
  const infoDialog = await readFileInfoDialog(logs);
  check(
    'logs file info popup: File info menu item opens a dialog with 8 probe metadata rows in two columns, 44px close controls and viewport fitting',
    infoDialog.title === '파일 정보' &&
      infoDialog.name === '20261219-075500.mp4' &&
      infoDialog.rows.length === 8 &&
      infoDialog.rows.join('|') === '길이 0:42|해상도 1280 × 720|FPS 30|프레임 1260|크기 ' + sampleSize + '|코덱 H.264|형식 MP4|녹화 시각 2026-12-19 07:55' &&
      infoDialog.rowRects[0].y === infoDialog.rowRects[1].y &&
      infoDialog.rowRects[0].x !== infoDialog.rowRects[1].x &&
      infoDialog.footer.length === 1 &&
      infoDialog.footer[0].text === '닫기' &&
      infoDialog.footer[0].h >= 44 &&
      infoDialog.closeBox?.w === 44 &&
      infoDialog.closeBox?.h === 44 &&
      infoDialog.rect &&
      infoDialog.rect.left >= 0 &&
      infoDialog.rect.right <= infoDialog.viewport.w &&
      infoDialog.rect.top >= 0 &&
      infoDialog.rect.bottom <= infoDialog.viewport.h &&
      infoDialog.overflowX <= 1 &&
      infoDialog.dialogOverflow <= 1 &&
      infoDialog.focusedInside &&
      (await infoTrigger.getAttribute('aria-expanded')) === 'false',
    JSON.stringify(infoDialog),
  );
  await shot(logs, 'logs-screen-info-1440-dark');
  await axe(logs, 'logs file info dialog dark');
  await logs.keyboard.press('Escape');
  await waitDialogClosed(logs);
  await logs.waitForTimeout(140);
  check('logs file info popup: Escape closes the dialog, restores focus to the overflow trigger and leaves the card list unchanged', await infoTrigger.evaluate((el) => document.activeElement === el && el.getAttribute('aria-expanded') === 'false') && (await logs.locator('.logs-card--screen').count()) === 8 && (await logs.locator('dialog[open]').count()) === 0);
  await axe(logs, 'logs screen cards dark');

  const [download] = await Promise.all([
    logs.waitForEvent('download'), firstScreen.locator('a[download]').click(),
  ]);
  const artifact = readFileSync(await download.path());
  check('logs recording: the downloaded MP4 matches its displayed name and size',
    download.suggestedFilename() === infoDialog.name && artifact.toString('ascii', 4, 8) === 'ftyp' && artifact.equals(sample) &&
    infoDialog.rows.includes('크기 ' + (artifact.byteLength / 1024).toFixed(1) + ' KB'));
  await firstScreen.locator('.logs-screen-card__thumb').click();
  await logs.waitForFunction(() => document.querySelector('dialog[open] video')?.currentTime > 0);
  const player = logs.locator('dialog[open].log-player');
  await player.locator('.cw-media-controls__play').click();
  await player.locator('input[type=range]').press('Home');
  await player.locator('input[type=range]').press('ArrowRight');
  await logs.waitForFunction(() => document.querySelector('dialog[open] video')?.currentTime === 1);
  check('logs recording: the shared keyboard timeline seeks the paused video',
    await player.locator('video').evaluate((v) => v.paused && v.duration === 42 && v.videoWidth === 1280));
  await shot(logs, 'logs-player-1440-dark');
  await axe(logs, 'logs recording player');
  await logs.keyboard.press('Escape');
  await waitDialogClosed(logs);
  await firstScreen.locator('.logs-screen-card__thumb:focus').waitFor();

  const screenMenuTrigger = firstScreen.locator('.logs-screen-card__menu .cw-action-menu__trigger');
  await screenMenuTrigger.click();
  const screenActionMenu = await readActionMenu(logs, '.logs-screen-card__menu');
  check('logs screen menu: overflow exposes File info and danger Delete with separator and 44px items within the viewport', screenActionMenu.role === 'menu' && screenActionMenu.label === '작업 메뉴' && screenActionMenu.items.map((i) => i.text).join('/') === '파일 정보/삭제' && screenActionMenu.items[1].tone === 'danger' && screenActionMenu.items.every((i) => i.height >= 44) && screenActionMenu.separators === 1 && screenActionMenu.rect && screenActionMenu.rect.left >= 0 && screenActionMenu.rect.right <= previewViewport.w && screenActionMenu.rect.top >= 0 && screenActionMenu.rect.bottom <= previewViewport.h && screenActionMenu.overflowX <= 1, JSON.stringify(screenActionMenu));
  await shot(logs, 'logs-screen-menu-1440-dark');
  await axe(logs, 'logs screen menu dark');
  await logs.locator('.logs-screen-card__menu [role="menuitem"]').filter({ hasText: '삭제' }).click();
  await logs.waitForSelector('dialog[open].confirm-action');
  check('logs screen delete: recording identifies the file and explains local removal and recovery', (await logs.locator('dialog[open] .cw-dialog__title').innerText()) === '기록 삭제' && (await logs.locator('dialog[open] .confirm-action__message').innerText()) === `이 탭에서 ‘${infoDialog.name}’ 녹화를 삭제합니다. 로그 작업 메뉴에서 복원할 수 있습니다.`);
  await logs.keyboard.press('Escape');
  await waitDialogClosed(logs);
  await screenMenuTrigger.click();
  await logs.waitForSelector('.logs-screen-card__menu .cw-action-menu__panel[data-positioned="true"]');
  await logs.waitForTimeout(180);
  await logs.locator('.logs-screen-card__menu [role="menuitem"]').filter({ hasText: '삭제' }).click();
  await logs.waitForSelector('dialog[open].confirm-action');
  await logs.locator('dialog[open] .cw-dialog__foot .cw-btn--danger').click();
  await waitDialogClosed(logs);
  await waitToast(logs, '녹화 목록에서 삭제했습니다.');
  check('logs screen delete: confirming removes only this recording', (await logs.locator('.logs-card--screen').count()) === 7 &&
    !(await logs.locator('.logs-card--screen .logs-card__title').allInnerTexts()).includes(infoDialog.name));
  await logs.locator('.logs-tools .cw-action-menu__trigger').click();
  await logs.getByRole('menuitem', { name: '녹화 목록 복원' }).click();
  await logs.locator('.logs-card--screen').nth(7).waitFor();
  check('logs screen delete: restore brings back the recording', (await logs.locator('.logs-card--screen .logs-card__title').allInnerTexts()).includes(infoDialog.name));

  // ---------- System (Solid slice: 6 tasks, L1 actions, confirm dialogs, terminal/recovery link) ----------
  await logs.goto(`${BASE}#/system`, { waitUntil: 'networkidle' });
  await logs.waitForSelector('.system-row');
  await logs.waitForTimeout(80);
  const systemHome = await logs.evaluate(() => ({
    title: document.title,
    h1: document.querySelector('h1')?.textContent?.trim(),
    rail: document.querySelector('.app-rail__link[aria-current="page"]')?.textContent?.trim(),
    rows: [...document.querySelectorAll('a.system-row')].map((row) => ({
      title: row.querySelector('.system-row__title')?.textContent?.trim(),
      desc: row.querySelector('.system-row__desc')?.textContent?.trim(),
      side: row.querySelector('.system-row__side')?.textContent?.trim() ?? '',
      href: row.getAttribute('href'),
    })),
    cards: [...document.querySelectorAll('.system-card')].map((card) => ({
      title: card.querySelector('.system-card__title')?.textContent?.trim(),
      rows: card.querySelectorAll('.system-row').length,
    })),
    statuses: [...document.querySelectorAll('.system-status-cell')].map((row) =>
      [row.querySelector('.system-status-label'), row.querySelector('.system-status-value')]
        .map((el) => el?.textContent?.trim()).join(' ')),
  }));
  check('system: seven task links, status summaries and derived danger count',
    systemHome.title === '시스템 · Carrot Web' && systemHome.h1 === '시스템' && systemHome.rail === '시스템' &&
    systemHome.rows.map((r) => r.title).join('/') === '업데이트/모델·eGPU/백업·복원/진단·연결/전원·초기화/기기 설정/내비 표시' &&
    systemHome.rows.map((r) => r.side).join('/') === 'v0.9.2/eGPU 연결됨//정상/8개//' &&
    systemHome.rows.every((r) => r.desc) &&
    systemHome.rows.map((r) => r.href).join('|') === '#/system/update|#/system/models|#/system/backup|#/system/diagnostics|#/system/danger|#/system/device|#/system/navigation',
    JSON.stringify(systemHome));
  check('system: maintenance and support, then preferences below device status',
    systemHome.cards.map((c) => `${c.title}:${c.rows}`).join('|') === '유지·관리:3|진단·지원:2|환경 설정:3' &&
    systemHome.statuses.slice(0, 2).join('|') === '소프트웨어 v0.9.2|주행 모델 N16 Nav' &&
    /^부팅 후 경과 \d+시간 \d+분$/.test(systemHome.statuses[2]),
    JSON.stringify(systemHome));
  await shot(logs, 'system-1440-dark');
  await axe(logs, 'system desktop dark');

  const vehicleRow = logs.locator('.system-card button.system-row[aria-haspopup="dialog"]');
  const systemPicker = logs.getByRole('dialog', { name: '차량', exact: true });
  const vehicleSearch = systemPicker.getByPlaceholder('차량 이름 검색');
  check('system vehicle: initial choice appears under preferences',
    (await vehicleRow.locator('.system-row__title').innerText()) === '차량 선택' &&
    (await vehicleRow.locator('.system-row__side').innerText()) === 'Hyundai Sonata 2020–23');
  const systemCars = JSON.parse(readFileSync(path.join(HERE, '../src/entities/vehicle/cars.json'), 'utf8'));
  const makerCount = new Set(Object.keys(systemCars).map(name => name.split(' ')[0])).size;
  await vehicleRow.click();
  await vehicleSearch.waitFor();
  check('system vehicle: maker list with a single current selection',
    (await systemPicker.locator('.app-sheet-option').count()) === makerCount + 1 &&
    (await systemPicker.locator('[aria-pressed=true] .app-sheet-option__title').innerText()) === 'Hyundai Sonata 2020–23');
  await axe(logs, 'system vehicle picker dark');
  await vehicleSearch.fill('not-a-car');
  await systemPicker.locator('.app-sheet-empty').waitFor();
  check('system vehicle: no match yields a localized empty state',
    (await systemPicker.locator('.app-sheet-empty').innerText()) === '일치하는 차량이 없습니다.' &&
    (await systemPicker.locator('.app-sheet-option').count()) === 0);
  await vehicleSearch.fill('ev6');
  await systemPicker.getByRole('button', { name: 'Kia EV6 (with HDA II) 2022–24', exact: true }).click();
  await systemPicker.getByText('KIA_EV6', { exact: true }).waitFor();
  await systemPicker.getByRole('button', { name: '적용', exact: true }).click();
  await logs.locator('dialog[open]').getByRole('button', { name: '나중에', exact: true }).click();
  await systemPicker.waitFor({ state: 'hidden' });
  check('system vehicle: selecting a filtered match updates the row and persists its ID',
    (await vehicleRow.locator('.system-row__side').innerText()) === 'Kia EV6 (with HDA II) 2022–24' &&
    (await logs.evaluate(() => localStorage.getItem('cw-web-vehicle-v1'))) === 'Kia EV6 (with HDA II) 2022-24');
  await logs.locator('a.system-row[href="#/system/update"]').click();
  await waitHash(logs, '#/system/update');
  await logs.locator('.maintain-check.cw-btn--primary').click();
  await logs.locator('.maintain-install').waitFor();
  await shot(logs, 'system-update-1440-dark');
  await axe(logs, 'system update dark');
  const updateInfo = await logs.evaluate(() => ({
    title: document.title,
    h1: document.querySelector('h1')?.textContent?.trim(),
    back: document.querySelector('.system-back')?.getAttribute('href'),
    version: document.querySelector('#maintenance-version')?.textContent?.trim(),
    current: document.querySelector('.maintenance-release__row .cw-supporting-text')?.textContent?.trim(),
    primary: document.querySelector('.maintenance-release .cw-btn--primary:enabled')?.textContent?.trim(),
    direct: [...document.querySelectorAll('.maintenance-tools > li > button .system-row__title')].map(b => b.textContent.trim()),
    advanced: document.querySelector('.maintenance-tools a[href="#/system/update/git"]')?.getAttribute('href'),
    values: [...document.querySelectorAll('.maintenance-tools > li > button .system-row__side')].map(b => b.textContent.trim()),
  }));
  check('system update: version, primary action, direct Git rows and separate advanced tools',
    updateInfo.title === '업데이트 · Carrot Web' && updateInfo.h1 === '업데이트' && updateInfo.back === '#/system' &&
    updateInfo.version === 'v0.9.3 업데이트 가능' && updateInfo.current === '현재 버전 v0.9.2' && updateInfo.primary === '업데이트 설치' &&
    updateInfo.direct.join('/') === '브랜치 변경/커밋 기록' && updateInfo.advanced === '#/system/update/git' &&
    updateInfo.values.join(' ') === 'origin/web_token 04c3bc808', JSON.stringify(updateInfo));
  await logs.locator('.maintenance-tools a[href="#/system/update/git"]').click();
  await logs.locator('.maintain-reset-repo').waitFor();
  const advancedRows = await logs.locator('.maintenance-tools .system-row__title').allInnerTexts();
  check('system update: advanced Git actions and return to update',
    (await logs.locator('h1').innerText()) === '고급 Git' && (await logs.locator('.system-back').getAttribute('href')) === '#/system/update' &&
    advancedRows.join('/') === '저장소 변경/브랜치 동기화/변경 되돌리기/저장소 초기화', JSON.stringify(advancedRows));
  await logs.locator('.maintain-reset-repo').click();
  const gitDialog = logs.locator('dialog.maintenance-git[open]');
  const originBranch = gitDialog.getByRole('button', { name: /web_token/ });
  await originBranch.click();
  await logs.waitForSelector('dialog[open].confirm-action');
  await logs.waitForTimeout(220);
  const resetDialog = await logs.evaluate(() => ({
    title: document.querySelector('dialog[open].confirm-action .cw-dialog__title')?.textContent?.trim(),
    body: document.querySelector('dialog[open].confirm-action .confirm-action__message')?.textContent?.trim(),
    foot: [...document.querySelectorAll('dialog[open].confirm-action .cw-dialog__foot .cw-btn')].map((b) => ({ text: b.textContent?.trim(), danger: b.classList.contains('cw-btn--danger') })),
    focused: document.activeElement?.textContent?.trim(),
  }));
  check('system confirm: repository reset dialog explains consequence with cancel + danger execute', resetDialog.title === '저장소 초기화' && resetDialog.body === '로컬 변경을 버리고 원격 저장소 상태로 되돌립니다. · origin/web_token' && resetDialog.foot.map((f) => f.text).join('/') === '취소/저장소 초기화' && resetDialog.foot[1].danger && resetDialog.focused === '취소', JSON.stringify(resetDialog));
  await axe(logs, 'system reset confirm dark');
  await logs.keyboard.press('Escape');
  await logs.locator('dialog[open].confirm-action').waitFor({ state: 'hidden' });
  await originBranch.click();
  await logs.waitForSelector('dialog[open].confirm-action');
  await logs.locator('dialog[open].confirm-action .cw-dialog__foot .cw-btn--danger').click();
  await gitDialog.waitFor({ state: 'hidden' });
  await waitDialogClosed(logs);
  await waitToast(logs, '저장소 초기화 (시뮬레이션)');
  check('system update: confirming repository reset reports simulated result', (await logs.locator('.cw-toast').innerText()) === '저장소 초기화 (시뮬레이션)');
  await logs.locator('.system-back').click();
  await waitHash(logs, '#/system/update');
  await logs.locator('.system-back').click();
  await waitHash(logs, '#/system');
  await vehicleRow.waitFor();
  check('system return: repository reset changes version and preserves vehicle choice',
    (await vehicleRow.locator('.system-row__side').innerText()) === 'Kia EV6 (with HDA II) 2022–24' &&
    (await logs.locator('a.system-row[href="#/system/update"] .system-row__side').innerText()) === 'v0.9.3' &&
    (await logs.locator('dialog[open], .cw-toast:visible').count()) === 0);
  await logs.reload({ waitUntil: 'networkidle' });
  await vehicleRow.click();
  await vehicleSearch.waitFor();
  check('system vehicle: reopening after reload clears the query and restores the selected vehicle',
    (await vehicleSearch.inputValue()) === '' && (await systemPicker.locator('.app-sheet-option').count()) === makerCount + 1 &&
    (await systemPicker.locator('[aria-pressed=true] .app-sheet-option__title').innerText()) === 'Kia EV6 (with HDA II) 2022–24');
  await logs.keyboard.press('Escape');
  await systemPicker.waitFor({ state: 'hidden' });

  await logs.goto(`${BASE}#/system/models`, { waitUntil: 'networkidle' });
  await logs.waitForSelector('.models-tabs');
  const modelPage = logs.locator('.system-task-page');
  const modelsInfo = await modelPage.evaluate((el) => ({
    title: el.querySelector('h1').innerText,
    tabs: [...el.querySelectorAll('.models-tabs [role=tab]')].map(link => link.innerText),
    models: [...el.querySelectorAll('.system-row__title')].map(row => row.innerText),
    active: el.querySelector('.models-tabs [aria-selected=true]')?.innerText,
    text: el.innerText,
  }));
  check('system models: library, boot choices and both diagnostic links',
    modelsInfo.title === '모델·eGPU' && modelsInfo.tabs.join('/') === '모델/eGPU/ONNX' &&
    modelsInfo.active === '모델' && modelsInfo.models.includes('N16 Nav') &&
    modelsInfo.models.includes('Springbock NOO v8 (Jetson)') && modelsInfo.text.includes('이번 부팅 N16 Nav → 다음 부팅 N16 Nav') &&
    modelsInfo.text.includes('내장 모델 · 이번 부팅 CD210'), JSON.stringify(modelsInfo));
  await axe(logs, 'system models dark');
  await modelPage.getByRole('button', { name: /N16 Nav/ }).click();
  await modelPage.getByRole('button', { name: '재컴파일', exact: true }).click();
  const modelConfirm = logs.locator('dialog[open]');
  check('system models: recompile explains reboot and identifies the selected model',
    (await modelConfirm.innerText()).includes('N16 Nav') && (await modelConfirm.innerText()).includes('모델 재컴파일을 위해 재부팅합니다.'));
  await logs.keyboard.press('Escape');
  await waitDialogClosed(logs);
  await modelPage.getByRole('tab', { name: 'eGPU' }).click();
  await modelPage.getByRole('button', { name: 'eGPU 재시작' }).click();
  await modelConfirm.locator('.cw-btn--primary, .cw-btn--danger').click();
  await waitDialogClosed(logs);
  await modelPage.getByText(/eGPU 재시작 · 완료/).waitFor();
  check('system models: eGPU restart completes with diagnostic status',
    (await modelPage.innerText()).includes('JetLink · Jetson') && (await modelPage.innerText()).includes('eGPU · N16 Nav'));

  await logs.goto(`${BASE}#/system/backup`, { waitUntil: 'networkidle' });
  await logs.waitForSelector('.system-row--action');
  const backupInfo = await logs.evaluate(() => ({
    h1: document.querySelector('h1')?.textContent?.trim(),
    meta: document.querySelector('.system-meta')?.textContent?.trim(),
    rows: [...document.querySelectorAll('.system-row--action')].map((row) => ({ title: row.querySelector('.system-row__title')?.textContent?.trim(), button: row.querySelector('.cw-btn')?.textContent?.trim() })),
  }));
  check('system backup: six split backup/restore/QR/copy/view actions', backupInfo.h1 === '백업·복원' && !backupInfo.meta && backupInfo.rows.map((r) => r.title).join('/') === '파일로 백업/파일에서 복원/QR 백업/QR 복원/값 복사/값 보기' && backupInfo.rows.map((r) => r.button).join('/') === '백업/복원/표시/스캔/복사/보기', JSON.stringify(backupInfo));
  await axe(logs, 'system backup dark');
  const [backupDownload] = await Promise.all([
    logs.waitForEvent('download'), logs.locator('[data-backup="backup-file"] button').click(),
  ]);
  const backupChunks = [];
  for await (const part of await backupDownload.createReadStream()) backupChunks.push(part);
  const backupValues = JSON.parse(Buffer.concat(backupChunks).toString('utf8'));
  const backupDialog = logs.locator('dialog[open]:has(.system-backup)');
  for (const id of ['qr-backup', 'qr-restore', 'copy-values']) {
    await logs.locator(`[data-backup="${id}"] button`).click();
    const field = backupDialog.locator('textarea');
    await field.waitFor();
    check('system backup: ' + id + ' opens with expected payload',
      id === 'qr-backup' ? (await field.inputValue()).startsWith('CQR4:') :
        id === 'qr-restore' ? (await field.inputValue()) === '' && await field.isEditable() :
          Object.keys(backupValues).length > 100 && JSON.stringify(JSON.parse(await field.inputValue())) === JSON.stringify(backupValues));
    await logs.keyboard.press('Escape');
    await waitDialogClosed(logs);
  }

  await logs.goto(`${BASE}#/system/diagnostics`, { waitUntil: 'networkidle' });
  await logs.waitForSelector('.system-row--button');
  const diagInfo = await logs.evaluate(() => ({
    h1: document.querySelector('h1')?.textContent?.trim(),
    meta: document.querySelector('.system-meta')?.textContent?.trim() ?? '',
    sections: [...document.querySelectorAll('.system-action-group h2')].map((node) => node.textContent.trim()),
    rows: [...document.querySelectorAll('.system-list .system-row')].map((row) => ({
      title: row.querySelector('.system-row__title')?.textContent?.trim(),
      side: row.querySelector('.system-row__side')?.textContent?.trim() ?? '',
    })),
  }));
  check('system diagnostics: separate connections and diagnostics, with direct entries and actual mock state',
    diagInfo.h1 === '진단·연결' && !diagInfo.meta && diagInfo.sections.join('/') === '연결/진단' &&
    diagInfo.rows.map((r) => r.title).join('/') === '블루투스 리모컨/Carrot 내비게이션/ChatGPT 도우미/SSH 키/Mapbox 토큰/업로드 서버/OBD 진단기/시스템 콘솔/tmux 캡처/tmux 전송/시간 동기화/기기 정보' &&
    diagInfo.rows.map((r) => r.side).join('/') === '연결 1대//연결 안 됨/1개/설정됨///////', JSON.stringify(diagInfo));
  await axe(logs, 'system diagnostics dark');
  await logs.locator('.system-row--button', { hasText: 'tmux 전송' }).click();
  const diagResult = logs.locator('.system-diagnostic-result');
  check('system diagnostics: preview separates captured logs from simulated transmission',
    (await diagResult.innerText()).includes('로그를 전송하지 않았습니다') &&
    (await diagResult.getByRole('button', { name: '모의 전송' }).isEnabled()) &&
    (await logs.getByRole('link', { name: /OBD 진단기/ }).getAttribute('href')) === '#/system/diagnostics/obd');
  await logs.locator('.system-row--button', { hasText: '시간 동기화' }).click();
  await diagResult.getByRole('button', { name: '모의 시간 동기화' }).click();
  await diagResult.getByText('모의 시간 차이 0초').waitFor();
  await logs.locator('.system-row--button', { hasText: '기기 정보' }).click();
  const diagDeviceInfo = logs.getByRole('dialog', { name: '기기 정보', exact: true });
  await diagDeviceInfo.waitFor();
  check('system diagnostics: device info opens identity, software and network groups with a copy action',
    (await diagDeviceInfo.locator('.system-device-info__title').allTextContents()).join('/') === '기기 식별/소프트웨어/네트워크' &&
    (await diagDeviceInfo.locator('.system-device-info__row').count()) === 9 &&
    (await diagDeviceInfo.getByRole('button', { name: '전체 복사' }).isEnabled()));
  await axe(logs, 'system diagnostic device info');
  await logs.keyboard.press('Escape');
  await diagDeviceInfo.waitFor({ state: 'hidden' });

  await logs.goto(`${BASE}#/terminal`, { waitUntil: 'networkidle' });
  await logs.waitForSelector('.system-terminal');
  await logs.locator('.system-terminal__bar [aria-haspopup="dialog"]').click();
  await logs.locator('.terminal-support').waitFor();
  const terminalInfo = await logs.evaluate(() => {
    const link = document.querySelector('[data-recovery-link]');
    return {
      h1: document.querySelector('h1')?.textContent?.trim(),
      meta: document.querySelector('.system-meta')?.textContent?.trim(),
      role: document.querySelector('.system-terminal')?.getAttribute('role'),
      label: document.querySelector('.system-terminal')?.getAttribute('aria-label'),
      text: document.querySelector('.system-terminal')?.textContent?.trim(),
      status: document.querySelector('.system-terminal__status')?.textContent?.trim(),
      path: document.querySelector('.system-terminal__path')?.textContent?.trim(),
      reconnect: document.querySelector('.system-terminal__reconnect:last-child')?.textContent?.trim(),
      keys: [...document.querySelectorAll('.system-terminal__key')].map((b) => b.textContent?.trim()),
      actions: [...document.querySelectorAll('.system-terminal__bar button')].map((b) => b.textContent?.trim()),
      recoveryText: link?.textContent?.trim(),
      recoveryAttr: link?.getAttribute('href'),
      recoveryResolved: link instanceof HTMLAnchorElement ? link.href : '',
    };
  });
  check('system terminal parity: connected session header, path, scrollable log, 15-key onscreen bar and recovery link', terminalInfo.h1 === '터미널' && terminalInfo.meta == null && terminalInfo.role === 'log' && terminalInfo.label === '터미널 세션' && terminalInfo.status.includes('연결됨') && terminalInfo.path === '/data/openpilot' && terminalInfo.reconnect === '다시 연결' && terminalInfo.text.startsWith('carrot@device:/data/openpilot$ git status --short --branch') && terminalInfo.text.includes('## main...origin/main') && terminalInfo.text.includes('load average: 0.42, 0.38, 0.35') && terminalInfo.keys.join('/') === 'Esc/Ctrl/Ctrl+C/Ctrl+D/지우기/분리/Tab/Home/End/PgUp/PgDn/↑/↓/←/→' && terminalInfo.actions.join('/') === '지원/다시 연결' && terminalInfo.recoveryText === '6999 복구 화면' && terminalInfo.recoveryAttr === '../../web-static/index.html#/recovery' && terminalInfo.recoveryResolved.endsWith('/apps/web-static/index.html#/recovery'), JSON.stringify(terminalInfo));
  await logs.keyboard.press('Escape');
  await logs.locator('.terminal-support').waitFor({ state: 'hidden' });
  await shot(logs, 'system-terminal-1440-dark');
  await axe(logs, 'system terminal dark');
  await logs.locator('.system-terminal__key').filter({ hasText: 'Ctrl+C' }).click();
  await waitToast(logs, '터미널 키 Ctrl+C (시뮬레이션)');
  const terminalKeyToast = await logs.locator('.cw-toast').innerText();
  await logs.locator('.system-terminal__key').filter({ hasText: '지우기' }).click();
  await waitToast(logs, '터미널 출력 지움 (시뮬레이션)');
  check('system terminal keys: onscreen keys report simulated key input and Clear resets output to the prompt', terminalKeyToast === '터미널 키 Ctrl+C (시뮬레이션)' && (await logs.locator('.system-terminal').innerText()).trim() === '' && (await logs.locator('.terminal-command label').textContent()).trim() === 'carrot@device:/data/openpilot$', await logs.locator('.system-terminal').innerText());
  await logs.locator('.system-terminal__bar .system-terminal__reconnect:last-child').click();
  await waitToast(logs, '터미널 다시 연결 (시뮬레이션)');
  check('system terminal reconnect: restores the mock session output and reports simulated result', (await logs.locator('.system-terminal').innerText()).includes('load average: 0.42, 0.38, 0.35') && (await logs.locator('.cw-toast').innerText()) === '터미널 다시 연결 (시뮬레이션)');
  await logs.getByRole('button', { name: '원격 지원 시작', exact: true }).click();
  await logs.getByRole('button', { name: '6999 복구 주소 복사', exact: true }).click();
  check('terminal: recovery address is available inside support', (await logs.locator('#copy-recovery-address textarea').inputValue()).includes(':6999/'));
  await logs.locator('[data-recovery-link]').click();
  await logs.waitForFunction(() => location.pathname.endsWith('/apps/web-static/index.html') && location.hash === '#/recovery');
  await logs.waitForSelector('.recovery-wrap');
  check('system terminal: recovery link opens the separate static 6999 recovery reference', (await logs.locator('.recovery-wrap h1').innerText()).includes('Carrot 복구') && (await logs.evaluate(() => location.pathname)).endsWith('/apps/web-static/index.html'));
  await logs.goBack({ waitUntil: 'networkidle' });
  await logs.waitForSelector('.system-terminal');

  await logs.goto(`${BASE}#/system/danger`, { waitUntil: 'networkidle' });
  await logs.waitForSelector('.system-row--action');
  const dangerInfo = await logs.evaluate(() => ({
    groups: [...document.querySelectorAll('.system-action-group')].map((group) =>
      `${group.querySelector('h2')?.textContent?.trim()}:${group.querySelectorAll('.system-row--action').length}`),
    h1: document.querySelector('h1')?.textContent?.trim(),
    rows: [...document.querySelectorAll('.system-row--action')].map((row) => ({ title: row.querySelector('.system-row__title')?.textContent?.trim(), button: row.querySelector('.cw-btn')?.textContent?.trim(), secondary: row.querySelector('.cw-btn')?.classList.contains('cw-btn--secondary'), popup: row.querySelector('.cw-btn')?.getAttribute('aria-haspopup'), name: row.querySelector('.cw-btn')?.getAttribute('aria-label') })),
  }));
  check('system danger: eight grouped tasks have descriptive actions before final confirmation', dangerInfo.h1 === '전원·초기화' && dangerInfo.rows.length === 8 && dangerInfo.rows.map((r) => r.title).join('/') === '재부팅/전원 끄기/전체 재빌드/전체 설정 초기화/캘리브레이션 초기화/화면 녹화 전체 삭제/주행 로그와 대시캠 전체 삭제/Openpilot 제거' && dangerInfo.groups.join('/') === '전원:2/재빌드와 초기화:3/데이터 삭제와 앱 제거:3' &&
    dangerInfo.rows.map((r) => r.button).join('/') === '재시작/끄기/재빌드/초기화/초기화/삭제/삭제/제거' &&
    dangerInfo.rows.every((r) => r.secondary && r.popup === 'dialog' && r.name === `${r.button} · ${r.title}`), JSON.stringify(dangerInfo));
  await shot(logs, 'system-danger-1440-dark');
  await axe(logs, 'system danger dark');
  await logs.getByRole('button', { name: '재시작 · 재부팅', exact: true }).click();
  await logs.waitForSelector('dialog[open].confirm-action');
  await logs.waitForTimeout(220);
  const riskDialog = await logs.evaluate(() => ({
    title: document.querySelector('dialog[open] .cw-dialog__title')?.textContent?.trim(),
    body: document.querySelector('dialog[open] .confirm-action__message')?.textContent?.trim(),
    foot: [...document.querySelectorAll('dialog[open] .cw-dialog__foot .cw-btn')].map((b) => b.textContent?.trim()),
  }));
  check('system danger: confirmation title/body append the irreversible warning and focus is safe', (await logs.locator('dialog[open] .cw-dialog__foot .cw-btn--secondary').evaluate((button) => document.activeElement === button)) && riskDialog.title === '재부팅' && riskDialog.body === '기기를 다시 시작합니다. 되돌릴 수 없습니다.' && riskDialog.foot.join('/') === '취소/재시작', JSON.stringify(riskDialog));
  await axe(logs, 'system danger confirm dark');
  await logs.locator('dialog[open] .cw-dialog__foot .cw-btn--secondary').click();
  await waitDialogClosed(logs);
  await logs.getByRole('button', { name: '삭제 · 화면 녹화 전체 삭제', exact: true }).click();
  await logs.waitForSelector('dialog[open].confirm-action');
  check('system danger: video deletion confirmation names the destructive action', (await logs.locator('dialog[open] .cw-dialog__title').innerText()) === '화면 녹화 전체 삭제' && (await logs.locator('dialog[open] .confirm-action__message').innerText()) === '화면 녹화 파일을 모두 삭제합니다. 대시캠 구간은 남습니다. 되돌릴 수 없습니다.');
  await logs.locator('dialog[open] .cw-dialog__foot .cw-btn--danger').click();
  await waitDialogClosed(logs);
  await waitToast(logs, '화면 녹화 전체 삭제 (시뮬레이션)');
  check('system danger: confirming a danger task reports simulated result', (await logs.locator('.cw-toast').innerText()) === '화면 녹화 전체 삭제 (시뮬레이션)');
  await logs.getByRole('button', { name: '초기화 · 캘리브레이션 초기화', exact: true }).click();
  await logs.waitForSelector('dialog[open].confirm-action');
  check('system danger: calibration reset asks for confirmation and appends irreversible warning', (await logs.locator('dialog[open] .cw-dialog__title').innerText()) === '캘리브레이션 초기화' && (await logs.locator('dialog[open] .confirm-action__message').innerText()) === '카메라·차량 보정을 초기화하고 다시 보정합니다. 되돌릴 수 없습니다.');
  await logs.keyboard.press('Escape');
  await waitDialogClosed(logs);

  await logs.goto(`${BASE}#/system/does-not-exist`, { waitUntil: 'networkidle' });
  await logs.waitForSelector('.system-state');
  const systemNotFound = await logs.evaluate(() => ({
    h1: document.querySelector('.system-task-head h1')?.textContent?.trim(),
    hint: document.querySelector('.system-state__hint')?.textContent?.trim(),
    back: document.querySelector('.system-state .cw-btn')?.getAttribute('href'),
    title: document.title,
  }));
  check('system not-found: unknown task id shows not-found state with list link', systemNotFound.h1 === '시스템 작업을 찾을 수 없습니다.' && systemNotFound.hint === '시스템 목록으로 돌아가 작업을 선택하세요.' && systemNotFound.back === '#/system' && systemNotFound.title === '시스템 · Carrot Web', JSON.stringify(systemNotFound));
  await axe(logs, 'system not-found state');
  await logsCtx.close();

  // ---------- Drive workspace (full-bleed themed stage, generic dock, layout sheet) ----------
  const driveCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', locale: 'ko-KR' });
  const drive = await driveCtx.newPage();
  drive.setDefaultTimeout(6000);
  track(drive, errors);
  await drive.addInitScript(() => {
    window.__CW_WEB_MOCK__ = { visionDelayMs: 180, driveDelayMs: 12, replayDelayMs: 12, recordingDelayMs: 20 };
  });
  await drive.goto(`${BASE}#/drive`, { waitUntil: 'networkidle' });
  await drive.waitForSelector('.drive-workspace[data-status="ready"] .drive-dock');
  await drive.waitForTimeout(120);

  const driveGeometry = await drive.evaluate(() => {
    const main = document.querySelector('.app-main');
    const ws = document.querySelector('.drive-workspace');
    const bar = document.querySelector('.app-topbar');
    const h = document.querySelector('h1');
    const hcs = h ? getComputedStyle(h) : null;
    const r = (el) => {
      const x = el.getBoundingClientRect();
      return { x: Math.round(x.x), y: Math.round(x.y), w: Math.round(x.width), h: Math.round(x.height) };
    };
    return {
      main: r(main),
      ws: r(ws),
      bar: r(bar),
      vw: document.body.clientWidth,
      vh: window.innerHeight,
      overflowX: document.documentElement.scrollWidth - document.body.clientWidth,
      scrollH: document.documentElement.scrollHeight,
      headingText: h?.textContent?.trim() ?? '',
      headingWidth: h ? Math.round(h.getBoundingClientRect().width) : 99,
      headingClip: hcs?.clipPath ?? '',
      workspaceClass: main.classList.contains('app-main--workspace'),
    };
  });
  check('drive: full-bleed workspace fills shell without visible page title or scrolling', driveGeometry.workspaceClass && driveGeometry.headingText === '주행' && driveGeometry.headingWidth <= 1 && driveGeometry.headingClip.includes('inset') && driveGeometry.bar.h === 64 && driveGeometry.main.y === 64 && driveGeometry.main.w === driveGeometry.vw - 96 && Math.abs(driveGeometry.main.h - (driveGeometry.vh - 64)) <= 1 && driveGeometry.ws.w === driveGeometry.main.w && driveGeometry.ws.h === driveGeometry.main.h && driveGeometry.overflowX <= 1 && driveGeometry.scrollH <= driveGeometry.vh + 1, JSON.stringify(driveGeometry));

  const idleInfo = await drive.evaluate(() => {
    const ws = document.querySelector('.drive-workspace');
    const stage = document.querySelector('.drive-stage');
    const empty = stage?.querySelector('.drive-empty-state--stage');
    const action = empty?.querySelector('.drive-empty-state__action .cw-btn');
    const canvas = ws?.querySelector(':scope > .drive-ambient');
    let painted = 0;
    if (canvas && canvas.width > 1) {
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      const step = Math.max(4, Math.floor(data.length / 4 / 4000) * 4);
      for (let i = 3; i < data.length; i += step) if (data[i] > 0) painted += 1;
    }
    return {
      mode: ws?.getAttribute('data-mode'),
      slots: document.querySelectorAll('.drive-workspace__slot').length,
      phase: stage?.getAttribute('data-phase'),
      hudActive: stage?.getAttribute('data-hud-active'),
      emptyText: empty?.innerText.replace(/\s+/g, ' ').trim() ?? '',
      role: empty?.getAttribute('role'),
      actionLabel: action?.getAttribute('aria-label'),
      actionPrimary: action?.classList.contains('cw-btn--primary') ?? false,
      legacyPanel: Boolean(document.querySelector('.drive-stage__panel, .drive-stage__veil, .drive-empty-status')),
      ambientGlobal: canvas?.parentElement === ws && !document.querySelector('.drive-stage .drive-ambient'),
      ambient: canvas ? { w: canvas.width, h: canvas.height, painted, opacity: getComputedStyle(canvas).opacity } : null,
      chudVisible: Boolean(document.querySelector('.drive-stage .chud:not([hidden])')),
      syntheticScene: Boolean(document.querySelector('.drive-stage .drive-scene, .drive-stage .drive-vision-road')),
      hasMock: /120 m|14분|46 km\/h|92%|26\.4/.test(ws?.innerText ?? ''),
      title: document.title,
      railCurrent: document.querySelector('.app-rail__link[aria-current="page"]')?.innerText.trim() ?? '',
    };
  });
  check('drive: opens in default area-1 Vision layout with Option A status line + primary start button', idleInfo.mode === 'area_1' && idleInfo.slots === 1 && idleInfo.phase === 'idle' && idleInfo.hudActive === 'false' && idleInfo.emptyText.includes('Vision') && idleInfo.emptyText.includes('연결 안 됨') && idleInfo.emptyText.includes('비전 시작') && idleInfo.emptyText.includes('연결된 영상과 차량 데이터가 없습니다.') && idleInfo.role === 'status' && idleInfo.actionLabel === '비전 시작' && idleInfo.actionPrimary && idleInfo.title === '주행 · Carrot Web' && idleInfo.railCurrent.includes('주행'), JSON.stringify(idleInfo));
  check('drive: idle workspace shows original lobby ambient behind the whole workspace, no centered card, no synthetic scene or mock HUD', idleInfo.legacyPanel === false && idleInfo.ambientGlobal === true && idleInfo.ambient && idleInfo.ambient.w > 500 && idleInfo.ambient.h > 400 && idleInfo.ambient.painted > 20 && Number(idleInfo.ambient.opacity) > 0.8 && !idleInfo.chudVisible && !idleInfo.syntheticScene && !idleInfo.hasMock, JSON.stringify({ ambient: idleInfo.ambient, ambientGlobal: idleInfo.ambientGlobal, legacyPanel: idleInfo.legacyPanel, chudVisible: idleInfo.chudVisible, syntheticScene: idleInfo.syntheticScene, hasMock: idleInfo.hasMock }));

  await drive.waitForSelector('.app-gpu[data-connected="true"]');
  const barInfo = await drive.evaluate(() => {
    const dock = document.querySelector('.drive-dock');
    const probe = (color) => {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 1;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data];
    };
    const lum = ([r, g, b]) => {
      const f = (v) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const dockStyle = dock ? getComputedStyle(dock) : null;
    const bg = dockStyle ? probe(dockStyle.backgroundColor) : [0, 0, 0];
    const border = dockStyle ? probe(dockStyle.borderTopColor) : [0, 0, 0];
    const l1 = lum(border);
    const l2 = lum(bg);
    return {
      accelerator: document.querySelector('.app-gpu')?.getAttribute('aria-label'),
      acceleratorLabel: document.querySelector('.app-gpu')?.textContent?.trim(),
      acceleratorHref: document.querySelector('.app-gpu')?.getAttribute('href'),
      outdatedControls: Boolean(document.querySelector('.app-vehicle, .app-tip')),
      unread: document.querySelector('.app-notifications__count[data-visible="true"]')?.textContent?.trim(),
      notifications: document.querySelector('.app-notifications')?.getAttribute('aria-label'),
      rec: Boolean(document.querySelector('.app-rec')),
      theme: Boolean(document.querySelector('.app-theme-toggle')),
      dockLabel: dock?.getAttribute('aria-label'),
      dockButtons: [...document.querySelectorAll('.drive-dock .cw-btn')].map((b) => b.getAttribute('aria-label')),
      dockBorderContrast: Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100,
    };
  });
  check('drive: app bar exposes connected eGPU, one notification, theme and generic 4-button dock with visible outer edge', barInfo.accelerator === 'eGPU 연결됨 · 설정 열기' && barInfo.acceleratorLabel === 'eGPU' && barInfo.acceleratorHref === '#/system/models' && !barInfo.outdatedControls && barInfo.notifications === '알림 1' && barInfo.unread === '1' && barInfo.rec === false && barInfo.theme && barInfo.dockLabel === '작업공간 도구' && barInfo.dockButtons.join('/') === '화면 구성/목적지/소리/녹화' && barInfo.dockBorderContrast >= 1.5, JSON.stringify(barInfo));
  await shot(drive, 'drive-idle-1440-dark');
  await axe(drive, 'drive idle desktop dark');

  await drive.locator('.drive-empty-state__action .cw-btn').click();
  await drive.waitForSelector('.drive-stage[data-phase="connecting"] .drive-empty-state');
  const connectingInfo = await drive.evaluate(() => {
    const empty = document.querySelector('.drive-stage .drive-empty-state');
    return {
      text: empty?.innerText.replace(/\s+/g, ' ').trim(),
      role: empty?.getAttribute('role'),
      spinner: Boolean(empty?.querySelector('.cw-spinner')),
      action: Boolean(empty?.querySelector('.drive-empty-state__action')),
      chudVisible: Boolean(document.querySelector('.drive-stage .chud:not([hidden])')),
    };
  });
  check('drive: vision start enters connecting status with spinner only, no live HUD', connectingInfo.text.includes('Vision') && connectingInfo.text.includes('연결 중…') && connectingInfo.role === 'status' && connectingInfo.spinner && !connectingInfo.action && !connectingInfo.chudVisible, JSON.stringify(connectingInfo));
  await drive.waitForSelector('.drive-stage[data-phase="unavailable"] .drive-empty-state[role="alert"]');
  const unavailableInfo = await drive.evaluate(() => {
    const stage = document.querySelector('.drive-stage');
    const empty = stage?.querySelector('.drive-empty-state');
    const action = empty?.querySelector('.drive-empty-state__action .cw-btn');
    return {
      text: empty?.innerText.replace(/\s+/g, ' ').trim(),
      actionLabel: action?.getAttribute('aria-label'),
      phase: stage?.getAttribute('data-phase'),
      liveStages: document.querySelectorAll('.drive-stage[data-phase="live"]').length,
      chudVisible: Boolean(document.querySelector('.drive-stage .chud:not([hidden])')),
      alertVisible: Boolean(document.querySelector('.drive-stage .drive-hud__alert')),
      hasMock: /120 m|14분|46 km\/h|92%|26\.4/.test(document.querySelector('.drive-workspace')?.innerText ?? ''),
    };
  });
  check('drive: unavailable status offers retry without faking live HUD or mock telemetry', unavailableInfo.text.includes('Vision') && unavailableInfo.text.includes('사용할 수 없음') && unavailableInfo.text.includes('다시 시도') && unavailableInfo.text.includes('카메라 스트림이나 주행 데이터를 확인한 뒤 다시 시도하세요.') && unavailableInfo.actionLabel === '다시 시도' && unavailableInfo.phase === 'unavailable' && unavailableInfo.liveStages === 0 && !unavailableInfo.chudVisible && !unavailableInfo.alertVisible && !unavailableInfo.hasMock, JSON.stringify(unavailableInfo));
  await shot(drive, 'drive-unavailable-1440-dark');
  await axe(drive, 'drive vision unavailable dark');
  await drive.locator('.drive-empty-state__action .cw-btn').click();
  await drive.waitForSelector('.drive-stage[data-phase="connecting"] .drive-empty-state');
  await drive.waitForSelector('.drive-stage[data-phase="unavailable"] .drive-empty-state[role="alert"]');
  check('drive: retry stays honest and returns to unavailable without reaching live', (await drive.locator('.drive-stage').getAttribute('data-phase')) === 'unavailable' && (await drive.locator('.drive-stage[data-phase="live"]').count()) === 0 && (await drive.locator('.drive-stage .chud:not([hidden])').count()) === 0);

  await drive.locator('.app-gpu').click();
  await drive.waitForURL('**/#/system/models');
  await drive.waitForSelector('.system-task-head h1');
  check('drive: connected accelerator opens model settings', (await drive.locator('.system-task-head h1').innerText()) === '모델·eGPU' && (await drive.locator('.app-rail__link[aria-current="page"]').innerText()).includes('시스템'));
  await drive.goBack();
  await drive.waitForSelector('.drive-workspace[data-status="ready"] .drive-dock');
  check('drive: back restores the workspace with connected eGPU and unread backup notification', (await drive.locator('.app-gpu[data-connected="true"]').innerText()) === 'eGPU' && (await drive.locator('.app-notifications').getAttribute('aria-label')) === '알림 1' && (await drive.locator('.app-tip').count()) === 0);

  await drive.locator('.app-notifications').click();
  await drive.waitForSelector('dialog[open] .app-notification');
  const notifBefore = await drive.evaluate(() => ({
    count: document.querySelectorAll('dialog[open] .app-notification').length,
    unreadTitle: document.querySelector('dialog[open] .app-notification[data-read="false"] .app-notification__title')?.textContent?.trim(),
    body: document.querySelector('dialog[open] .app-notification__body')?.textContent?.trim(),
    title: document.querySelector('dialog[open] .cw-dialog__title')?.textContent?.trim(),
    mark: document.querySelector('dialog[open] .cw-dialog__foot .cw-btn')?.textContent?.trim(),
  }));
  check('drive: unread status has an accessible name', await drive.getByRole('img', { name: '읽지 않음' }).count() === 1);
  check('drive: notifications button opens sheet with only the unread backup and mark-all action', notifBefore.count === 1 && notifBefore.unreadTitle === '백업 완료' && notifBefore.body === '어제 21:10 설정 백업이 저장되었습니다.' && notifBefore.title === '알림' && notifBefore.mark === '모두 읽음', JSON.stringify(notifBefore));
  await drive.locator('dialog[open] .cw-dialog__foot .cw-btn').click();
  await drive.waitForSelector('dialog[open] .app-notification[data-read="true"]');
  check('drive: mark all read moves focus to close', await drive.evaluate(() =>
    document.activeElement?.matches('dialog[open] .cw-dialog__head button') && !document.querySelector('.app-notification__unread')));
  check('drive: read backup stays listed without a mark-all action', (await drive.locator('dialog[open] .app-notification').count()) === 1 && (await drive.locator('dialog[open] .cw-dialog__foot .cw-btn').count()) === 0);
  await drive.waitForTimeout(80);
  await drive.locator('dialog[open] .cw-dialog__head .cw-icon-btn').click();
  await drive.waitForFunction(() => !document.querySelector('dialog[open]'));
  await drive.waitForTimeout(80);
  const badgeCleared = await drive.evaluate(() => {
    const badge = document.querySelector('.app-notifications__count');
    if (!badge) return true;
    return badge.getAttribute('data-visible') === 'false' && Number(getComputedStyle(badge).opacity) === 0;
  });
  check('drive: closing notifications restores bell focus', await drive.evaluate(() => document.activeElement?.matches('.app-notifications')));
  check('drive: marking notifications read clears the unread badge', badgeCleared && (await drive.locator('.app-notifications').getAttribute('aria-label')) === '알림' && (await drive.evaluate(() => localStorage.getItem('cw-web-notifications-read-v1'))) === '1');

  await drive.locator('.drive-dock .cw-btn[aria-label="소리"]').click();
  await drive.waitForTimeout(60);
  check('drive: sound toggle exposes pressed state', (await drive.locator('.drive-dock .cw-btn[aria-label="소리"]').getAttribute('aria-pressed')) === 'true');
  check('drive dock: layout, destination, sound and recording share one 4-button toolbar and recording starts idle', (await drive.locator('.drive-dock .cw-btn').count()) === 4 && (await drive.locator('.drive-dock__btn--record').count()) === 1 && (await drive.locator('.drive-dock .cw-btn[aria-label="녹화"]').getAttribute('aria-pressed')) === 'false' && (await drive.locator('.drive-dock .cw-btn[aria-label="녹화"]').getAttribute('title')) === '녹화 시작' && (await drive.locator('.app-rec').count()) === 0);
  await drive.locator('.drive-dock__btn--record').click();
  await drive.waitForFunction(() => document.querySelector('.drive-dock__btn--record')?.getAttribute('aria-pressed') === 'true' && !document.querySelector('.drive-dock__btn--record')?.disabled);
  await drive.waitForSelector('.app-rec');
  await drive.waitForTimeout(80);
  const driveRecording = await drive.evaluate(() => ({
    label: document.querySelector('.drive-dock__btn--record')?.getAttribute('aria-label'),
    text: document.querySelector('.drive-dock__btn--record')?.textContent?.trim(),
    title: document.querySelector('.drive-dock__btn--record')?.getAttribute('title'),
    pressed: document.querySelector('.drive-dock__btn--record')?.getAttribute('aria-pressed'),
    recLabel: document.querySelector('.app-rec')?.getAttribute('aria-label'),
    recText: document.querySelector('.app-rec')?.textContent?.trim(),
    stored: localStorage.getItem('cw-web-screen-record-v1'),
  }));
  check('drive recording button: activates with pressed label/title, shows REC in the app bar and stores state', driveRecording.label === '녹화 중' && driveRecording.text === '녹화 중' && driveRecording.title === '녹화 중지' && driveRecording.pressed === 'true' && driveRecording.recLabel === '화면녹화 중' && driveRecording.recText === 'REC' && driveRecording.stored === '1', JSON.stringify(driveRecording));
  await axe(drive, 'drive recording active dark');
  const recordingViewport = drive.viewportSize();
  await drive.setViewportSize({ width: 274, height: 285 });
  const coverBar = await drive.locator('.app-topbar').evaluate((bar) => {
    const visible = [...bar.querySelectorAll('a, button, .app-rec')].filter((el) => el.getClientRects().length);
    const targets = visible.map((el) => el.getBoundingClientRect());
    return {
      fits: bar.scrollWidth <= bar.clientWidth + 1 && targets.every((rect, i) =>
        rect.left >= 0 && rect.right <= innerWidth && (!i || rect.left >= targets[i - 1].right - 1)),
      touch: visible.every((el) => el.matches('.app-rec') || (el.offsetWidth >= 44 && el.offsetHeight >= 44)),
      recording: visible.some((el) => el.matches('.app-rec')),
    };
  });
  check('274: no overlap and 44px targets while recording', coverBar.fits && coverBar.touch && coverBar.recording, JSON.stringify(coverBar));
  await drive.setViewportSize(recordingViewport);
  await drive.reload({ waitUntil: 'networkidle' });
  await drive.waitForSelector('.drive-workspace[data-status="ready"] .drive-dock');
  await drive.waitForFunction(() => document.querySelector('.drive-dock__btn--record')?.getAttribute('aria-pressed') === 'true');
  await drive.waitForSelector('.app-rec');
  check('drive recording button: active pressed state and REC badge survive reload', await drive.evaluate(() => document.querySelector('.drive-dock__btn--record')?.getAttribute('aria-label') === '녹화 중' && document.querySelector('.drive-dock__btn--record')?.getAttribute('aria-pressed') === 'true' && document.querySelector('.drive-dock__btn--record')?.getAttribute('title') === '녹화 중지' && document.querySelector('.app-rec')?.getAttribute('aria-label') === '화면녹화 중' && localStorage.getItem('cw-web-screen-record-v1') === '1'));
  await drive.locator('.drive-dock__btn--record').click();
  await drive.waitForFunction(() => document.querySelector('.drive-dock__btn--record')?.getAttribute('aria-pressed') === 'false' && !document.querySelector('.drive-dock__btn--record')?.disabled);
  await drive.waitForFunction(() => !document.querySelector('.app-rec'));
  check('drive recording button: turning it off clears REC and the stored key', await drive.evaluate(() => document.querySelector('.drive-dock__btn--record')?.getAttribute('aria-label') === '녹화' && document.querySelector('.drive-dock__btn--record')?.getAttribute('title') === '녹화 시작' && !document.querySelector('.app-rec') && localStorage.getItem('cw-web-screen-record-v1') === null));

  // Layout sheet
  // A reload starts a fresh idle session. Reproduce the unavailable camera
  // state before checking HUD toggles against that state.
  await drive.locator('.drive-stage[data-phase="idle"] .drive-empty-state__action .cw-btn').click();
  await drive.waitForSelector('.drive-stage[data-phase="unavailable"] .drive-empty-state[role="alert"]');
  await drive.locator('.drive-dock__btn--layout').click();
  await drive.waitForSelector('dialog[open] .drive-layout');
  const layoutDefaults = await drive.evaluate(() => ({
    title: document.querySelector('dialog[open] .cw-dialog__title')?.textContent?.trim(),
    orientation: document.querySelector('dialog[open] .cw-dialog__head .drive-layout__orientation')?.querySelector('.cw-segmented__item[aria-pressed="true"]')?.textContent?.trim(),
    mode: document.querySelector('dialog[open] .drive-layout')?.querySelector('.cw-segmented__item[aria-pressed="true"]')?.textContent?.trim(),
    inset: Boolean(document.querySelector('dialog[open] .cw-dialog__head .drive-layout__orientation.cw-segmented--inset')),
    selects: [...document.querySelectorAll('dialog[open] .drive-layout__areas .cw-select[role="combobox"]')].map((s) => s.getAttribute('data-value')),
    ratioHidden: document.querySelectorAll('dialog[open] .drive-layout .cw-number-field').length === 0,
    hud: document.querySelector('dialog[open] .drive-layout .cw-switch')?.getAttribute('aria-checked'),
    resetDisabled: document.querySelector('dialog[open] .cw-dialog__foot .cw-btn--ghost')?.hasAttribute('disabled'),
  }));
  check('drive layout: opens with active orientation, area-1 default, HUD on and reset disabled', layoutDefaults.title === '화면 구성' && layoutDefaults.orientation === '가로 화면' && layoutDefaults.mode === '영역 1 전체' && layoutDefaults.inset && layoutDefaults.selects.join('/') === 'vision/navigation' && layoutDefaults.ratioHidden && layoutDefaults.hud === 'true' && layoutDefaults.resetDisabled === true, JSON.stringify(layoutDefaults));
  await shot(drive, 'layout-dialog-1440-dark');
  await axe(drive, 'drive layout dialog');

  await drive.locator('dialog[open] .drive-layout').getByRole('button', { name: '분할', exact: true }).click();
  await drive.waitForSelector('dialog[open] .drive-layout__divider[role="slider"]');
  await drive.waitForTimeout(320);
  const splitStored = await drive.evaluate(() => JSON.parse(localStorage.getItem('cw-web-prefs-v1')).layouts.horizontal);
  const splitPanes = await drive.evaluate(() => {
    const slots = [...document.querySelectorAll('.drive-workspace__slot')];
    const container = document.querySelector('.drive-workspace__slots');
    const containerStyle = container ? getComputedStyle(container) : null;
    const containerRect = container?.getBoundingClientRect();
    const slotFrames = slots.map((slot) => {
      const after = getComputedStyle(slot, '::after');
      const rect = slot.getBoundingClientRect();
      return {
        after: after.content,
        bg: getComputedStyle(slot).backgroundColor,
        rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
      };
    });
    const divider = document.querySelector('.drive-divider');
    const handle = divider?.querySelector('.drive-divider__handle');
    const rail = divider ? getComputedStyle(divider, '::before') : null;
    const ambient = document.querySelector('.drive-ambient');
    const dRect = divider?.getBoundingClientRect();
    const hRect = handle?.getBoundingClientRect();
    return {
      slots: slots.length,
      stage: document.querySelectorAll('.drive-stage').length,
      navi: document.querySelectorAll('.drive-navi').length,
      naviEmpty: document.querySelector('.drive-navi .drive-empty-state--pane')?.innerText.replace(/\s+/g, ' ').trim(),
      naviBg: document.querySelector('.drive-navi') ? getComputedStyle(document.querySelector('.drive-navi')).backgroundColor : null,
      dockButtons: document.querySelectorAll('.drive-dock .cw-btn').length,
      slotFrames,
      containerInset: containerStyle
        ? [containerStyle.paddingTop, containerStyle.paddingRight, containerStyle.paddingBottom, containerStyle.paddingLeft, containerStyle.borderTopWidth, containerStyle.borderRightWidth, containerStyle.borderBottomWidth, containerStyle.borderLeftWidth, containerStyle.gap]
        : null,
      fullBleed:
        Boolean(containerRect) &&
        slotFrames.length === 2 &&
        Math.abs(slotFrames[0].rect.left - containerRect.left) <= 1 &&
        Math.abs(slotFrames[0].rect.top - containerRect.top) <= 1 &&
        Math.abs(slotFrames[0].rect.height - containerRect.height) <= 1 &&
        Math.abs(slotFrames[0].rect.right - slotFrames[1].rect.left) <= 1 &&
        Math.abs(slotFrames[1].rect.right - containerRect.right) <= 1 &&
        Math.abs(slotFrames[1].rect.top - containerRect.top) <= 1 &&
        Math.abs(slotFrames[1].rect.height - containerRect.height) <= 1,
      rail: rail ? { content: rail.content, bg: rail.backgroundColor, width: rail.width, height: rail.height } : null,
      handle:
        dRect && hRect
          ? {
              w: Math.round(hRect.width),
              h: Math.round(hRect.height),
              centered:
                Math.abs(hRect.left + hRect.width / 2 - (dRect.left + dRect.width / 2)) <= 1 &&
                Math.abs(hRect.top + hRect.height / 2 - (dRect.top + dRect.height / 2)) <= 1 &&
                Boolean(containerRect) &&
                Math.abs(hRect.top + hRect.height / 2 - (containerRect.top + containerRect.height / 2)) <= 2,
            }
          : null,
      ambientShared: ambient?.parentElement?.classList.contains('drive-workspace') ?? false,
    };
  });
  check('drive layout: split areas fill edge-to-edge under a full-length 2px seam line with centered 8x64 gesture handle and shared ambient', (await drive.locator('dialog[open] .drive-layout__divider').getAttribute('aria-valuenow')) === '70' && splitStored.mode === 'split' && splitPanes.slots === 2 && splitPanes.stage === 1 && splitPanes.navi === 1 && splitPanes.naviEmpty?.includes('Carrot Navi') && splitPanes.naviEmpty?.includes('연결 안 됨') && splitPanes.naviEmpty?.includes('연결된 경로 데이터가 없습니다.') && splitPanes.naviBg === 'rgba(0, 0, 0, 0)' && splitPanes.dockButtons === 4 && splitPanes.fullBleed && splitPanes.containerInset?.every((v) => v === '0px' || v === 'normal') && splitPanes.slotFrames.every((f) => f.after === 'none' && f.bg === 'rgba(0, 0, 0, 0)') && splitPanes.rail && splitPanes.rail.content !== 'none' && splitPanes.rail.bg !== 'rgba(0, 0, 0, 0)' && splitPanes.rail.width === '2px' && parseFloat(splitPanes.rail.height) >= 400 && splitPanes.handle && splitPanes.handle.w === 8 && splitPanes.handle.h === 64 && splitPanes.handle.centered && splitPanes.ambientShared, JSON.stringify({ splitStored, splitPanes }));

  const layoutDialogFit = await drive.evaluate(() => {
    const dialog = document.querySelector('dialog[open]');
    const body = dialog?.querySelector('.cw-dialog__body');
    const hud = dialog?.querySelector('.drive-layout__section:last-of-type');
    const divider = dialog?.querySelector('.drive-layout__divider');
    if (!dialog || !body || !hud || !divider) return null;
    const bodyRect = body.getBoundingClientRect();
    const hudRect = hud.getBoundingClientRect();
    const targets = [
      ...dialog.querySelectorAll(
        '.drive-layout .cw-segmented__item, .drive-layout .cw-select, .drive-layout__swap, .cw-dialog__foot .cw-btn',
      ),
    ];
    return {
      fits: body.scrollHeight <= body.clientHeight + 1 && hudRect.bottom <= bodyRect.bottom + 1,
      bodyMaxHeight: getComputedStyle(body).maxHeight,
      minTarget: Math.min(...targets.map((el) => Math.round(el.getBoundingClientRect().height))),
      noStepper: !dialog.querySelector('.drive-layout__ratio, .cw-number-field'),
      dividerInView: divider.getBoundingClientRect().right <= bodyRect.right + 1,
    };
  });
  check('drive layout: split dialog fits without body scroll, keeps 44px touch controls and only the preview divider for ratio changes', layoutDialogFit && layoutDialogFit.fits && layoutDialogFit.bodyMaxHeight === 'none' && layoutDialogFit.minTarget >= 44 && layoutDialogFit.noStepper && layoutDialogFit.dividerInView, JSON.stringify(layoutDialogFit));

  await drive.locator('dialog[open] .drive-layout .cw-switch').click();
  await drive.locator('dialog[open] .cw-dialog__foot .cw-btn--primary').click();
  await drive.waitForFunction(() => !document.querySelector('dialog[open]'));
  await drive.waitForTimeout(100);
  check('drive layout: HUD off persists without mock live overlay or live pill', JSON.parse(await drive.evaluate(() => localStorage.getItem('cw-web-prefs-v1'))).hudVisible === false && (await drive.locator('.drive-stage').getAttribute('data-phase')) === 'unavailable' && (await drive.locator('.drive-stage').getAttribute('data-hud-active')) === 'false' && (await drive.locator('.drive-stage .chud:not([hidden])').count()) === 0 && (await drive.locator('.drive-stage__pill').count()) === 0 && (await drive.locator('.drive-dock').count()) === 1);
  await drive.locator('.drive-dock__btn--layout').click();
  await drive.waitForSelector('dialog[open] .drive-layout');
  await drive.locator('dialog[open] .drive-layout .cw-switch').click();
  await drive.locator('dialog[open] .cw-dialog__foot .cw-btn--primary').click();
  await drive.waitForFunction(() => !document.querySelector('dialog[open]'));
  await drive.waitForTimeout(100);
  check('drive layout: HUD on restores persisted setting without fake live overlay', JSON.parse(await drive.evaluate(() => localStorage.getItem('cw-web-prefs-v1'))).hudVisible === true && (await drive.locator('.drive-stage').getAttribute('data-phase')) === 'unavailable' && (await drive.locator('.drive-stage').getAttribute('data-hud-active')) === 'false' && (await drive.locator('.drive-stage .chud:not([hidden])').count()) === 0);

  await drive.locator('.drive-dock__btn--layout').click();
  await drive.waitForSelector('dialog[open] .drive-layout');
  const areaSelects = drive.locator('dialog[open] .drive-layout__areas .cw-select[role="combobox"]');
  await chooseSelectOption(drive, areaSelects.nth(1), 'Drive Insights');
  await drive.waitForTimeout(60);
  const insightsSplit = await drive.evaluate(() => ({
    selects: [...document.querySelectorAll('dialog[open] .drive-layout__areas .cw-select[role="combobox"]')].map((s) => s.getAttribute('data-value')),
    insights: document.querySelectorAll('.drive-insights').length,
    empty: document.querySelector('.drive-insights .drive-empty-state--pane')?.innerText.replace(/\s+/g, ' ').trim(),
    bg: document.querySelector('.drive-insights') ? getComputedStyle(document.querySelector('.drive-insights')).backgroundColor : null,
  }));
  check('drive layout: area 2 selects Drive Insights with transparent empty state', insightsSplit.selects.join('/') === 'vision/drive_insights' && insightsSplit.insights === 1 && insightsSplit.empty?.includes('Drive Insights') && insightsSplit.empty?.includes('연결 안 됨') && insightsSplit.empty?.includes('연결된 주행 분석 데이터가 없습니다.') && insightsSplit.bg === 'rgba(0, 0, 0, 0)', JSON.stringify(insightsSplit));
  await drive.locator('dialog[open] .drive-layout__swap').click();
  await drive.waitForTimeout(60);
  check('drive layout: swap exchanges both area contents', (await areaSelects.nth(0).getAttribute('data-value')) === 'drive_insights' && (await areaSelects.nth(1).getAttribute('data-value')) === 'vision' && (await drive.locator('.drive-workspace__slot').count()) === 2);
  await chooseSelectOption(drive, areaSelects.nth(1), 'Drive Insights');
  await drive.waitForTimeout(60);
  check('drive layout: duplicate content selection swaps instead of duplicating', (await areaSelects.nth(0).getAttribute('data-value')) === 'vision' && (await areaSelects.nth(1).getAttribute('data-value')) === 'drive_insights' && (await drive.locator('.drive-stage').count()) === 1 && (await drive.locator('.drive-insights').count()) === 1);
  await drive.locator('dialog[open] .cw-dialog__foot .cw-btn--ghost').click();
  await drive.waitForTimeout(100);
  const afterReset = await drive.evaluate(() => ({
    mode: document.querySelector('dialog[open] .drive-layout')?.querySelector('.cw-segmented__item[aria-pressed="true"]')?.textContent?.trim(),
    selects: [...document.querySelectorAll('dialog[open] .drive-layout__areas .cw-select[role="combobox"]')].map((s) => s.getAttribute('data-value')),
    hud: document.querySelector('dialog[open] .drive-layout .cw-switch')?.getAttribute('aria-checked'),
    resetDisabled: document.querySelector('dialog[open] .cw-dialog__foot .cw-btn--ghost')?.hasAttribute('disabled'),
    ratioGone: document.querySelectorAll('dialog[open] .drive-layout .cw-number-field').length === 0,
    navi: document.querySelectorAll('.drive-navi').length,
  }));
  check('drive layout: reset restores area-1 Vision/Navi, HUD on, 70% and disables reset', afterReset.mode === '영역 1 전체' && afterReset.selects.join('/') === 'vision/navigation' && afterReset.hud === 'true' && afterReset.resetDisabled === true && afterReset.ratioGone && afterReset.navi === 0, JSON.stringify(afterReset));

  await drive.locator('dialog[open] .drive-layout').getByRole('button', { name: '분할', exact: true }).click();
  await drive.waitForSelector('dialog[open] .drive-layout__divider[role="slider"]');
  await chooseSelectOption(drive, drive.locator('dialog[open] .drive-layout__areas .cw-select[role="combobox"]').nth(1), 'Drive Insights');
  const previewDivider = drive.locator('dialog[open] .drive-layout__divider[role="slider"]');
  const checkRatio = async (percent) =>
    (await previewDivider.getAttribute('aria-valuenow')) === String(percent) &&
    JSON.parse(await drive.evaluate(() => localStorage.getItem('cw-web-prefs-v1'))).layouts.horizontal.ratio === percent / 100;
  await previewDivider.press('ArrowLeft');
  check('drive layout: preview divider lowers 70 to 65 and persists', await checkRatio(65));
  await previewDivider.press('End');
  check('drive layout: End returns the preview divider to its upper bound', await checkRatio(70));
  await previewDivider.press('ArrowLeft');
  check('drive layout: divider returns to 65% for persisted split layout', await checkRatio(65));
  await drive.locator('dialog[open] .cw-dialog__foot .cw-btn--primary').click();
  await drive.waitForFunction(() => !document.querySelector('dialog[open]'));
  await drive.waitForTimeout(100);
  check('drive layout: done applies split stage + insights and 65% divider', (await drive.locator('.drive-workspace__slot').count()) === 2 && (await drive.locator('.drive-stage').count()) === 1 && (await drive.locator('.drive-insights').count()) === 1 && (await drive.locator('.drive-navi').count()) === 0 && (await drive.locator('.drive-divider').getAttribute('aria-valuenow')) === '65');

  // Divider keyboard + pointer resizing
  const divider = drive.locator('.drive-divider');
  await divider.focus();
  await drive.keyboard.press('ArrowLeft');
  check('drive divider: ArrowLeft lowers ratio from 65 to 60', (await divider.getAttribute('aria-valuenow')) === '60');
  await drive.keyboard.press('ArrowRight');
  check('drive divider: ArrowRight raises ratio to 65', (await divider.getAttribute('aria-valuenow')) === '65');
  await drive.keyboard.press('Home');
  const homeVal = await divider.getAttribute('aria-valuenow');
  await drive.keyboard.press('End');
  const endVal = await divider.getAttribute('aria-valuenow');
  await drive.keyboard.press('ArrowLeft');
  await drive.keyboard.press('ArrowLeft');
  check('drive divider: Home/End clamp 30–70 and arrow keys step back to 60', homeVal === '30' && endVal === '70' && (await divider.getAttribute('aria-valuenow')) === '60' && (await divider.getAttribute('aria-orientation')) === 'vertical', `home=${homeVal} end=${endVal}`);
  await drive.waitForTimeout(320);
  const dragGeometry = await drive.evaluate(() => {
    const s = document.querySelector('.drive-workspace__slots').getBoundingClientRect();
    const d = document.querySelector('.drive-divider').getBoundingClientRect();
    return { sx: s.x, sw: s.width, dx: d.x + d.width / 2, dy: d.y + d.height / 2 };
  });
  const handleState = () =>
    drive.evaluate(() => {
      const handle = document.querySelector('.drive-divider__handle');
      const dividerEl = document.querySelector('.drive-divider');
      if (!handle) return null;
      const cs = getComputedStyle(handle);
      const rect = handle.getBoundingClientRect();
      return {
        w: Math.round(rect.width),
        h: Math.round(rect.height),
        bg: cs.backgroundColor,
        dragging: dividerEl?.getAttribute('data-dragging'),
      };
    });
  await drive.evaluate(() => document.activeElement?.blur?.());
  await drive.mouse.move(4, 4);
  await drive.waitForTimeout(180);
  const handleDefault = await handleState();
  await divider.hover();
  await drive.waitForTimeout(180);
  const handleHover = await handleState();
  await drive.mouse.move(dragGeometry.dx, dragGeometry.dy);
  await drive.mouse.down();
  await drive.waitForTimeout(180);
  const handleDragging = await handleState();
  await drive.mouse.move(dragGeometry.sx + dragGeometry.sw * 0.5, dragGeometry.dy, { steps: 5 });
  await drive.mouse.up();
  await drive.waitForTimeout(100);
  const handleAfter = await handleState();
  check('drive divider: gesture handle is clearly visible (8x64), grows on hover (12x64) and accents while dragging (12x64)', handleDefault && handleDefault.w === 8 && handleDefault.h === 64 && handleDefault.dragging === 'false' && handleHover && handleHover.w === 12 && handleHover.h === 64 && handleHover.bg !== handleDefault.bg && handleDragging && handleDragging.w === 12 && handleDragging.h === 64 && handleDragging.bg !== handleHover.bg && handleDragging.bg !== handleDefault.bg && handleDragging.dragging === 'true' && handleAfter && handleAfter.dragging === 'false' && (handleAfter.w === 8 || handleAfter.w === 12), JSON.stringify({ handleDefault, handleHover, handleDragging, handleAfter }));
  const draggedValue = Number(await divider.getAttribute('aria-valuenow'));
  check('drive divider: pointer drag updates split ratio near 50%', Math.abs(draggedValue - 50) <= 2, `now=${draggedValue}`);

  const snapGeometry = await drive.evaluate(() => {
    const s = document.querySelector('.drive-workspace__slots').getBoundingClientRect();
    const d = document.querySelector('.drive-divider').getBoundingClientRect();
    return { sx: s.x, sw: s.width, dx: d.x + d.width / 2, dy: d.y + d.height / 2 };
  });
  const readSnapState = () =>
    drive.evaluate(() => {
      const slots = document.querySelector('.drive-workspace__slots');
      const dividerEl = document.querySelector('.drive-divider');
      const handle = dividerEl?.querySelector('.drive-divider__handle');
      const readout = dividerEl?.querySelector('.drive-divider__readout');
      const area1 = document.querySelector('.drive-workspace__slot--area1')?.getBoundingClientRect();
      const area2 = document.querySelector('.drive-workspace__slot--area2')?.getBoundingClientRect();
      const dividerRect = dividerEl?.getBoundingClientRect();
      const slotsRect = slots?.getBoundingClientRect();
      if (!slots || !dividerEl || !handle || !readout || !area1 || !area2 || !dividerRect || !slotsRect) return null;
      return {
        aria: dividerEl.getAttribute('aria-valuenow'),
        resizing: slots.getAttribute('data-resizing'),
        settling: slots.getAttribute('data-settling'),
        slotRatio: Number((area1.width / (area1.width + area2.width)).toFixed(3)),
        dividerPercent: Number((((dividerRect.left + dividerRect.width / 2 - slotsRect.left) / slotsRect.width) * 100).toFixed(1)),
        handleW: Math.round(handle.getBoundingClientRect().width),
        readout: readout.textContent.trim(),
        readoutOpacity: Number(getComputedStyle(readout).opacity),
        slotTransition: getComputedStyle(document.querySelector('.drive-workspace__slot--area1')).transitionProperty,
        dividerTransition: getComputedStyle(dividerEl).transitionProperty,
        stored: JSON.parse(localStorage.getItem('cw-web-prefs-v1')).layouts.horizontal.ratio,
      };
    });
  await drive.mouse.move(snapGeometry.dx, snapGeometry.dy);
  await drive.mouse.down();
  await drive.mouse.move(snapGeometry.sx + snapGeometry.sw * 0.62, snapGeometry.dy, { steps: 8 });
  await drive.waitForTimeout(160);
  const liveDrag = await readSnapState();
  await drive.mouse.up();
  await drive.waitForTimeout(40);
  const snapping = await readSnapState();
  await drive.waitForTimeout(480);
  const settledDrag = await readSnapState();
  check('drive divider: drag tracks continuously (62%) with readout, then settles smoothly to 5% snap (60%) while persisting', liveDrag && Math.abs(Number(liveDrag.aria) - 62) <= 1 && Math.abs(liveDrag.slotRatio - 0.62) <= 0.012 && liveDrag.resizing === 'true' && liveDrag.settling === 'false' && liveDrag.stored === 0.5 && liveDrag.handleW === 12 && liveDrag.readout === `${liveDrag.aria}%` && liveDrag.readoutOpacity > 0.9 && liveDrag.slotTransition === 'none' && liveDrag.dividerTransition === 'none' && snapping && snapping.aria === '60' && snapping.resizing === 'false' && snapping.settling === 'true' && snapping.stored === 0.6 && snapping.readout === '60%' && snapping.slotTransition.includes('flex-grow') && snapping.dividerTransition.includes('left') && snapping.readoutOpacity > 0.5 && settledDrag && settledDrag.aria === '60' && settledDrag.resizing === 'false' && settledDrag.settling === 'false' && settledDrag.stored === 0.6 && Math.abs(settledDrag.slotRatio - 0.6) <= 0.005 && settledDrag.readoutOpacity < 0.05, JSON.stringify({ liveDrag, snapping, settledDrag }));
  await divider.focus();
  await drive.keyboard.press('End');
  await drive.keyboard.press('ArrowLeft');
  await drive.keyboard.press('ArrowLeft');
  check('drive divider: keyboard returns to 60% before reload', (await divider.getAttribute('aria-valuenow')) === '60');
  await shot(drive, 'drive-split-insights-1440-dark');
  await axe(drive, 'drive split insights dark');

  await drive.reload({ waitUntil: 'networkidle' });
  await drive.waitForSelector('.drive-workspace[data-status="ready"] .drive-dock');
  await drive.waitForTimeout(120);
  const persisted = await drive.evaluate(() => ({
    layout: JSON.parse(localStorage.getItem('cw-web-prefs-v1')),
    accelerator: document.querySelector('.app-gpu[data-connected="true"]')?.getAttribute('aria-label'),
    rec: Boolean(document.querySelector('.app-rec')),
    notifications: document.querySelector('.app-notifications')?.getAttribute('aria-label'),
    slots: document.querySelectorAll('.drive-workspace__slot').length,
    insights: document.querySelectorAll('.drive-insights').length,
    divider: document.querySelector('.drive-divider')?.getAttribute('aria-valuenow'),
    sound: document.querySelector('.drive-dock .cw-btn[aria-label="소리"]')?.getAttribute('aria-pressed'),
    dockButtons: [...document.querySelectorAll('.drive-dock .cw-btn')].map((b) => b.getAttribute('aria-label')),
    phase: document.querySelector('.drive-stage')?.getAttribute('data-phase'),
    chudVisible: Boolean(document.querySelector('.drive-stage .chud:not([hidden])')),
    insightsEmpty: document.querySelector('.drive-insights .drive-empty-state--pane')?.innerText.replace(/\s+/g, ' ').trim(),
  }));
  check('drive persistence: layout, ratio, HUD, accelerator status, read notifications, sound and idle phase survive reload', persisted.slots === 2 && persisted.insights === 1 && persisted.divider === '60' && persisted.layout.layouts.horizontal.mode === 'split' && persisted.layout.layouts.horizontal.area1 === 'vision' && persisted.layout.layouts.horizontal.area2 === 'drive_insights' && persisted.layout.layouts.horizontal.ratio === 0.6 && persisted.layout.hudVisible === true && persisted.layout.soundEnabled === true && persisted.accelerator === 'eGPU 연결됨 · 설정 열기' && persisted.rec === false && persisted.notifications === '알림' && persisted.sound === 'true' && persisted.dockButtons.join('/') === '화면 구성/목적지/소리/녹화' && persisted.phase === 'idle' && !persisted.chudVisible && persisted.insightsEmpty?.includes('Drive Insights'), JSON.stringify(persisted));

  // Replay
  await drive.goto(`${BASE}#/logs/replay/seg-1?demo=1`, { waitUntil: 'networkidle' });
  await drive.waitForSelector('.replay-workspace');
  await drive.waitForTimeout(120);
  const replayInfo = await drive.evaluate(() => {
    const main = document.querySelector('.app-main');
    const ws = document.querySelector('.replay-workspace');
    const h = document.querySelector('h1');
    return {
      title: document.title,
      heading: h?.textContent?.trim(),
      headingWidth: h ? Math.round(h.getBoundingClientRect().width) : 99,
      workspaceClass: main?.classList.contains('app-main--workspace'),
      chip: document.querySelector('.replay-chip')?.textContent?.replace(/\s+/g, ' ').trim(),
      hud: Boolean(document.querySelector('.replay-stage .replay-hud')),
      prevDisabled: document.querySelector('.replay-transport .cw-icon-btn')?.hasAttribute('disabled'),
      tabs: [...document.querySelectorAll('.replay-side .cw-segmented__item')].map((b) => b.textContent.trim()),
      events: document.querySelectorAll('.replay-event').length,
      time: document.querySelector('.replay-transport__time')?.textContent?.trim(),
      fits: Math.round(ws.getBoundingClientRect().width) === Math.round(main.getBoundingClientRect().width),
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  check('replay: full-bleed route shows segment chip, transport, tabs and events without visible page title', replayInfo.title === '로그 · Carrot Web' && replayInfo.heading === '주행 리플레이' && replayInfo.headingWidth <= 1 && replayInfo.workspaceClass && replayInfo.chip.includes('구간 1 / 12') && replayInfo.chip.includes('08:12:04') && replayInfo.hud === false && replayInfo.prevDisabled === true && replayInfo.tabs.join('/') === '이벤트/그래프/전방/분석' && replayInfo.events === 4 && replayInfo.time === '0:00 / 3:00' && replayInfo.fits && replayInfo.overflowX <= 1, JSON.stringify(replayInfo));
  await shot(drive, 'replay-1440-dark');
  await axe(drive, 'replay desktop dark');

  await drive.locator('.replay-side').getByRole('button', { name: '그래프', exact: true }).click();
  check('replay: Graphs tab renders three charts', (await drive.locator('.replay-graphs .replay-graph').count()) === 3);
  await drive.locator('.replay-side').getByRole('button', { name: '전방', exact: true }).click();
  check('replay: Forward tab renders sensor plot and object metrics', (await drive.locator('.replay-forward').count()) === 1 && (await drive.locator('.replay-forward').innerText()).includes('26.4 m'));
  await drive.locator('.replay-side').getByRole('button', { name: '분석', exact: true }).click();
  check('replay: Analysis tab renders sample metrics and note', (await drive.locator('.replay-analysis .replay-kv__row').count()) === 5 && (await drive.locator('.replay-analysis .replay-note').innerText()).includes('예시 데이터'));
  await drive.locator('.replay-side').getByRole('button', { name: '이벤트', exact: true }).click();

  await drive.locator('.replay-hud-toggle .cw-switch').click();
  await drive.waitForSelector('.replay-stage .replay-hud');
  check('replay: HUD toggle shows replay HUD and persists preference', (await drive.locator('.replay-stage .replay-hud').count()) === 1 && JSON.parse(await drive.evaluate(() => localStorage.getItem('cw-web-prefs-v1'))).replayHudVisible === true);

  await drive.locator('.replay-transport__play').click();
  await drive.waitForFunction(
    () => {
      const text = document.querySelector('.replay-transport__time')?.textContent || '';
      return !text.startsWith('0:00');
    },
    null,
    { timeout: 4000 },
  );
  const timeAfterPlay = await drive.locator('.replay-transport__time').innerText();
  await drive.locator('.replay-transport__play').click();
  await drive.waitForTimeout(1100);
  const timeAfterPause = await drive.locator('.replay-transport__time').innerText();
  check('replay: play advances the timeline and pause holds it', timeAfterPlay !== '0:00 / 3:00' && timeAfterPause === timeAfterPlay, `${timeAfterPlay} vs ${timeAfterPause}`);
  const speedButton = drive.locator('.replay-speed');
  await speedButton.click();
  const speed2 = await speedButton.innerText();
  await speedButton.click();
  const speed4 = await speedButton.innerText();
  await speedButton.click();
  const speed1 = await speedButton.innerText();
  check('replay: speed cycles 1×→2×→4×→1×', speed2 === '2×' && speed4 === '4×' && speed1 === '1×', `${speed2}/${speed4}/${speed1}`);

  await drive.locator('.replay-transport').getByRole('button', { name: '다음 구간' }).click();
  await waitHash(drive, '#/logs/replay/seg-2?demo=1');
  await drive.waitForFunction(() => document.querySelector('.replay-chip')?.textContent?.includes('구간 2 / 12') ?? false, null, { timeout: 4000 });
  check('replay: next segment navigates to seg-2 and updates chip', (await drive.locator('.replay-chip').innerText()).includes('08:13:04'));
  await drive.locator('.replay-transport').getByRole('button', { name: '다음 구간' }).click();
  await waitHash(drive, '#/logs/replay/seg-3?demo=1');
  await drive.waitForFunction(() => document.querySelector('.replay-chip')?.textContent?.includes('구간 3 / 12') ?? false, null, { timeout: 4000 });
  await drive.goto(`${BASE}#/logs/replay/seg-14?demo=1`, { waitUntil: 'networkidle' });
  await drive.locator('.replay-chip').filter({ hasText: '구간 12 / 12' }).waitFor();
  check('replay: final segment disables next while previous stays enabled', (await drive.locator('.replay-transport').getByRole('button', { name: '다음 구간' }).isDisabled()) && !(await drive.locator('.replay-transport').getByRole('button', { name: '이전 구간' }).isDisabled()));
  check('replay: segment navigation resets playback state and shows play action', (await drive.locator('.replay-transport__time').innerText()).startsWith('0:00 /') && (await drive.locator('.replay-transport__play').getAttribute('aria-label')) === '재생');

  await drive.goto(`${BASE}#/logs/replay/does-not-exist`, { waitUntil: 'networkidle' });
  await drive.waitForSelector('.replay-state__panel[role="alert"]');
  check('replay: unknown segment shows not-found state with back action', (await drive.locator('.replay-state__panel').innerText()).includes('리플레이 구간을 찾을 수 없습니다') && (await drive.getByRole('button', { name: '로그로', exact: true }).count()) === 1);
  await axe(drive, 'replay not found state');
  await drive.getByRole('button', { name: '로그로', exact: true }).click();
  await waitHash(drive, '#/logs');
  await drive.waitForSelector('.logs-records');
  await driveCtx.close();

  // ---------- Drive mobile 390 + 320 ----------
  const driveMobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', locale: 'ko-KR' });
  const mobileDrive = await driveMobileCtx.newPage();
  mobileDrive.setDefaultTimeout(6000);
  track(mobileDrive, errors);
  await mobileDrive.addInitScript(() => {
    window.__CW_WEB_MOCK__ = { visionDelayMs: 140, driveDelayMs: 6 };
  });
  await mobileDrive.goto(`${BASE}#/drive`, { waitUntil: 'networkidle' });
  await mobileDrive.waitForSelector('.drive-workspace[data-status="ready"] .drive-dock');
  await mobileDrive.waitForSelector('.app-gpu[data-connected="true"]');
  await mobileDrive.waitForTimeout(100);
  const mobileDriveInfo = await mobileDrive.evaluate(() => {
    const ws = document.querySelector('.drive-workspace').getBoundingClientRect();
    const bar = document.querySelector('.app-topbar');
    const bottom = document.querySelector('.app-bottomnav').getBoundingClientRect();
    const dock = document.querySelector('.drive-dock').getBoundingClientRect();
    const text = document.querySelector('.drive-dock__text');
    const action = document.querySelector('.drive-empty-state__action .cw-btn')?.getBoundingClientRect();
    const status = document.querySelector('.drive-empty-state--stage')?.getBoundingClientRect();
    return {
      top: Math.round(ws.top),
      bottom: Math.round(ws.bottom),
      vh: window.innerHeight,
      bottomNavTop: Math.round(bottom.top),
      barHeight: Math.round(bar.getBoundingClientRect().height),
      barOverflow: bar.scrollWidth - bar.clientWidth,
      dockLeft: Math.round(dock.left),
      dockRight: Math.round(dock.right),
      vw: window.innerWidth,
      dockTextClip: getComputedStyle(text).position === 'absolute',
      dockButtons: [...document.querySelectorAll('.drive-dock .cw-btn')].map((b) => b.getAttribute('aria-label')),
      dockButtonSizes: [...document.querySelectorAll('.drive-dock .cw-btn')].map((b) => Math.round(b.getBoundingClientRect().width)),
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      acceleratorHeight: Math.round(bar.querySelector('.app-gpu').getBoundingClientRect().height),
      accelerator: bar.querySelector('.app-gpu')?.getAttribute('aria-label'),
      notifications: bar.querySelector('.app-notifications')?.getAttribute('aria-label'),
      tip: Boolean(bar.querySelector('.app-tip')),
      action: action ? { left: Math.round(action.left), right: Math.round(action.right), h: Math.round(action.height) } : null,
      statusInside: status ? status.left >= ws.left - 1 && status.right <= ws.right + 1 && status.top >= ws.top - 1 && status.bottom <= dock.top : false,
    };
  });
  check('drive mobile 390: workspace fits between app bar and bottom nav, labeled 4-button dock, compact topbar', mobileDriveInfo.top === 64 && mobileDriveInfo.barHeight === 64 && mobileDriveInfo.barOverflow <= 1 && mobileDriveInfo.bottomNavTop >= mobileDriveInfo.bottom - 1 && mobileDriveInfo.overflowX <= 1 && mobileDriveInfo.dockLeft >= 0 && mobileDriveInfo.dockRight <= mobileDriveInfo.vw && !mobileDriveInfo.dockTextClip && mobileDriveInfo.dockButtons.join('/') === '화면 구성/목적지/소리/녹화' && mobileDriveInfo.dockButtonSizes.every((w) => w >= 44) && mobileDriveInfo.acceleratorHeight >= 44 && mobileDriveInfo.accelerator === 'eGPU 연결됨 · 설정 열기' && mobileDriveInfo.notifications === '알림 1' && !mobileDriveInfo.tip, JSON.stringify(mobileDriveInfo));
  check('drive mobile 390: Vision status + start action fit above the dock without clipping', mobileDriveInfo.action && mobileDriveInfo.action.left >= 0 && mobileDriveInfo.action.right <= 390 && mobileDriveInfo.action.h >= 44 && mobileDriveInfo.statusInside, JSON.stringify({ action: mobileDriveInfo.action, statusInside: mobileDriveInfo.statusInside }));
  await shot(mobileDrive, 'drive-idle-390-dark');
  await axe(mobileDrive, 'drive idle mobile dark');
  await mobileDrive.locator('.drive-empty-state__action .cw-btn').click();
  await mobileDrive.waitForSelector('.drive-stage[data-phase="connecting"] .drive-empty-state');
  await mobileDrive.waitForSelector('.drive-stage[data-phase="unavailable"] .drive-empty-state[role="alert"]', { timeout: 4000 });
  await mobileDrive.waitForTimeout(80);
  const mobileUnavailable = await mobileDrive.evaluate(() => ({
    phase: document.querySelector('.drive-stage')?.getAttribute('data-phase'),
    text: document.querySelector('.drive-stage .drive-empty-state')?.innerText.replace(/\s+/g, ' ').trim(),
    action: document.querySelector('.drive-empty-state__action .cw-btn')?.getAttribute('aria-label'),
    chudVisible: Boolean(document.querySelector('.drive-stage .chud:not([hidden])')),
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
  }));
  check('drive mobile 390: unavailable flow shows retry without mock HUD and stays overflow-free', mobileUnavailable.phase === 'unavailable' && mobileUnavailable.text.includes('사용할 수 없음') && mobileUnavailable.action === '다시 시도' && !mobileUnavailable.chudVisible && mobileUnavailable.overflowX <= 1, JSON.stringify(mobileUnavailable));
  await mobileDrive.screenshot({ path: path.join(SHOTS, 'drive-unavailable-390-dark.png') });
  await mobileDrive.locator('.drive-dock__btn--layout').click();
  await mobileDrive.waitForSelector('dialog[open] .drive-layout');
  await mobileDrive.locator('dialog[open] .drive-layout').getByRole('button', { name: '분할', exact: true }).click();
  await mobileDrive.waitForSelector('dialog[open] .drive-layout__divider[role="slider"]');
  await mobileDrive.waitForTimeout(320);
  const mobileDialogInfo = await mobileDrive.evaluate(() => {
    const d = document.querySelector('dialog[open]');
    const r = d.getBoundingClientRect();
    const body = d.querySelector('.cw-dialog__body');
    const area = d.querySelector('.drive-layout__areas').getBoundingClientRect();
    const swap = d.querySelector('.drive-layout__swap').getBoundingClientRect();
    const targets = [
      ...d.querySelectorAll(
        '.drive-layout .cw-segmented__item, .drive-layout .cw-select, .drive-layout__swap, .cw-dialog__foot .cw-btn',
      ),
    ];
    const inlineFields = [...d.querySelectorAll('.drive-layout__field')].map((field) => {
      const label = field.querySelector('.drive-layout__label').getBoundingClientRect();
      const select = field.querySelector('.cw-select-wrap').getBoundingClientRect();
      return select.left >= label.right - 1 && Math.abs((select.top + select.bottom) / 2 - (label.top + label.bottom) / 2) <= 2;
    });
    return {
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
      w: window.innerWidth,
      h: window.innerHeight,
      scrollW: d.scrollWidth,
      clientW: d.clientWidth,
      bodyScrollable: body.scrollHeight > body.clientHeight + 1,
      minTarget: Math.min(...targets.map((el) => Math.round(el.getBoundingClientRect().height))),
      inlineFields: inlineFields.length === 2 && inlineFields.every(Boolean),
      swapFullWidth: Math.abs(swap.width - area.width) <= 1,
    };
  });
  check('drive mobile 390: split layout dialog fits without body scroll, uses inline area fields and 44px controls', mobileDialogInfo.left >= 0 && mobileDialogInfo.right <= mobileDialogInfo.w && mobileDialogInfo.top >= 0 && mobileDialogInfo.bottom <= mobileDialogInfo.h && mobileDialogInfo.scrollW <= mobileDialogInfo.clientW + 1 && !mobileDialogInfo.bodyScrollable && mobileDialogInfo.minTarget >= 44 && mobileDialogInfo.inlineFields, JSON.stringify(mobileDialogInfo));
  await mobileDrive.screenshot({ path: path.join(SHOTS, 'layout-dialog-390-dark.png') });
  await mobileDrive.locator('dialog[open] .cw-dialog__foot .cw-btn--ghost').click();
  await mobileDrive.waitForTimeout(60);
  await mobileDrive.keyboard.press('Escape');
  await mobileDrive.waitForFunction(() => !document.querySelector('dialog[open]'));
  await mobileDrive.goto(`${BASE}#/logs/replay/seg-1?demo=1`, { waitUntil: 'networkidle' });
  await mobileDrive.waitForSelector('.replay-workspace');
  await mobileDrive.waitForTimeout(100);
  const mobileReplayInfo = await mobileDrive.evaluate(() => {
    const ws = document.querySelector('.replay-workspace');
    const stage = document.querySelector('.replay-stage').getBoundingClientRect();
    const side = document.querySelector('.replay-side').getBoundingClientRect();
    const transport = document.querySelector('.replay-transport').getBoundingClientRect();
    return { direction: getComputedStyle(ws).flexDirection, stacked: side.top >= stage.bottom - 1, overflowX: document.documentElement.scrollWidth - window.innerWidth, transportLeft: transport.left, transportRight: transport.right };
  });
  check('drive mobile 390: replay stacks stage above insights with no horizontal overflow', mobileReplayInfo.direction === 'column' && mobileReplayInfo.stacked && mobileReplayInfo.overflowX <= 1 && mobileReplayInfo.transportLeft >= 0 && mobileReplayInfo.transportRight <= 390, JSON.stringify(mobileReplayInfo));
  await axe(mobileDrive, 'replay mobile dark');
  await mobileDrive.screenshot({ path: path.join(SHOTS, 'replay-390-dark.png') });
  await mobileDrive.setViewportSize({ width: 320, height: 700 });
  await mobileDrive.goto(`${BASE}#/drive`, { waitUntil: 'networkidle' });
  await mobileDrive.waitForSelector('.drive-workspace[data-status="ready"] .drive-dock');
  await mobileDrive.waitForTimeout(100);
  const smallDrive = await mobileDrive.evaluate(() => {
    const bar = document.querySelector('.app-topbar');
    const ws = document.querySelector('.drive-workspace').getBoundingClientRect();
    const dock = document.querySelector('.drive-dock').getBoundingClientRect();
    const status = document.querySelector('.drive-empty-state--stage')?.getBoundingClientRect();
    const action = document.querySelector('.drive-empty-state__action .cw-btn')?.getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      barOverflow: bar.scrollWidth - bar.clientWidth,
      barHeight: Math.round(bar.getBoundingClientRect().height),
      dockLeft: dock.left,
      dockRight: dock.right,
      vw: window.innerWidth,
      dockButtons: document.querySelectorAll('.drive-dock .cw-btn').length,
      actionFits: action ? action.left >= ws.left && action.right <= ws.right && action.height >= 44 : false,
      statusAboveDock: status ? status.bottom <= dock.top && status.left >= ws.left - 1 && status.right <= ws.right + 1 : false,
    };
  });
  check('drive 320: topbar one row, 4-button dock and Vision status/action fit without horizontal overflow', smallDrive.overflowX <= 1 && smallDrive.barOverflow <= 1 && smallDrive.barHeight <= 72 && smallDrive.dockLeft >= 0 && smallDrive.dockRight <= smallDrive.vw && smallDrive.dockButtons === 4 && smallDrive.actionFits && smallDrive.statusAboveDock, JSON.stringify(smallDrive));
  await axe(mobileDrive, 'drive idle 320 dark');
  await shot(mobileDrive, 'drive-320-dark');
  await driveMobileCtx.close();

  // ---------- Drive light theme contrast + ambient ----------
  const driveLightCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', locale: 'ko-KR' });
  const driveLight = await driveLightCtx.newPage();
  driveLight.setDefaultTimeout(6000);
  track(driveLight, errors);
  await driveLight.addInitScript(() => {
    localStorage.setItem('cw-theme-mode', 'light');
    localStorage.setItem('cw-theme', 'light');
    window.__CW_WEB_MOCK__ = { driveDelayMs: 6, visionDelayMs: 140 };
  });
  await driveLight.goto(`${BASE}#/drive`, { waitUntil: 'networkidle' });
  await driveLight.waitForSelector('.drive-workspace[data-status="ready"] .drive-dock');
  await driveLight.waitForTimeout(200);
  const lightDriveInfo = await driveLight.evaluate(() => {
    const ws = document.querySelector('.drive-workspace');
    const dock = document.querySelector('.drive-dock');
    const stage = document.querySelector('.drive-stage');
    const canvas = ws?.querySelector(':scope > .drive-ambient');
    const probe = (color) => {
      const el = document.createElement('div');
      el.style.color = color;
      el.style.position = 'absolute';
      el.style.visibility = 'hidden';
      document.body.append(el);
      const resolved = getComputedStyle(el).color;
      el.remove();
      const cv = document.createElement('canvas');
      cv.width = cv.height = 1;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = resolved;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const lum = ([r, g, b]) => {
      const f = (v) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const contrast = (fg, bg) => {
      const l1 = lum(probe(fg));
      const l2 = lum(probe(bg));
      return Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100;
    };
    const dockStyle = getComputedStyle(dock);
    let painted = 0;
    if (canvas && canvas.width > 1) {
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      const step = Math.max(4, Math.floor(data.length / 4 / 4000) * 4);
      for (let i = 3; i < data.length; i += step) if (data[i] > 0) painted += 1;
    }
    return {
      theme: document.documentElement.dataset.theme,
      dockBg: dockStyle.backgroundColor,
      dockBorderStyle: dockStyle.borderTopStyle,
      workspaceBg: getComputedStyle(ws).backgroundColor,
      workspaceBgImage: getComputedStyle(ws).backgroundImage,
      stageBg: getComputedStyle(stage).backgroundImage,
      statusColors: getComputedStyle(document.querySelector('.drive-empty-state__name')).color + '|' + getComputedStyle(document.querySelector('.drive-empty-state__hint')).color,
      ambientGlobal: canvas?.parentElement === ws && !document.querySelector('.drive-stage .drive-ambient'),
      ambient: canvas ? { w: canvas.width, h: canvas.height, painted } : null,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      chudVisible: Boolean(document.querySelector('.drive-stage .chud:not([hidden])')),
      contrast: {
        statusName: contrast('var(--cw-fg-default)', 'var(--cw-bg-canvas)'),
        hint: contrast('var(--cw-fg-muted)', 'var(--cw-bg-canvas)'),
        dockBtn: contrast('var(--cw-fg-default)', dockStyle.backgroundColor),
        dockBorder: contrast(dockStyle.borderTopColor, dockStyle.backgroundColor),
        primaryBtn: contrast('var(--cw-fg-on-accent)', 'var(--cw-accent-bg-default)'),
      },
    };
  });
  check('drive light: workspace, ambient and dock follow light theme with AA text and visible dock edge', lightDriveInfo.theme === 'light' && lightDriveInfo.workspaceBgImage.includes('radial-gradient') && lightDriveInfo.stageBg === 'none' && lightDriveInfo.ambientGlobal === true && lightDriveInfo.ambient && lightDriveInfo.ambient.painted > 20 && lightDriveInfo.contrast.statusName >= 4.5 && lightDriveInfo.contrast.hint >= 4.5 && lightDriveInfo.contrast.dockBtn >= 4.5 && lightDriveInfo.contrast.dockBorder >= 1.5 && lightDriveInfo.contrast.primaryBtn >= 4.5 && lightDriveInfo.overflowX <= 1 && !lightDriveInfo.chudVisible, JSON.stringify(lightDriveInfo));
  await shot(driveLight, 'drive-idle-1440-light');
  await axe(driveLight, 'drive idle desktop light');
  await driveLight.locator('.drive-empty-state__action .cw-btn').click();
  await driveLight.waitForSelector('.drive-stage[data-phase="connecting"] .drive-empty-state');
  await driveLight.waitForSelector('.drive-stage[data-phase="unavailable"] .drive-empty-state[role="alert"]', { timeout: 4000 });
  check('drive light: unavailable state renders alert + retry without mock live', (await driveLight.locator('.drive-stage .drive-empty-state').innerText()).includes('사용할 수 없음') && (await driveLight.locator('.drive-empty-state__action .cw-btn').getAttribute('aria-label')) === '다시 시도' && (await driveLight.locator('.drive-stage[data-phase="live"]').count()) === 0 && (await driveLight.locator('.drive-stage .chud:not([hidden])').count()) === 0);
  await axe(driveLight, 'drive vision unavailable light');
  await driveLightCtx.close();

  // ---------- Drive loading / error / retry ----------
  const driveLoadCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light', locale: 'ko-KR' });
  const driveLoad = await driveLoadCtx.newPage();
  driveLoad.setDefaultTimeout(6000);
  track(driveLoad, errors);
  await driveLoad.addInitScript(() => {
    window.__CW_WEB_MOCK__ = { driveDelayMs: 450, visionDelayMs: 10 };
  });
  await driveLoad.goto(`${BASE}#/drive`, { waitUntil: 'domcontentloaded' });
  await driveLoad.waitForSelector('.drive-state__panel[role="status"]');
  check('drive loading: status panel announces loading before workspace ready', (await driveLoad.locator('.drive-state__panel').innerText()).includes('주행 데이터를 불러오는 중') && (await driveLoad.locator('.drive-dock').count()) === 0);
  await driveLoad.waitForSelector('.drive-workspace[data-status="ready"] .drive-dock');
  check('drive loading: delayed snapshot resolves into stage with 4-button dock', (await driveLoad.locator('.drive-stage').count()) === 1 && (await driveLoad.locator('.drive-dock .cw-btn').count()) === 4 && (await driveLoad.locator('.drive-empty-state--stage').count()) === 1);
  await driveLoadCtx.close();

  const driveFailCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light', locale: 'ko-KR' });
  const driveFail = await driveFailCtx.newPage();
  driveFail.setDefaultTimeout(6000);
  track(driveFail, errors);
  await driveFail.addInitScript(() => {
    window.__CW_WEB_MOCK__ = { failDrive: true, driveDelayMs: 8, visionDelayMs: 140 };
  });
  await driveFail.goto(`${BASE}#/drive`, { waitUntil: 'networkidle' });
  await driveFail.waitForSelector('.drive-state__panel[role="alert"]');
  check('drive error: failed snapshot shows alert panel with retry action', (await driveFail.locator('.drive-state__panel').innerText()).includes('주행 데이터를 불러오지 못했습니다') && (await driveFail.getByRole('button', { name: '다시 시도', exact: true }).count()) === 1 && (await driveFail.locator('.drive-dock').count()) === 0);
  await axe(driveFail, 'drive error state');
  await driveFail.evaluate(() => {
    window.__CW_WEB_MOCK__.failDrive = false;
  });
  await driveFail.getByRole('button', { name: '다시 시도', exact: true }).click();
  await driveFail.waitForSelector('.drive-workspace[data-status="ready"] .drive-dock');
  check('drive error: retry recovers into stage with 4-button dock', (await driveFail.locator('.drive-state').count()) === 0 && (await driveFail.locator('.drive-stage').count()) === 1 && (await driveFail.locator('.drive-dock .cw-btn').count()) === 4);
  await driveFail.locator('.drive-empty-state__action .cw-btn').click();
  await driveFail.waitForSelector('.drive-stage[data-phase="unavailable"] .drive-empty-state[role="alert"]', { timeout: 4000 });
  check('drive vision unavailable: status alert offers retry and hint without entering live', (await driveFail.locator('.drive-stage .drive-empty-state').innerText()).includes('사용할 수 없음') && (await driveFail.locator('.drive-stage .drive-empty-state').innerText()).includes('다시 시도') && (await driveFail.locator('.drive-empty-state__action .cw-btn').getAttribute('aria-label')) === '다시 시도' && (await driveFail.locator('.drive-stage[data-phase="live"]').count()) === 0);
  await axe(driveFail, 'drive vision unavailable');
  await driveFail.locator('.drive-empty-state__action .cw-btn').click();
  await driveFail.waitForSelector('.drive-stage[data-phase="connecting"] .drive-empty-state');
  await driveFail.waitForSelector('.drive-stage[data-phase="unavailable"] .drive-empty-state[role="alert"]', { timeout: 4000 });
  check('drive vision unavailable: retry re-attempts and ends unavailable without fake HUD', (await driveFail.locator('.drive-stage').getAttribute('data-phase')) === 'unavailable' && (await driveFail.locator('.drive-stage .chud:not([hidden])').count()) === 0 && (await driveFail.locator('.drive-stage .drive-hud__alert').count()) === 0 && (await driveFail.locator('.drive-stage__pill').count()) === 0);
  await driveFailCtx.close();

  // ---------- Replay error / retry ----------
  const replayFailCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light', locale: 'ko-KR' });
  const replayFail = await replayFailCtx.newPage();
  replayFail.setDefaultTimeout(6000);
  track(replayFail, errors);
  await replayFail.addInitScript(() => {
    window.__CW_WEB_MOCK__ = { failReplay: true, replayDelayMs: 8 };
  });
  await replayFail.goto(`${BASE}#/logs/replay/seg-1`, { waitUntil: 'networkidle' });
  await replayFail.waitForSelector('.replay-state__panel[role="alert"]');
  check('replay error: failed load shows error panel with retry and back actions', (await replayFail.locator('.replay-state__panel').innerText()).includes('리플레이를 불러오지 못했습니다') && (await replayFail.getByRole('button', { name: '다시 시도', exact: true }).count()) === 1 && (await replayFail.getByRole('button', { name: '로그로', exact: true }).count()) === 1);
  await axe(replayFail, 'replay error state');
  await replayFail.evaluate(() => {
    window.__CW_WEB_MOCK__.failReplay = false;
  });
  await replayFail.getByRole('button', { name: '다시 시도', exact: true }).click();
  await replayFail.waitForSelector('.replay-workspace');
  check('replay error: retry recovers into replay workspace', (await replayFail.locator('.replay-state').count()) === 0 && (await replayFail.locator('.replay-chip').innerText()).includes('구간 1 / 12'));
  await replayFailCtx.close();

  // ---------- Logs loading / error / retry / recording failure ----------
  const logsLoadCtx = await browser.newContext({ viewport: { width: 1024, height: 800 }, colorScheme: 'light', locale: 'ko-KR' });
  const logsLoad = await logsLoadCtx.newPage();
  logsLoad.setDefaultTimeout(6000);
  track(logsLoad, errors);
  await logsLoad.addInitScript(() => {
    window.__CW_WEB_MOCK__ = { logsDelayMs: 600, recordingDelayMs: 8 };
  });
  await logsLoad.goto(`${BASE}#/logs`, { waitUntil: 'domcontentloaded' });
  await logsLoad.waitForSelector('.page-loading [role="status"]');
  check('logs loading: header tabs, status and skeleton rows appear before records resolve with one log menu trigger',
    (await logsLoad.locator('.page-loading [role="status"]').innerText()).includes('기록을 불러오는 중') &&
      (await logsLoad.locator('.logs-skeleton .logs-preview-wrap.cw-skeleton').count()) > 0 &&
      (await logsLoad.locator('article.logs-card').count()) === 0 &&
      (await logsLoad.locator('.logs-tabbar .logs-tabs .cw-segmented__item').allInnerTexts()).join('/') === '대시캠/녹화' &&
      (await logsLoad.locator('.logs-tools .cw-action-menu__trigger').count()) === 1 &&
      (await logsLoad.locator('.logs-record-toggle').count()) === 0);
  await logsLoad.waitForSelector('article.logs-card');
  check('logs loading: delayed snapshot resolves into the default dashcam route cards', (await logsLoad.locator('.logs-card--dashcam').count()) === 6 && (await logsLoad.locator('.logs-tabs .cw-segmented__item[aria-pressed="true"]').innerText()) === '대시캠');
  await logsLoadCtx.close();

  const logsFailCtx = await browser.newContext({ viewport: { width: 1024, height: 800 }, colorScheme: 'light', locale: 'ko-KR' });
  const logsFail = await logsFailCtx.newPage();
  logsFail.setDefaultTimeout(6000);
  track(logsFail, errors);
  await logsFail.addInitScript(() => {
    window.__CW_WEB_MOCK__ = { failLogs: true, logsDelayMs: 8 };
  });
  await logsFail.goto(`${BASE}#/logs`, { waitUntil: 'networkidle' });
  await logsFail.waitForSelector('.logs-state[role="alert"]');
  check('logs error: failed snapshot shows alert heading, hint and retry action', (await logsFail.locator('.logs-state').innerText()).includes('기록을 불러오지 못했습니다') && (await logsFail.locator('.logs-state').innerText()).includes('연결 상태를 확인한 뒤 다시 시도하세요.') && (await logsFail.getByRole('button', { name: '다시 시도', exact: true }).count()) === 1 && (await logsFail.locator('.logs-skeleton').count()) === 0);
  await axe(logsFail, 'logs error state');
  await logsFail.evaluate(() => { window.__CW_WEB_MOCK__.failLogs = false; });
  await logsFail.getByRole('button', { name: '다시 시도', exact: true }).click();
  await logsFail.waitForSelector('.logs-card');
  check('logs error: retry recovers into the 2-card dashcam list with both tabs and no recording control or top menu',
    (await logsFail.locator('.logs-state').count()) === 0 &&
      (await logsFail.locator('.logs-card--dashcam').count()) === 6 &&
      (await logsFail.locator('.logs-tabs .cw-segmented__item').allInnerTexts()).join('/') === '대시캠/녹화' &&
      (await logsFail.locator('.logs-tools .cw-action-menu__trigger').count()) === 1 &&
      (await logsFail.locator('.logs-record-toggle').count()) === 0);
  await logsFailCtx.close();

  // ---------- System loading / error / retry ----------
  const systemLoadCtx = await browser.newContext({ viewport: { width: 1024, height: 800 }, colorScheme: 'light', locale: 'ko-KR' });
  const systemLoad = await systemLoadCtx.newPage();
  systemLoad.setDefaultTimeout(6000);
  track(systemLoad, errors);
  await systemLoad.addInitScript(() => {
    window.__CW_WEB_MOCK__ = { systemDelayMs: 600 };
  });
  await systemLoad.goto(`${BASE}#/system`, { waitUntil: 'domcontentloaded' });
  await systemLoad.waitForSelector('.page-loading [role="status"]');
  check('system loading: skeleton mirrors all three groups before tasks resolve', (await systemLoad.locator('.page-loading [role="status"]').innerText()).includes('시스템 작업을 불러오는 중') && (await systemLoad.locator('.system-grid .system-card').count()) === 3 && (await systemLoad.locator('.system-skeleton__row').count()) === 8 && (await systemLoad.locator('.system-row').count()) === 0);
  await systemLoad.waitForSelector('.system-row');
  check('system loading: delayed snapshot resolves into the task list', (await systemLoad.locator('a.system-row').count()) === 7 && (await systemLoad.locator('button.system-row').count()) === 1);
  await systemLoadCtx.close();

  const systemFailCtx = await browser.newContext({ viewport: { width: 1024, height: 800 }, colorScheme: 'light', locale: 'ko-KR' });
  const systemFail = await systemFailCtx.newPage();
  systemFail.setDefaultTimeout(6000);
  track(systemFail, errors);
  await systemFail.addInitScript(() => {
    window.__CW_WEB_MOCK__ = { failSystem: true, systemDelayMs: 8 };
  });
  await systemFail.goto(`${BASE}#/system`, { waitUntil: 'networkidle' });
  await systemFail.waitForSelector('.system-state[role="alert"]');
  check('system error: failed catalog shows alert heading, hint and retry action', (await systemFail.locator('.system-state').innerText()).includes('시스템 작업을 불러오지 못했습니다') && (await systemFail.locator('.system-state').innerText()).includes('연결 상태를 확인한 뒤 다시 시도하세요.') && (await systemFail.getByRole('button', { name: '다시 시도', exact: true }).count()) === 1 && (await systemFail.locator('.system-skeleton').count()) === 0);
  await axe(systemFail, 'system error state');
  await systemFail.evaluate(() => { window.__CW_WEB_MOCK__.failSystem = false; });
  await systemFail.getByRole('button', { name: '다시 시도', exact: true }).click();
  await systemFail.waitForSelector('.system-row');
  check('system error: retry recovers into the task list', (await systemFail.locator('.system-state').count()) === 0 && (await systemFail.locator('a.system-row').count()) === 7 && (await systemFail.locator('button.system-row').count()) === 1);
  await systemFailCtx.close();

  // ---------- Logs + System mobile 390 dark ----------
  const lsMobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', locale: 'ko-KR' });
  const lsMobile = await lsMobileCtx.newPage();
  lsMobile.setDefaultTimeout(6000);
  track(lsMobile, errors);
  await lsMobile.addInitScript(() => {
    window.__CW_WEB_MOCK__ = { logsDelayMs: 8, systemDelayMs: 8, recordingDelayMs: 8 };
  });
  await lsMobile.goto(`${BASE}#/logs`, { waitUntil: 'networkidle' });
  await lsMobile.waitForSelector('.logs-card');
  await lsMobile.waitForTimeout(140);
  const logsMobileInfo = await lsMobile.evaluate(() => {
    const heights = (sel) => [...document.querySelectorAll(sel)].map((el) => Math.round(el.getBoundingClientRect().height));
    const rect = (sel) => {
      const box = document.querySelector(sel)?.getBoundingClientRect();
      return box ? { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height), right: Math.round(box.right), bottom: Math.round(box.bottom) } : null;
    };
    const tabs = [...document.querySelectorAll('.logs-tabbar .logs-tabs .cw-segmented__item')];
    const first = document.querySelector('.logs-card--dashcam');
    const title = document.querySelector('.logs-header__title');
    const titleStyle = title ? getComputedStyle(title) : null;
    const previewTrigger = first?.querySelector('.logs-preview__menu .cw-action-menu__trigger');
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      barHeight: Math.round(document.querySelector('.app-topbar').getBoundingClientRect().height),
      bottomnav: getComputedStyle(document.querySelector('.app-bottomnav')).display,
      titleText: title?.textContent?.trim(),
      titleStyle: titleStyle ? `${titleStyle.fontSize}/${titleStyle.fontWeight}/${titleStyle.lineHeight}/${titleStyle.letterSpacing}` : null,
      headerMeta: document.querySelector('.logs-header__meta')?.textContent?.trim(),
      header: rect('.logs-header'),
      headerMenuCount: document.querySelectorAll('.logs-menu-trigger, .logs-header .cw-action-menu__trigger').length,
      headerActionButtons: document.querySelectorAll('.logs-header__actions .cw-btn').length,
      recordingAbsent: !document.querySelector('.logs-record-toggle') && !document.querySelector('.logs-header .cw-switch') && !document.querySelector('.logs-card--dashcam .logs-card__actions'),
      filters: tabs.map((el) => el.textContent?.trim()),
      actions: rect('.logs-header__actions'),
      tabbar: rect('.logs-tabbar'),
      tabs: rect('.logs-tabs'),
      card: rect('.logs-card--dashcam'),
      preview: rect('.logs-card--dashcam .logs-preview'),
      previewTrigger: rect('.logs-card--dashcam .logs-preview__menu .cw-action-menu__trigger'),
      previewTriggerLabel: previewTrigger?.getAttribute('aria-label'),
      previewTriggerHaspopup: previewTrigger?.getAttribute('aria-haspopup'),
      previewTriggerNestedInLink: Boolean(previewTrigger?.closest('a')),
      firstExpanded: first?.getAttribute('data-expanded'),
      toggle: rect('.logs-card--dashcam .logs-card__toggle'),
      toggleAria: first?.querySelector('.logs-card__toggle')?.getAttribute('aria-expanded'),
      toggleLabel: first?.querySelector('.logs-card__toggle')?.getAttribute('aria-label'),
      infoActions: first?.querySelectorAll('.logs-card__info .logs-card__actions .cw-btn').length ?? 0,
      segmentInlineActions: first?.querySelectorAll('.logs-segment-tile__actions').length ?? 0,
      sectionTitle: Boolean(first?.querySelector('.logs-section-title')),
      selectionBar: Boolean(first?.querySelector('.logs-card__selection')?.getClientRects().length),
      checkboxes: first?.querySelectorAll('.logs-segment-tile .cw-checkbox').length ?? 0,
      selectingAttr: first?.hasAttribute('data-selecting') ?? false,
      bodyDisplay: first?.querySelector('.logs-card__body') ? getComputedStyle(first.querySelector('.logs-card__body')).display : null,
      card2: (() => { const box = document.querySelectorAll('.logs-card--dashcam')[1]?.getBoundingClientRect(); return box ? { y: Math.round(box.y), h: Math.round(box.height), bottom: Math.round(box.bottom) } : null; })(),
      bottomNavTop: Math.round(document.querySelector('.app-bottomnav').getBoundingClientRect().top),
      filterHeights: heights('.logs-tabbar .logs-tabs .cw-segmented__item'),
      tabWidths: tabs.map((el) => Math.round(el.getBoundingClientRect().width)),
      segmentCount: first?.querySelectorAll('.logs-segment-tile').length ?? 0,
      summaryBlocks: document.querySelectorAll('.logs-summary, .logs-summary-details').length,
      cardOverflow: first ? first.scrollWidth - first.clientWidth : -1,
    };
  });
  const lm = logsMobileInfo;
  check(
    'logs mobile 390: header shows log actions and dashcam/recording tabs, preview overflow action, no recording control and collapsed two-card overview fits above the bottom nav',
    lm.overflowX <= 1 &&
      lm.barHeight <= 72 &&
      lm.bottomnav === 'grid' &&
      lm.titleText === '로그' &&
      lm.titleStyle === '24px/600/31.2px/-0.48px' &&
      lm.headerMeta === '12개 기록' &&
      lm.headerMenuCount === 1 &&
      lm.headerActionButtons === 0 &&
      lm.recordingAbsent &&
      lm.header.h >= 44 &&
      lm.header.h <= 48 &&
      lm.filters.join('/') === '대시캠/녹화' &&
      lm.actions &&
      lm.tabbar &&
      lm.tabs &&
      lm.actions.right === lm.header.right &&
      lm.tabbar.right === lm.actions.right &&
      lm.tabs.right === lm.tabbar.right &&
      lm.tabs.x === lm.tabbar.x &&
      lm.card &&
      lm.preview &&
      lm.card2 &&
      lm.tabs.x >= lm.header.x &&
      (lm.tabs.x + lm.tabs.right) / 2 > lm.header.x + lm.header.w / 2 &&
      lm.tabs.y >= lm.header.y &&
      lm.tabs.bottom <= lm.header.bottom &&
      lm.tabs.h === 46 &&
      lm.card.y >= lm.header.bottom + 8 &&
      lm.card.w === lm.header.w &&
      lm.preview.w === lm.card.w - 2 &&
      lm.tabWidths.length === 2 &&
      lm.tabWidths[0] === lm.tabWidths[1] &&
      lm.filterHeights.every((h) => h >= 44) &&
      lm.previewTrigger &&
      lm.previewTrigger.w === 44 &&
      lm.previewTrigger.h === 44 &&
      lm.previewTriggerLabel === '더보기' &&
      lm.previewTriggerHaspopup === 'menu' &&
      !lm.previewTriggerNestedInLink &&
      lm.previewTrigger.right <= lm.preview.right &&
      lm.previewTrigger.x >= lm.preview.x + 100 &&
      lm.previewTrigger.y >= lm.preview.y &&
      lm.firstExpanded === 'false' &&
      lm.toggle &&
      lm.toggle.w >= 44 &&
      lm.toggle.h === 44 &&
      lm.toggleAria === 'false' &&
      lm.toggleLabel === '구간 펼치기' &&
      lm.infoActions === 0 &&
      lm.segmentInlineActions === 0 &&
      !lm.sectionTitle &&
      !lm.selectionBar &&
      !lm.selectingAttr &&
      lm.checkboxes === firstTripTimes.length &&
      lm.bodyDisplay === 'none' &&
      lm.card.h <= 300 &&
      lm.card2.y > lm.card.y &&
      lm.card2.bottom <= lm.bottomNavTop + 1 &&
      lm.segmentCount === firstTripTimes.length &&
      lm.summaryBlocks === 0 &&
      lm.cardOverflow <= 1,
    JSON.stringify(lm),
  );
  await shot(lsMobile, 'logs-390-dark');
  await axe(lsMobile, 'logs mobile dark');

  const mobileFirstCard = lsMobile.locator('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"]');
  const mobilePreviewTrigger = mobileFirstCard.locator('.logs-preview__menu .cw-action-menu__trigger');
  await mobilePreviewTrigger.click();
  const mobilePreviewMenu = await readActionMenu(lsMobile, '.logs-preview__menu');
  check(
    'logs mobile 390: collapsed route preview opens the 3-item overflow menu without selection entry, 44px items inside the viewport',
    mobilePreviewMenu.role === 'menu' &&
      mobilePreviewMenu.label === '작업 메뉴' &&
      mobilePreviewMenu.items.map((i) => i.text).join('/') === '주행 요약/전송/다운로드' &&
      mobilePreviewMenu.items.every((i) => i.height >= 44) &&
      mobilePreviewMenu.separators === 1 &&
      mobilePreviewMenu.rect &&
      mobilePreviewMenu.rect.left >= 0 &&
      mobilePreviewMenu.rect.right <= 390 &&
      mobilePreviewMenu.rect.top >= 0 &&
      mobilePreviewMenu.rect.bottom <= 844 &&
      mobilePreviewMenu.overflowX <= 1 &&
      mobilePreviewMenu.activeRole === 'menuitem' &&
      mobilePreviewMenu.activeText === '주행 요약',
    JSON.stringify(mobilePreviewMenu),
  );
  await shot(lsMobile, 'logs-preview-menu-390-dark');
  await axe(lsMobile, 'logs preview menu mobile dark');
  await closeActionMenu(lsMobile);
  check('logs mobile 390: preview menu Escape restores focus to the preview trigger', await mobilePreviewTrigger.evaluate((el) => document.activeElement === el));

  await mobileFirstCard.locator('.logs-card__toggle').click();
  await lsMobile.waitForFunction(() => document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"]')?.getAttribute('data-expanded') === 'true');
  await mobileFirstCard.locator('.logs-card__body').evaluate((el) =>
    Promise.allSettled(el.getAnimations().map((animation) => animation.finished)));
  const logsMobileExpanded = await lsMobile.evaluate(() => {
    const first = document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"]');
    const rows = [...first.querySelectorAll('.logs-segment-tile')].map((row) => {
      const main = row.querySelector('.logs-segment-tile__main');
      const menu = row.querySelector('.logs-segment-tile__menu .cw-action-menu__trigger');
      const checkbox = row.querySelector('.cw-checkbox');
      const input = row.querySelector('.cw-checkbox__input');
      const cbBox = checkbox?.getBoundingClientRect();
      const thumbBox = row.querySelector('.logs-segment-tile__thumb')?.getBoundingClientRect();
      const mainBox = main?.getBoundingClientRect();
      return {
        folder: row.getAttribute('data-segment'),
        title: row.querySelector('.logs-segment-tile__title')?.textContent?.trim(),
        meta: row.querySelector('.logs-segment-tile__meta')?.textContent?.trim(),
        mainTag: main?.tagName,
        mainHeight: Math.round(mainBox?.height ?? 0),
        menuLabel: menu?.getAttribute('aria-label'),
        menuWidth: Math.round(menu?.getBoundingClientRect().width ?? 0),
        menuHeight: Math.round(menu?.getBoundingClientRect().height ?? 0),
        checkbox: cbBox ? { x: Math.round(cbBox.x), w: Math.round(cbBox.width), h: Math.round(cbBox.height) } : null,
        checkboxLabel: input?.getAttribute('aria-label'),
        checkboxBeforeMain: Boolean(cbBox && mainBox && thumbBox && cbBox.right <= mainBox.left && cbBox.left < thumbBox.left),
        overflow: row.scrollWidth - row.clientWidth,
      };
    });
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      toggleAria: first.querySelector('.logs-card__toggle')?.getAttribute('aria-expanded'),
      toggleLabel: first.querySelector('.logs-card__toggle')?.getAttribute('aria-label'),
      bodyDisplay: getComputedStyle(first.querySelector('.logs-card__body')).display,
      selectionBar: Boolean(first.querySelector('.logs-card__selection')?.getClientRects().length),
      checkboxes: first.querySelectorAll('.logs-segment-tile .cw-checkbox').length,
      rowMenus: first.querySelectorAll('.logs-segment-tile__menu').length,
      rowCount: rows.length,
      rows,
      cardHeight: Math.round(first.getBoundingClientRect().height),
      cardOverflow: first.scrollWidth - first.clientWidth,
      badges: first.querySelectorAll('.cw-badge').length,
    };
  });
  check(
    'logs mobile 390: expanding shows 60s segment rows with a 44px left checkbox, 44px play button and 44px row menu, with a persistent toolbar',
    logsMobileExpanded.overflowX <= 1 &&
      logsMobileExpanded.toggleAria === 'true' &&
      logsMobileExpanded.toggleLabel === '구간 접기' &&
      logsMobileExpanded.bodyDisplay === 'grid' &&
      logsMobileExpanded.selectionBar &&
      logsMobileExpanded.checkboxes === firstTripTimes.length &&
      logsMobileExpanded.rowMenus === firstTripTimes.length &&
      logsMobileExpanded.rowCount === firstTripTimes.length &&
      logsMobileExpanded.rows.every((row, index) => {
        const times = firstTripTimes;
        return (
          row.folder === `0000000d--c4ed939d0d--${index}` &&
          row.meta === `구간 ${index + 1} · 1:00` &&
          row.title === times[index] &&
          row.mainTag === 'BUTTON' &&
          row.mainHeight >= 44 &&
          row.menuWidth === 44 &&
          row.menuHeight === 44 &&
          row.menuLabel === `구간 ${times[index]} 작업 메뉴` &&
          row.checkbox &&
          row.checkbox.w === 44 &&
          row.checkbox.h === 44 &&
          row.checkboxBeforeMain &&
          row.checkboxLabel === `구간 ${times[index]} 선택` &&
          row.overflow <= 1
        );
      }) &&
      logsMobileExpanded.cardHeight >= 350 &&
      logsMobileExpanded.cardOverflow <= 1 &&
      logsMobileExpanded.badges === 0,
    JSON.stringify(logsMobileExpanded),
  );
  await shot(lsMobile, 'logs-expanded-390-dark');
  await axe(lsMobile, 'logs expanded mobile dark');

  const mobileTiles = mobileFirstCard.locator('.logs-segment-tile');
  await mobileTiles.nth(0).locator('.cw-checkbox').click();
  await mobileTiles.nth(1).locator('.cw-checkbox').click();
  await lsMobile.waitForFunction(() => document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-selection__count')?.textContent?.trim() === '2개 선택');
  await lsMobile.waitForTimeout(160);
  const logsMobileSelection = await lsMobile.evaluate(() => {
    const first = document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"]');
    const rect = (el) => { const b = el?.getBoundingClientRect(); return b ? { w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right) } : null; };
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      checkboxRects: [...first.querySelectorAll('.logs-segment-tile .cw-checkbox')].map(rect),
      bar: rect(first.querySelector('.logs-card__selection')),
      buttons: [...first.querySelectorAll('.logs-card__selection .cw-btn')].map((b) => ({ text: b.getAttribute('aria-label'), h: Math.round(b.getBoundingClientRect().height), w: Math.round(b.getBoundingClientRect().width), right: Math.round(b.getBoundingClientRect().right), disabled: b.disabled })),
      count: first.querySelector('.logs-selection__count')?.textContent?.trim(),
      checked: [...first.querySelectorAll('.logs-segment-tile .cw-checkbox__input')].map((input) => input.checked),
      selectedRows: first.querySelectorAll('.logs-segment-tile[data-selected="true"]').length,
      rowMenus: first.querySelectorAll('.logs-segment-tile__menu').length,
      rowMainButtons: first.querySelectorAll('button.logs-segment-tile__main').length,
      selectedAttr: first.hasAttribute('data-selecting'),
      cardRight: Math.round(first.getBoundingClientRect().right),
    };
  });
  check(
    'logs mobile 390 selection: left checkboxes activate the persistent 44px selection actions while row play buttons and row menus remain',
    logsMobileSelection.overflowX <= 1 &&
      logsMobileSelection.checkboxRects.length === firstTripTimes.length &&
      logsMobileSelection.checkboxRects.every((c) => c.w >= 44 && c.h >= 44) &&
      logsMobileSelection.buttons.length === 3 &&
      logsMobileSelection.buttons.every((b) => b.h >= 44 && b.right <= logsMobileSelection.cardRight && b.w >= 44 && b.w <= logsMobileSelection.bar.w) &&
      logsMobileSelection.buttons.map((b) => b.text).join('/') === '선택 전송/선택 다운로드/선택 해제' &&
      logsMobileSelection.buttons.every((b) => !b.disabled) &&
      logsMobileSelection.count === '2개 선택' &&
      logsMobileSelection.checked.every((value, index) => value === (index < 2)) &&
      logsMobileSelection.selectedRows === 2 &&
      logsMobileSelection.rowMenus === firstTripTimes.length &&
      logsMobileSelection.rowMainButtons === firstTripTimes.length &&
      !logsMobileSelection.selectedAttr,
    JSON.stringify(logsMobileSelection),
  );
  await shot(lsMobile, 'logs-selection-390-dark');
  await axe(lsMobile, 'logs selection mobile dark');

  await mobileFirstCard.locator('.logs-card__selection').getByRole('button', { name: '선택 전송' }).click();
  await lsMobile.waitForSelector('dialog[open].log-send');
  await lsMobile.waitForTimeout(240);
  const sendMobileInfo = await lsMobile.evaluate(() => {
    const dialog = document.querySelector('dialog[open]');
    const rect = dialog.getBoundingClientRect();
    return {
      left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, w: window.innerWidth, h: window.innerHeight,
      scrollW: dialog.scrollWidth, clientW: dialog.clientWidth,
      summary: dialog.querySelector('.log-send__summary')?.textContent?.trim(),
      radioHeights: [...dialog.querySelectorAll('.cw-radio')].map((el) => Math.round(el.getBoundingClientRect().height)),
      server: dialog.querySelector('.log-send__server bdi')?.textContent,
      hasScope: Boolean(dialog.querySelector('.log-send__scope input:checked')),
      footerHeights: [...dialog.querySelectorAll('.cw-dialog__foot .cw-btn')].map((el) => Math.round(el.getBoundingClientRect().height)),
    };
  });
  check('logs mobile 390: selected-send dialog fits viewport for 2 selected segments with 44px radio, scope and footer targets', sendMobileInfo.left >= 0 && sendMobileInfo.right <= sendMobileInfo.w && sendMobileInfo.top >= 0 && sendMobileInfo.bottom <= sendMobileInfo.h && sendMobileInfo.scrollW <= sendMobileInfo.clientW + 1 && sendMobileInfo.summary === '2개 구간 · 파일 4개' && sendMobileInfo.radioHeights.every((h) => h >= 44) && sendMobileInfo.radioHeights.length === 2 && sendMobileInfo.server === uploadServer && sendMobileInfo.hasScope && sendMobileInfo.footerHeights.every((h) => h >= 44), JSON.stringify(sendMobileInfo));
  await axe(lsMobile, 'logs send dialog mobile dark');
  await shot(lsMobile, 'logs-send-390-dark');
  await lsMobile.keyboard.press('Escape');
  await waitDialogClosed(lsMobile);
  await lsMobile.waitForTimeout(100);
  check('logs mobile 390: closing the send dialog keeps the two selected checkboxes active until the user cancels', (await lsMobile.locator('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-selection__count').innerText()) === '2개 선택');
  await mobileFirstCard.locator('.logs-card__selection').getByRole('button', { name: '선택 해제' }).click();
  await lsMobile.waitForFunction(() => !!document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-card__selection .logs-selection__send:disabled'));
  await lsMobile.waitForTimeout(140);
  const logsMobileCancel = await lsMobile.evaluate(() => {
    const first = document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"]');
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      bar: Boolean(first.querySelector('.logs-card__selection')),
      checkboxes: first.querySelectorAll('.logs-segment-tile .cw-checkbox').length,
      rowMenus: first.querySelectorAll('.logs-segment-tile__menu').length,
      rowMainButtons: first.querySelectorAll('button.logs-segment-tile__main').length,
      selectedRows: first.querySelectorAll('.logs-segment-tile[data-selected="true"]').length,
      checked: [...first.querySelectorAll('.logs-segment-tile .cw-checkbox__input')].map((input) => input.checked),
      focusedCheckbox: document.activeElement?.classList.contains('cw-checkbox__input') ?? false,
    };
  });
  check('logs mobile 390: Cancel clears checked rows and resets the toolbar, keeps left checkboxes/row controls and focuses the first checkbox', logsMobileCancel.overflowX <= 1 && logsMobileCancel.bar && logsMobileCancel.checkboxes === firstTripTimes.length && logsMobileCancel.rowMenus === firstTripTimes.length && logsMobileCancel.rowMainButtons === firstTripTimes.length && logsMobileCancel.selectedRows === 0 && logsMobileCancel.checked.every((checked) => !checked) && logsMobileCancel.focusedCheckbox, JSON.stringify(logsMobileCancel));
  await mobileFirstCard.locator('.logs-card__toggle').click();
  await lsMobile.waitForFunction(() => document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"]')?.getAttribute('data-expanded') === 'false');
  await mobileFirstCard.locator('.logs-card__body').waitFor({ state: 'hidden' });
  const logsMobileCollapsed = await lsMobile.evaluate(() => {
    const first = document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"]');
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      cardHeight: Math.round(first.getBoundingClientRect().height),
      bodyDisplay: getComputedStyle(first.querySelector('.logs-card__body')).display,
      selectionBar: Boolean(first.querySelector('.logs-card__selection')?.getClientRects().length),
      checkboxes: first.querySelectorAll('.logs-segment-tile .cw-checkbox').length,
      previewTrigger: (() => { const b = first.querySelector('.logs-preview__menu .cw-action-menu__trigger')?.getBoundingClientRect(); return b ? { w: Math.round(b.width), h: Math.round(b.height) } : null; })(),
      toggleAria: first.querySelector('.logs-card__toggle')?.getAttribute('aria-expanded'),
      toggleLabel: first.querySelector('.logs-card__toggle')?.getAttribute('aria-label'),
    };
  });
  check('logs mobile 390: collapsing hides the segment body again while keeping the 44px preview overflow trigger and 44px expand toggle', logsMobileCollapsed.overflowX <= 1 && logsMobileCollapsed.cardHeight <= 300 && logsMobileCollapsed.bodyDisplay === 'none' && !logsMobileCollapsed.selectionBar && logsMobileCollapsed.checkboxes === firstTripTimes.length && logsMobileCollapsed.previewTrigger?.w === 44 && logsMobileCollapsed.previewTrigger?.h === 44 && logsMobileCollapsed.toggleAria === 'false' && logsMobileCollapsed.toggleLabel === '구간 펼치기', JSON.stringify(logsMobileCollapsed));

  await lsMobile.goto(`${BASE}#/system`, { waitUntil: 'networkidle' });
  await lsMobile.waitForSelector('.system-row');
  await lsMobile.waitForTimeout(120);
  const systemMobileInfo = await lsMobile.evaluate(() => ({
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    rows: document.querySelectorAll('.system-row').length,
    cards: document.querySelectorAll('.system-card').length,
    statusCells: document.querySelectorAll('.system-status-cell').length,
    statusHeight: document.querySelector('.system-status-bar').getBoundingClientRect().height,
    links: document.querySelectorAll('a.system-row').length,
    minRowHeight: Math.min(...[...document.querySelectorAll('.system-row')].map((el) => Math.round(el.getBoundingClientRect().height))),
    barHeight: Math.round(document.querySelector('.app-topbar').getBoundingClientRect().height),
  }));
  check('system mobile 390: vehicle, seven task links and status strip in three groups stay within viewport with 44px+ row targets', systemMobileInfo.overflowX <= 1 && systemMobileInfo.rows === 8 && systemMobileInfo.links === 7 && systemMobileInfo.cards === 3 && systemMobileInfo.statusCells === 3 && systemMobileInfo.statusHeight >= 44 && systemMobileInfo.minRowHeight >= 44 && systemMobileInfo.barHeight <= 72, JSON.stringify(systemMobileInfo));
  await shot(lsMobile, 'system-390-dark');
  await axe(lsMobile, 'system mobile dark');
  await lsMobile.goto(`${BASE}#/system/danger`, { waitUntil: 'networkidle' });
  await lsMobile.waitForSelector('.system-row--action');
  await lsMobile.waitForTimeout(120);
  const dangerMobileInfo = await lsMobile.evaluate(() => ({
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    rows: document.querySelectorAll('.system-row--action').length,
    buttons: [...document.querySelectorAll('.system-row--action .cw-btn')].map((el) => Math.round(el.getBoundingClientRect().height)),
  }));
  check('system danger mobile 390: eight rows and action buttons fit without overflow', dangerMobileInfo.overflowX <= 1 && dangerMobileInfo.rows === 8 && dangerMobileInfo.buttons.length === 8 && dangerMobileInfo.buttons.every((h) => h >= 44), JSON.stringify(dangerMobileInfo));
  await shot(lsMobile, 'system-danger-390-dark');
  await axe(lsMobile, 'system danger mobile dark');
  await lsMobile.goto(`${BASE}#/terminal`, { waitUntil: 'networkidle' });
  await lsMobile.waitForSelector('.system-terminal');
  await lsMobile.waitForTimeout(120);
  const terminalMobileInfo = await lsMobile.evaluate(() => ({
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    label: document.querySelector('.system-terminal')?.getAttribute('aria-label'),
    actions: [...document.querySelectorAll('.system-terminal__bar button')].map((el) => Math.round(el.getBoundingClientRect().height)),
    keys: [...document.querySelectorAll('.system-terminal__key')].map((el) => ({ w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) })),
    reconnect: Math.round(document.querySelector('.system-terminal__reconnect:last-child').getBoundingClientRect().height),
    rect: (() => { const r = document.querySelector('.system-terminal-shell').getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right) }; })(),
  }));
  check('system terminal mobile 390: log region, 15 44px keys, reconnect and actions fit the viewport', terminalMobileInfo.overflowX <= 1 && terminalMobileInfo.label === '터미널 세션' && terminalMobileInfo.actions.length === 2 && terminalMobileInfo.actions.every((h) => h >= 44) && terminalMobileInfo.keys.length === 15 && terminalMobileInfo.keys.every((k) => k.w >= 44 && k.h >= 44) && terminalMobileInfo.reconnect >= 44 && terminalMobileInfo.rect.left >= 0 && terminalMobileInfo.rect.right <= 390, JSON.stringify(terminalMobileInfo));
  await shot(lsMobile, 'system-terminal-390-dark');
  await axe(lsMobile, 'system terminal mobile dark');
  await lsMobileCtx.close();

  // ---------- Logs + System 320 light English ----------
  const enCtx = await browser.newContext({ viewport: { width: 320, height: 700 }, colorScheme: 'light', locale: 'en-US' });
  const en = await enCtx.newPage();
  en.setDefaultTimeout(6000);
  track(en, errors);
  await en.addInitScript(() => {
    localStorage.setItem('cw-locale', 'en');
    localStorage.setItem('cw-theme-mode', 'light');
    localStorage.setItem('cw-theme', 'light');
    window.__CW_WEB_MOCK__ = { logsDelayMs: 8, systemDelayMs: 8, recordingDelayMs: 8 };
  });
  await en.goto(`${BASE}#/logs`, { waitUntil: 'networkidle' });
  await en.waitForSelector('.logs-card');
  await en.waitForTimeout(120);
  const enLogs = await en.evaluate(() => {
    const first = document.querySelector('.logs-card--dashcam');
    const toggle = first?.querySelector('.logs-card__toggle');
    const previewTrigger = first?.querySelector('.logs-preview__menu .cw-action-menu__trigger');
    const previewBox = previewTrigger?.getBoundingClientRect();
    return {
      lang: document.documentElement.lang,
      theme: document.documentElement.dataset.theme,
      title: document.title,
      h1: document.querySelector('h1')?.textContent?.trim(),
      headerMeta: document.querySelector('.logs-header__meta')?.textContent?.trim(),
      headerMenuCount: document.querySelectorAll('.logs-menu-trigger, .logs-header .cw-action-menu__trigger').length,
      headerActionButtons: document.querySelectorAll('.logs-header__actions .cw-btn').length,
      recordingAbsent: !document.querySelector('.logs-record-toggle') && !document.querySelector('.logs-header .cw-switch') && !document.querySelector('.logs-card--dashcam .logs-card__actions'),
      filters: [...document.querySelectorAll('.logs-tabbar .logs-tabs .cw-segmented__item')].map((el) => el.textContent?.trim()),
      firstTitle: first?.querySelector('.logs-card__title')?.textContent?.trim(),
      firstMeta: first?.querySelector('.logs-card__meta')?.textContent?.trim(),
      firstExpanded: first?.getAttribute('data-expanded'),
      collapsedCardHeight: Math.round(first?.getBoundingClientRect().height ?? 0),
      toggleLabel: toggle?.getAttribute('aria-label'),
      toggleWidth: Math.round(toggle?.getBoundingClientRect().width ?? 0),
      toggleHeight: Math.round(toggle?.getBoundingClientRect().height ?? 0),
      previewTriggerLabel: previewTrigger?.getAttribute('aria-label'),
      previewTriggerWidth: Math.round(previewBox?.width ?? 0),
      previewTriggerHeight: Math.round(previewBox?.height ?? 0),
      infoActions: first?.querySelectorAll('.logs-card__info .logs-card__actions .cw-btn').length ?? 0,
      sectionTitle: Boolean(first?.querySelector('.logs-section-title')),
      selectionBar: Boolean(first?.querySelector('.logs-card__selection')?.getClientRects().length),
      checkboxes: first?.querySelectorAll('.logs-segment-tile .cw-checkbox').length ?? 0,
      bodyDisplay: first?.querySelector('.logs-card__body') ? getComputedStyle(first.querySelector('.logs-card__body')).display : null,
      summaryBlocks: document.querySelectorAll('.logs-summary, .logs-summary-details').length,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  check(
    'logs 320 English light: localized tabs Dashcam/Recording only, 44px preview overflow trigger, no recording control and collapsed route overview fit without overflow',
    enLogs.lang === 'en' &&
      enLogs.theme === 'light' &&
      enLogs.title === 'Logs · Carrot Web' &&
      enLogs.h1 === 'Logs' &&
      enLogs.headerMeta === '12 records' &&
      enLogs.headerMenuCount === 1 &&
      enLogs.headerActionButtons === 0 &&
      enLogs.recordingAbsent &&
      enLogs.filters.join('/') === 'Dashcam/Recording' &&
      enLogs.firstTitle === 'd--c4ed939d0d' &&
      enLogs.firstMeta.includes('2026.12.19 08:12:04 – 08:24:04') &&
      enLogs.firstMeta.includes('12 segments') &&
      enLogs.firstExpanded === 'false' &&
      enLogs.collapsedCardHeight <= 300 &&
      enLogs.toggleLabel === 'Show segments' &&
      enLogs.toggleWidth >= 44 &&
      enLogs.toggleHeight === 44 &&
      enLogs.previewTriggerLabel === 'More actions' &&
      enLogs.previewTriggerWidth === 44 &&
      enLogs.previewTriggerHeight === 44 &&
      enLogs.infoActions === 0 &&
      !enLogs.sectionTitle &&
      !enLogs.selectionBar &&
      enLogs.checkboxes === firstTripTimes.length &&
      enLogs.bodyDisplay === 'none' &&
      enLogs.summaryBlocks === 0 &&
      enLogs.overflowX <= 1,
    JSON.stringify(enLogs),
  );
  await shot(en, 'logs-320-en-light');
  await axe(en, 'logs 320 English light');

  const enPreviewTrigger = en.locator('.logs-card--dashcam .logs-preview__menu .cw-action-menu__trigger').first();
  await enPreviewTrigger.click();
  const enPreviewMenu = await readActionMenu(en, '.logs-preview__menu');
  check('logs preview menu 320 English: localized Drive summary/Send/Download text items 44px and no selection entry fit viewport', enPreviewMenu.role === 'menu' && enPreviewMenu.label === 'Action menu' && enPreviewMenu.items.map((i) => i.text).join('/') === 'Drive summary/Send/Download' && enPreviewMenu.items.every((i) => i.height >= 44) && enPreviewMenu.separators === 1 && enPreviewMenu.rect && enPreviewMenu.rect.left >= 0 && enPreviewMenu.rect.right <= 320 && enPreviewMenu.rect.top >= 0 && enPreviewMenu.rect.bottom <= 700 && enPreviewMenu.overflowX <= 1 && enPreviewMenu.activeText === 'Drive summary', JSON.stringify(enPreviewMenu));
  await shot(en, 'logs-preview-menu-320-en-light');
  await closeActionMenu(en);
  check('logs preview menu 320 English: Escape restores focus to trigger', await enPreviewTrigger.evaluate((el) => document.activeElement === el));

  const enFirstCard = en.locator('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"]');
  await enFirstCard.locator('.logs-card__toggle').click();
  await en.waitForFunction(() => document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"]')?.getAttribute('data-expanded') === 'true');
  await en.waitForTimeout(140);
  const enExpanded = await en.evaluate(() => {
    const first = document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"]');
    const rows = [...first.querySelectorAll('.logs-segment-tile')].map((row) => {
      const main = row.querySelector('.logs-segment-tile__main');
      const menu = row.querySelector('.logs-segment-tile__menu .cw-action-menu__trigger');
      const checkbox = row.querySelector('.cw-checkbox');
      const input = row.querySelector('.cw-checkbox__input');
      const cbBox = checkbox?.getBoundingClientRect();
      const thumbBox = row.querySelector('.logs-segment-tile__thumb')?.getBoundingClientRect();
      const mainBox = main?.getBoundingClientRect();
      return {
        folder: row.getAttribute('data-segment'),
        title: row.querySelector('.logs-segment-tile__title')?.textContent?.trim(),
        mainTag: main?.tagName,
        mainHeight: Math.round(mainBox?.height ?? 0),
        mainText: main?.innerText.replace(/\s+/g, ' ').trim(),
        menuLabel: menu?.getAttribute('aria-label'),
        menuWidth: Math.round(menu?.getBoundingClientRect().width ?? 0),
        menuHeight: Math.round(menu?.getBoundingClientRect().height ?? 0),
        checkbox: cbBox ? { x: Math.round(cbBox.x), w: Math.round(cbBox.width), h: Math.round(cbBox.height) } : null,
        checkboxLabel: input?.getAttribute('aria-label'),
        checkboxBeforeMain: Boolean(cbBox && mainBox && thumbBox && cbBox.right <= mainBox.left && cbBox.left < thumbBox.left),
        overflow: row.scrollWidth - row.clientWidth,
      };
    });
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      toggleLabel: first.querySelector('.logs-card__toggle')?.getAttribute('aria-label'),
      bodyDisplay: getComputedStyle(first.querySelector('.logs-card__body')).display,
      selectionBar: Boolean(first.querySelector('.logs-card__selection')?.getClientRects().length),
      checkboxes: first.querySelectorAll('.logs-segment-tile .cw-checkbox').length,
      infoActions: first.querySelectorAll('.logs-card__info .logs-card__actions .cw-btn').length,
      rowCount: rows.length,
      rows,
      badges: first.querySelectorAll('.cw-badge').length,
      cardOverflow: first.scrollWidth - first.clientWidth,
    };
  });
  check(
    'logs 320 English: expanding reveals 60s rows with localized 44px left checkboxes, play buttons and row menus without toolbar or inline row actions',
    enExpanded.overflowX <= 1 &&
      enExpanded.toggleLabel === 'Hide segments' &&
      enExpanded.bodyDisplay === 'grid' &&
      enExpanded.selectionBar &&
      enExpanded.checkboxes === firstTripTimes.length &&
      enExpanded.infoActions === 0 &&
      enExpanded.rowCount === firstTripTimes.length &&
      enExpanded.rows.every((row, index) =>
        row.folder === `0000000d--c4ed939d0d--${index}` &&
        row.title === firstTripTimes[index] &&
        row.mainTag === 'BUTTON' &&
        row.mainHeight >= 44 &&
        row.mainText.includes('Play') &&
        row.menuLabel === `Segment ${firstTripTimes[index]} actions` &&
        row.menuWidth === 44 &&
        row.menuHeight === 44 &&
        row.checkbox &&
        row.checkbox.w === 44 &&
        row.checkbox.h === 44 &&
        row.checkboxBeforeMain &&
        row.checkboxLabel === `Select segment ${firstTripTimes[index]}` &&
        row.overflow <= 1,
      ) &&
      enExpanded.badges === 0 &&
      enExpanded.cardOverflow <= 1,
    JSON.stringify(enExpanded),
  );
  await shot(en, 'logs-expanded-320-en-light');
  await axe(en, 'logs expanded 320 English light');

  const enRowTrigger = enFirstCard.locator('.logs-segment-tile__menu .cw-action-menu__trigger').first();
  await enRowTrigger.click();
  const enRowMenu = await readActionMenu(en, '.logs-segment-tile__menu');
  check('logs row menu 320 English: localized Play/Analysis/Send/Download items fit viewport and group file actions', enRowMenu.label === 'Action menu' && enRowMenu.items.map((i) => i.text).join('/') === 'Play/Analysis/Send/Download' && enRowMenu.items.every((i) => i.height >= 44) && enRowMenu.separators === 1 && enRowMenu.rect && enRowMenu.rect.left >= 0 && enRowMenu.rect.right <= 320 && enRowMenu.rect.top >= 0 && enRowMenu.rect.bottom <= 700 && enRowMenu.overflowX <= 1, JSON.stringify(enRowMenu));
  await closeActionMenu(en);
  check('logs row menu 320 English: Escape restores focus to row trigger', await enRowTrigger.evaluate((el) => document.activeElement === el));

  await enFirstCard.locator('.logs-segment-tile .cw-checkbox').first().click();
  await en.waitForFunction(() => document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-selection__count')?.textContent?.trim() === '1 selected');
  await en.waitForTimeout(150);
  const enSelection = await en.evaluate(() => {
    const first = document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"]');
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      bar: Boolean(first.querySelector('.logs-card__selection')),
      checkboxes: [...first.querySelectorAll('.logs-segment-tile .cw-checkbox')].map((el) => ({ w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height), label: el.querySelector('input')?.getAttribute('aria-label') })),
      buttons: [...first.querySelectorAll('.logs-card__selection .cw-btn')].map((el) => ({ text: el.getAttribute('aria-label'), h: Math.round(el.getBoundingClientRect().height), disabled: el.disabled })),
      rowMenus: first.querySelectorAll('.logs-segment-tile__menu').length,
      rowMainButtons: first.querySelectorAll('button.logs-segment-tile__main').length,
    };
  });
  check('logs selection 320 English: checking a left checkbox shows localized Send selected/Download selected/Clear selection 44px buttons with row controls kept', enSelection.overflowX <= 1 && enSelection.bar && enSelection.checkboxes.length === firstTripTimes.length && enSelection.checkboxes.every((c) => c.w >= 44 && c.h >= 44) && enSelection.buttons.map((b) => b.text).join('/') === 'Send selected/Download selected/Clear selection' && enSelection.buttons.every((b) => b.h >= 44 && !b.disabled) && enSelection.rowMenus === firstTripTimes.length && enSelection.rowMainButtons === firstTripTimes.length, JSON.stringify(enSelection));
  await axe(en, 'logs selection 320 English light');
  await enFirstCard.locator('.logs-card__selection').getByRole('button', { name: 'Send selected' }).click();
  await en.waitForSelector('dialog[open].log-send');
  await en.waitForTimeout(220);
  const enSend = await en.evaluate(() => ({
    title: document.querySelector('dialog[open] .cw-dialog__title')?.textContent?.trim(),
    summary: document.querySelector('dialog[open] .log-send__summary')?.textContent?.trim(),
    server: document.querySelector('dialog[open] .log-send__server bdi')?.textContent,
    scopes: [...document.querySelectorAll('dialog[open] .cw-radio__label')].map((el) => el.textContent?.trim()),
    scopeDesc: document.querySelector('dialog[open] .cw-radio__desc')?.textContent?.trim(),
    footer: [...document.querySelectorAll('dialog[open] .cw-dialog__foot .cw-btn')].map((el) => el.textContent?.trim()),
  }));
  check('logs send 320 English: summary, server and scope are localized', enSend.title === 'Send' &&
    enSend.summary === 'Segments: 1 · Files: 2' && enSend.server === uploadServer &&
    enSend.scopes.join('/') === 'Default files/All files' && enSend.scopeDesc === 'qcamera + rlog' &&
    enSend.footer.join('/') === 'Cancel/Send', JSON.stringify(enSend));
  await axe(en, 'logs send dialog 320 English light');
  await en.locator('dialog[open] .cw-dialog__foot .cw-btn--primary').click();
  await waitDialogClosed(en);
  await waitToast(en, 'Simulated upload · 1 → ' + uploadHost);
  await en.waitForFunction(() => !!document.querySelector('.logs-card--dashcam[data-record="0000000d--c4ed939d0d"] .logs-card__selection .logs-selection__send:disabled'));
  await en.waitForTimeout(140);
  check('logs selection 320 English: confirming clears selection, resets the bar and keeps left checkboxes plus row menus with focus restored', await enFirstCard.evaluate((card) => card.querySelector('.logs-card__selection .logs-selection__send:disabled') && card.querySelectorAll('.logs-segment-tile .cw-checkbox').length === 12 && [...card.querySelectorAll('.logs-segment-tile .cw-checkbox__input')].every((input) => !input.checked) && card.querySelectorAll('.logs-segment-tile__menu').length === 12 && document.activeElement?.classList.contains('cw-checkbox__input')) && (await en.locator('.cw-toast').innerText()) === ('Simulated upload · 1 → ' + uploadHost));

  await en.locator('.logs-tabs .cw-segmented__item').nth(1).click();
  await en.waitForFunction(() => location.hash === '#/logs?filter=screen' && document.querySelectorAll('.logs-card--screen').length === 8);
  await en.waitForTimeout(100);
  const enInfoTrigger = await checkRecordings(en, 'Download', 'More actions', 'File info');
  const enInfoDialog = await readFileInfoDialog(en);
  check(
    'logs file info 320 English: File info menu item opens a one-column 8-row metadata dialog that fits 320px with 44px Close action',
    enInfoDialog.title === 'File info' &&
      enInfoDialog.name === '20261219-075500.mp4' &&
      enInfoDialog.rows.length === 8 &&
      enInfoDialog.rows.join('|') === 'Length 0:42|Resolution 1280 × 720|FPS 30|Frames 1260|Size ' + sampleSize + '|Codec H.264|Format MP4|Recorded 2026-12-19 07:55' &&
      enInfoDialog.rowRects[0].x === enInfoDialog.rowRects[1].x &&
      enInfoDialog.rowRects[0].y !== enInfoDialog.rowRects[1].y &&
      enInfoDialog.footer.length === 1 &&
      enInfoDialog.footer[0].text === 'Close' &&
      enInfoDialog.footer[0].h >= 44 &&
      enInfoDialog.rect &&
      enInfoDialog.rect.left >= 0 &&
      enInfoDialog.rect.right <= 320 &&
      enInfoDialog.rect.top >= 0 &&
      enInfoDialog.rect.bottom <= 700 &&
      enInfoDialog.overflowX <= 1 &&
      enInfoDialog.dialogOverflow <= 1 &&
      enInfoDialog.focusedInside &&
      (await enInfoTrigger.getAttribute('aria-expanded')) === 'false',
    JSON.stringify(enInfoDialog),
  );
  await shot(en, 'logs-info-320-en-light');
  await axe(en, 'logs info dialog 320 English light');
  await en.keyboard.press('Escape');
  await waitDialogClosed(en);
  await en.waitForTimeout(140);
  check('logs file info 320 English: Escape closes the dialog and restores focus to the overflow trigger', await enInfoTrigger.evaluate((el) => document.activeElement === el && el.getAttribute('aria-expanded') === 'false'));
  const enScreenMenuTrigger = en.locator('.logs-card--screen .logs-screen-card__menu .cw-action-menu__trigger').first();
  await enScreenMenuTrigger.click();
  const enScreenMenu = await readActionMenu(en, '.logs-screen-card__menu');
  check('logs screen menu 320 English: File info + danger Delete items with separator fit viewport', enScreenMenu.label === 'Action menu' && enScreenMenu.items.map((i) => i.text).join('/') === 'File info/Delete' && enScreenMenu.items[1].tone === 'danger' && enScreenMenu.items.every((i) => i.height >= 44) && enScreenMenu.separators === 1 && enScreenMenu.rect && enScreenMenu.rect.left >= 0 && enScreenMenu.rect.right <= 320 && enScreenMenu.rect.top >= 0 && enScreenMenu.rect.bottom <= 700 && enScreenMenu.overflowX <= 1, JSON.stringify(enScreenMenu));
  await closeActionMenu(en);
  await shot(en, 'logs-screen-320-en-light');
  await axe(en, 'logs screen 320 English light');

  await en.goto(`${BASE}#/system`, { waitUntil: 'networkidle' });
  await en.waitForSelector('.system-row');
  await en.waitForTimeout(120);
  const enSystem = await en.evaluate(() => ({
    title: document.title,
    h1: document.querySelector('h1')?.textContent?.trim(),
    vehicleDesc: document.querySelector('button.system-row .system-row__desc')?.textContent?.trim(),
    rows: [...document.querySelectorAll('.system-row')].map((row) => row.querySelector('.system-row__title')?.textContent?.trim()),
    statuses: [...document.querySelectorAll('.system-row__side')].map((el) => el.textContent?.trim()),
    statusLabels: [...document.querySelectorAll('.system-status-label')].map((el) => el.textContent?.trim()),
    groups: [...document.querySelectorAll('.system-card__title')].map((el) => el.textContent?.trim()),
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
  }));
  check('system 320 English light: localized vehicle, tasks, groups, device labels and danger count', enSystem.title === 'System · Carrot Web' && enSystem.h1 === 'System' && enSystem.vehicleDesc === 'Change active vehicle fingerprint' && enSystem.rows.join('/') === 'Update/Models · eGPU/Backup & restore/Diagnostics & connections/Power & reset/Choose vehicle/Device settings/Navigation display' && enSystem.statuses.join('/') === 'v0.9.2/eGPU connected/Healthy/8 items/Hyundai Sonata 2020–23' && enSystem.statusLabels.join('/') === 'Software/Driving model/Uptime' && enSystem.groups.join('/') === 'Maintenance/Diagnostics & support/Preferences' && enSystem.overflowX <= 1, JSON.stringify(enSystem));
  await shot(en, 'system-320-en-light');
  await axe(en, 'system 320 English light');
  await en.goto(`${BASE}#/system/danger`, { waitUntil: 'networkidle' });
  await en.waitForSelector('.system-row--action');
  await en.waitForTimeout(100);
  await en.getByRole('button', { name: 'Restart · Reboot', exact: true }).click();
  await en.waitForSelector('dialog[open].confirm-action');
  await en.waitForTimeout(320);
  const enDanger = await en.evaluate(() => ({
    title: document.querySelector('dialog[open] .cw-dialog__title')?.textContent?.trim(),
    body: document.querySelector('dialog[open] .confirm-action__message')?.textContent?.trim(),
    footer: [...document.querySelectorAll('dialog[open] .cw-dialog__foot .cw-btn')].map((el) => el.textContent?.trim()),
  }));
  check('system danger 320 English: localized confirmation copy and danger footer', enDanger.title === 'Reboot' && enDanger.body === 'Restart the device. This cannot be undone.' && enDanger.footer.join('/') === 'Cancel/Restart', JSON.stringify(enDanger));
  await axe(en, 'system danger dialog 320 English light');
  await en.locator('dialog[open] .cw-dialog__foot .cw-btn--danger').click();
  await waitDialogClosed(en);
  await waitToast(en, 'Reboot (simulated)');
  check('system danger 320 English: confirming reports localized simulated result', (await en.locator('.cw-toast').innerText()) === 'Reboot (simulated)');
  await en.goto(`${BASE}#/terminal`, { waitUntil: 'networkidle' });
  await en.waitForSelector('.system-terminal');
  await en.waitForTimeout(100);
  await en.locator('.system-terminal__bar [aria-haspopup="dialog"]').click();
  await en.locator('.terminal-support').waitFor();
  const enTerminal = await en.evaluate(() => ({
    h1: document.querySelector('h1')?.textContent?.trim(),
    meta: document.querySelector('.system-meta')?.textContent?.trim(),
    label: document.querySelector('.system-terminal')?.getAttribute('aria-label'),
    actions: [...document.querySelectorAll('.system-terminal__bar button')].map((el) => el.textContent?.trim()),
    recovery: document.querySelector('[data-recovery-link]')?.textContent?.trim(),
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
  }));
  check('system terminal 320 English: compact header, session label, actions and recovery link fit', enTerminal.h1 === 'Terminal' && enTerminal.meta == null && enTerminal.label === 'Terminal session' && enTerminal.actions.join('/') === 'Support/Reconnect' && enTerminal.recovery === '6999 recovery screen' && enTerminal.overflowX <= 1, JSON.stringify(enTerminal));
  await en.keyboard.press('Escape');
  await en.locator('.terminal-support').waitFor({ state: 'hidden' });
  await axe(en, 'system terminal 320 English light');
  await shot(en, 'system-terminal-320-en-light');
  await enCtx.close();

  // ---------- Logs + System zh-Hans dark ----------
  const zhCtx = await browser.newContext({ viewport: { width: 1024, height: 800 }, colorScheme: 'dark', locale: 'zh-CN' });
  const zh = await zhCtx.newPage();
  zh.setDefaultTimeout(6000);
  track(zh, errors);
  await zh.addInitScript(() => {
    localStorage.setItem('cw-locale', 'zh-Hans');
    localStorage.setItem('cw-theme-mode', 'dark');
    localStorage.setItem('cw-theme', 'dark');
    window.__CW_WEB_MOCK__ = { logsDelayMs: 8, systemDelayMs: 8, recordingDelayMs: 8 };
  });
  await zh.goto(`${BASE}#/logs`, { waitUntil: 'networkidle' });
  await zh.waitForSelector('.logs-card');
  await zh.waitForTimeout(120);
  const zhLogs = await zh.evaluate(() => {
    const firstCard = document.querySelector('.logs-card--dashcam');
    const previewTrigger = firstCard?.querySelector('.logs-preview__menu .cw-action-menu__trigger');
    const previewBox = previewTrigger?.getBoundingClientRect();
    const rows = [...(firstCard?.querySelectorAll('.logs-segment-tile') ?? [])].map((row) => {
      const main = row.querySelector('.logs-segment-tile__main');
      const menu = row.querySelector('.logs-segment-tile__menu .cw-action-menu__trigger');
      const checkbox = row.querySelector('.cw-checkbox');
      const input = row.querySelector('.cw-checkbox__input');
      const cbBox = checkbox?.getBoundingClientRect();
      const thumbBox = row.querySelector('.logs-segment-tile__thumb')?.getBoundingClientRect();
      const mainBox = main?.getBoundingClientRect();
      return {
        folder: row.getAttribute('data-segment'),
        title: row.querySelector('.logs-segment-tile__title')?.textContent?.trim(),
        mainTag: main?.tagName,
        mainHeight: Math.round(mainBox?.height ?? 0),
        menuLabel: menu?.getAttribute('aria-label'),
        menuWidth: Math.round(menu?.getBoundingClientRect().width ?? 0),
        menuHeight: Math.round(menu?.getBoundingClientRect().height ?? 0),
        checkbox: cbBox ? { x: Math.round(cbBox.x), w: Math.round(cbBox.width), h: Math.round(cbBox.height) } : null,
        checkboxLabel: input?.getAttribute('aria-label'),
        checkboxBeforeMain: Boolean(cbBox && mainBox && thumbBox && cbBox.right <= mainBox.left && cbBox.left < thumbBox.left),
        overflow: row.scrollWidth - row.clientWidth,
      };
    });
    return {
      lang: document.documentElement.lang,
      title: document.title,
      h1: document.querySelector('h1')?.textContent?.trim(),
      headerMeta: document.querySelector('.logs-header__meta')?.textContent?.trim(),
      headerMenuCount: document.querySelectorAll('.logs-menu-trigger, .logs-header .cw-action-menu__trigger').length,
      headerActionButtons: document.querySelectorAll('.logs-header__actions .cw-btn').length,
      recordingAbsent: !document.querySelector('.logs-record-toggle') && !document.querySelector('.logs-header .cw-switch') && !document.querySelector('.logs-card--dashcam .logs-card__actions'),
      cardToggleDisplay: firstCard?.querySelector('.logs-card__toggle') ? getComputedStyle(firstCard.querySelector('.logs-card__toggle')).display : null,
      filters: [...document.querySelectorAll('.logs-tabbar .logs-tabs .cw-segmented__item')].map((el) => el.textContent?.trim()),
      first: firstCard?.querySelector('.logs-card__title')?.textContent?.trim(),
      firstMeta: firstCard?.querySelector('.logs-card__meta')?.textContent?.trim(),
      previewLabel: previewTrigger?.getAttribute('aria-label'),
      previewWidth: Math.round(previewBox?.width ?? 0),
      previewHeight: Math.round(previewBox?.height ?? 0),
      previewNestedInLink: Boolean(previewTrigger?.closest('a')),
      infoActions: firstCard?.querySelectorAll('.logs-card__info .logs-card__actions .cw-btn').length ?? 0,
      segmentInlineActions: firstCard?.querySelectorAll('.logs-segment-tile__actions').length ?? 0,
      sectionTitle: Boolean(firstCard?.querySelector('.logs-section-title')),
      selectionBar: Boolean(firstCard?.querySelector('.logs-card__selection')?.getClientRects().length),
      checkboxes: firstCard?.querySelectorAll('.logs-segment-tile .cw-checkbox').length ?? 0,
      rows,
      segmentTitles: [...(firstCard?.querySelectorAll('.logs-segment-tile__title') ?? [])].map((el) => el.textContent?.trim()),
      segmentCount: firstCard?.querySelectorAll('.logs-segment-tile').length,
      badges: document.querySelectorAll('.logs-card .cw-badge').length,
      summaryBlocks: document.querySelectorAll('.logs-summary, .logs-summary-details').length,
    };
  });
  check(
    'logs zh-Hans: localized Dashcam/Recording tabs only, 44px preview and row menus, left checkboxes and clean segment rows without top menu or badges',
    zhLogs.lang === 'zh-Hans' &&
      zhLogs.title === '日志 · Carrot Web' &&
      zhLogs.h1 === '日志' &&
      zhLogs.headerMeta === '12 条记录' &&
      zhLogs.headerMenuCount === 1 &&
      zhLogs.headerActionButtons === 0 &&
      zhLogs.recordingAbsent &&
      zhLogs.cardToggleDisplay === 'none' &&
      zhLogs.filters.join('/') === '行车记录/录制' &&
      zhLogs.first === 'd--c4ed939d0d' &&
      zhLogs.firstMeta.includes('2026.12.19 08:12:04 – 08:24:04') &&
      zhLogs.firstMeta.includes('12 个片段') &&
      zhLogs.previewLabel === '更多操作' &&
      zhLogs.previewWidth === 44 &&
      zhLogs.previewHeight === 44 &&
      !zhLogs.previewNestedInLink &&
      zhLogs.infoActions === 0 &&
      zhLogs.segmentInlineActions === 0 &&
      !zhLogs.sectionTitle &&
      zhLogs.selectionBar &&
      zhLogs.checkboxes === firstTripTimes.length &&
      zhLogs.rows.length === firstTripTimes.length &&
      zhLogs.rows.every((row, index) =>
        row.folder === `0000000d--c4ed939d0d--${index}` &&
        row.title === firstTripTimes[index] &&
        row.mainTag === 'BUTTON' &&
        row.mainHeight >= 44 &&
        row.menuLabel === `片段 ${firstTripTimes[index]} 操作菜单` &&
        row.menuWidth === 44 &&
        row.menuHeight === 44 &&
        row.checkbox &&
        row.checkbox.w === 44 &&
        row.checkbox.h === 44 &&
        row.checkboxBeforeMain &&
        row.checkboxLabel === `选择片段 ${firstTripTimes[index]}` &&
        row.overflow <= 1,
      ) &&
      zhLogs.segmentTitles.join('/') === firstTripTimes.join('/') &&
      zhLogs.segmentCount === firstTripTimes.length &&
      zhLogs.badges === 0 &&
      zhLogs.summaryBlocks === 0,
    JSON.stringify(zhLogs),
  );
  await shot(zh, 'logs-zh-1024-dark');
  await axe(zh, 'logs zh-Hans desktop dark');

  await zh.locator('.logs-preview__menu .cw-action-menu__trigger').first().click();
  const zhPreviewMenu = await readActionMenu(zh, '.logs-preview__menu');
  check('logs preview menu zh-Hans: localized Drive summary/Send/Download items fit desktop viewport without selection entry', zhPreviewMenu.role === 'menu' && zhPreviewMenu.label === '操作菜单' && zhPreviewMenu.items.map((i) => i.text).join('/') === '驾驶摘要/发送/下载' && zhPreviewMenu.items.every((i) => i.height >= 44) && zhPreviewMenu.separators === 1 && zhPreviewMenu.rect && zhPreviewMenu.rect.left >= 0 && zhPreviewMenu.rect.right <= 1024 && zhPreviewMenu.rect.top >= 0 && zhPreviewMenu.rect.bottom <= 800 && zhPreviewMenu.overflowX <= 1 && zhPreviewMenu.activeText === '驾驶摘要', JSON.stringify(zhPreviewMenu));
  await axe(zh, 'logs preview menu zh-Hans dark');
  await closeActionMenu(zh);

  await zh.locator('.logs-segment-tile__menu .cw-action-menu__trigger').first().click();
  const zhRowMenu = await readActionMenu(zh, '.logs-segment-tile__menu');
  check('logs row menu zh-Hans: localized Play/Analysis/Send/Download items fit desktop viewport and group file actions', zhRowMenu.role === 'menu' && zhRowMenu.label === '操作菜单' && zhRowMenu.items.map((i) => i.text).join('/') === '播放/分析/发送/下载' && zhRowMenu.items.every((i) => i.height >= 44) && zhRowMenu.separators === 1 && zhRowMenu.rect && zhRowMenu.rect.left >= 0 && zhRowMenu.rect.right <= 1024 && zhRowMenu.rect.top >= 0 && zhRowMenu.rect.bottom <= 800 && zhRowMenu.overflowX <= 1 && zhRowMenu.activeText === '播放', JSON.stringify(zhRowMenu));
  await closeActionMenu(zh);

  const zhFirstCard = zh.locator('.logs-card--dashcam').first();
  await zhFirstCard.locator('.logs-segment-tile .cw-checkbox').first().click();
  await zh.waitForFunction(() => document.querySelector('.logs-card--dashcam .logs-selection__count')?.textContent?.trim() === '已选 1 项');
  const zhSelection = await zh.evaluate(() => {
    const card = document.querySelector('.logs-card--dashcam');
    return {
      count: card?.querySelector('.logs-selection__count')?.textContent?.trim(),
      buttons: [...(card?.querySelectorAll('.logs-card__selection .cw-btn') ?? [])].map((b) => ({ text: b.getAttribute('aria-label'), h: Math.round(b.getBoundingClientRect().height) })),
      rowMenus: card?.querySelectorAll('.logs-segment-tile__menu').length,
    };
  });
  check('logs selection zh-Hans: checking a left checkbox enables localized Send selected/Download selected/Clear selection 44px buttons', zhSelection.count === '已选 1 项' && zhSelection.buttons.map((b) => b.text).join('/') === '发送所选/下载所选/清除选择' && zhSelection.buttons.every((b) => b.h >= 44) && zhSelection.rowMenus === firstTripTimes.length, JSON.stringify(zhSelection));
  await zhFirstCard.locator('.logs-card__selection').getByRole('button', { name: '清除选择' }).click();
  await zh.waitForFunction(() => !!document.querySelector('.logs-card--dashcam .logs-card__selection .logs-selection__send:disabled'));
  await zh.waitForTimeout(120);

  await zh.locator('.logs-tabs .cw-segmented__item').nth(1).click();
  await zh.waitForFunction(() => location.hash === '#/logs?filter=screen' && document.querySelectorAll('.logs-card--screen').length === 8);
  await zh.waitForTimeout(100);
  const zhInfoTrigger = await checkRecordings(zh, '下载', '更多操作', '文件信息');
  const zhInfoDialog = await readFileInfoDialog(zh);
  check(
    'logs file info zh-Hans: File info menu item opens a two-column 8-row localized metadata dialog that fits the viewport with 44px Close action',
    zhInfoDialog.title === '文件信息' &&
      zhInfoDialog.name === '20261219-075500.mp4' &&
      zhInfoDialog.rows.length === 8 &&
      zhInfoDialog.rows.join('|') === '时长 0:42|分辨率 1280 × 720|FPS 30|帧数 1260|大小 ' + sampleSize + '|编解码器 H.264|格式 MP4|录制时间 2026-12-19 07:55' &&
      zhInfoDialog.rowRects[0].y === zhInfoDialog.rowRects[1].y &&
      zhInfoDialog.rowRects[0].x !== zhInfoDialog.rowRects[1].x &&
      zhInfoDialog.footer.length === 1 &&
      zhInfoDialog.footer[0].text === '关闭' &&
      zhInfoDialog.footer[0].h >= 44 &&
      zhInfoDialog.rect &&
      zhInfoDialog.rect.left >= 0 &&
      zhInfoDialog.rect.right <= 1024 &&
      zhInfoDialog.rect.top >= 0 &&
      zhInfoDialog.rect.bottom <= 800 &&
      zhInfoDialog.overflowX <= 1 &&
      zhInfoDialog.dialogOverflow <= 1 &&
      zhInfoDialog.focusedInside &&
      (await zhInfoTrigger.getAttribute('aria-expanded')) === 'false',
    JSON.stringify(zhInfoDialog),
  );
  await shot(zh, 'logs-info-zh-1024-dark');
  await axe(zh, 'logs info dialog zh-Hans dark');
  await zh.keyboard.press('Escape');
  await waitDialogClosed(zh);
  await zh.waitForTimeout(140);
  check('logs file info zh-Hans: Escape closes the dialog and restores focus to the overflow trigger', await zhInfoTrigger.evaluate((el) => document.activeElement === el && el.getAttribute('aria-expanded') === 'false') && (await zh.locator('.logs-card--screen').count()) === 8);
  await zh.locator('.logs-card--screen .logs-screen-card__menu .cw-action-menu__trigger').first().click();
  const zhScreenMenu = await readActionMenu(zh, '.logs-screen-card__menu');
  check('logs screen menu zh-Hans: File info and danger Delete items with separator fit desktop viewport', zhScreenMenu.label === '操作菜单' && zhScreenMenu.items.map((i) => i.text).join('/') === '文件信息/删除' && zhScreenMenu.items[1].tone === 'danger' && zhScreenMenu.items.every((i) => i.height >= 44) && zhScreenMenu.separators === 1 && zhScreenMenu.rect && zhScreenMenu.rect.left >= 0 && zhScreenMenu.rect.right <= 1024 && zhScreenMenu.rect.top >= 0 && zhScreenMenu.rect.bottom <= 800 && zhScreenMenu.overflowX <= 1, JSON.stringify(zhScreenMenu));
  await closeActionMenu(zh);
  await shot(zh, 'logs-screen-zh-1024-dark');
  await axe(zh, 'logs screen zh-Hans dark');

  await zh.goto(`${BASE}#/system`, { waitUntil: 'networkidle' });
  await zh.waitForSelector('.system-row');
  await zh.waitForTimeout(100);
  const zhSystem = await zh.evaluate(() => ({
    title: document.title,
    h1: document.querySelector('h1')?.textContent?.trim(),
    rows: [...document.querySelectorAll('.system-row__title')].map((el) => el.textContent?.trim()),
    statuses: [...document.querySelectorAll('.system-row__side')].map((el) => el.textContent?.trim()),
  }));
  check('system zh-Hans: localized preferences and links and derived danger count', zhSystem.title === '系统 · Carrot Web' && zhSystem.h1 === '系统' && zhSystem.rows.join('/') === '更新/模型·eGPU/备份与恢复/诊断与连接/电源与重置/选择车辆/设备设置/导航显示' && zhSystem.statuses.join('/') === 'v0.9.2/eGPU 已连接/正常/8 项/Hyundai Sonata 2020–23', JSON.stringify(zhSystem));
  await axe(zh, 'system zh-Hans desktop dark');
  await zh.goto(`${BASE}#/system/danger`, { waitUntil: 'networkidle' });
  await zh.waitForSelector('.system-row--action');
  await zh.getByRole('button', { name: '重启', exact: true }).click();
  await zh.waitForSelector('dialog[open].confirm-action');
  const zhDanger = await zh.evaluate(() => ({
    title: document.querySelector('dialog[open] .cw-dialog__title')?.textContent?.trim(),
    body: document.querySelector('dialog[open] .confirm-action__message')?.textContent?.trim(),
    footer: [...document.querySelectorAll('dialog[open] .cw-dialog__foot .cw-btn')].map((el) => el.textContent?.trim()),
  }));
  check('system danger zh-Hans: confirmation copy uses localized irreversible warning', zhDanger.title === '重启' && zhDanger.body === '重新启动设备。此操作无法撤销。' && zhDanger.footer.join('/') === '取消/重启', JSON.stringify(zhDanger));
  await zh.locator('dialog[open] .cw-dialog__foot .cw-btn--danger').click();
  await waitDialogClosed(zh);
  await waitToast(zh, '重启（模拟）');
  await zh.goto(`${BASE}#/terminal`, { waitUntil: 'networkidle' });
  await zh.waitForSelector('.system-terminal');
  await zh.locator('.system-terminal__bar [aria-haspopup="dialog"]').click();
  await zh.locator('.terminal-support').waitFor();
  const zhTerminal = await zh.evaluate(() => ({
    h1: document.querySelector('h1')?.textContent?.trim(),
    meta: document.querySelector('.system-meta')?.textContent?.trim(),
    label: document.querySelector('.system-terminal')?.getAttribute('aria-label'),
    actions: [...document.querySelectorAll('.system-terminal__bar button')].map((el) => el.textContent?.trim()),
    recovery: document.querySelector('[data-recovery-link]')?.textContent?.trim(),
  }));
  check('system terminal zh-Hans: compact header, session label, actions and recovery link', zhTerminal.h1 === '终端' && zhTerminal.meta == null && zhTerminal.label === '终端会话' && zhTerminal.actions.join('/') === '支持/重新连接' && zhTerminal.recovery === '6999 恢复页面', JSON.stringify(zhTerminal));
  await zh.keyboard.press('Escape');
  await zh.locator('.terminal-support').waitFor({ state: 'hidden' });
  await axe(zh, 'system terminal zh-Hans dark');
  await zhCtx.close();

  check('runtime: no console/page/network errors', errors.length === 0, [...new Set(errors)].slice(0, 6).join(' | '));
} catch (error) {
  check('runtime: verification script completed without unexpected exception', false, error.stack || error.message);
} finally {
  await browser.close();
}

for (const result of results) {
  console.log(`${result.ok ? 'ok  ' : 'FAIL'} ${result.name}${result.detail ? ` — ${result.detail}` : ''}`);
}
const failed = results.filter((result) => !result.ok);
console.log(`\nchecks: ${results.length - failed.length}/${results.length} passed`);
console.log(`axe: ${axeScans} scans, failures ${axeFailures.length}`);
for (const failure of axeFailures) console.log('AXE', failure);
console.log(`screenshots: ${SHOTS}`);
process.exit(failed.length || axeFailures.length ? 1 : 0);

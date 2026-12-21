// Exercise the Web template with catalog DPRs and real CSS breakpoints.
// Raw panel dimensions at 1x are a separate stress test, not a device simulation.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { startServer } from './preview-server.mjs';

const { chromium } = createRequire(new URL('../apps/web/package.json', import.meta.url))('playwright-core');
const catalog = JSON.parse(readFileSync(new URL('../apps/gallery/responsive/devices.json', import.meta.url)));
const devices = catalog.devices.filter((d) => d.web !== false);
const details = process.argv.includes('--details');
const depth = process.argv.includes('--depth');
const shots = !details && !depth && process.argv.includes('--shots');
const output = fileURLToPath(new URL('../.reports/layout/', import.meta.url));
mkdirSync(output, { recursive: true });
// Exercise open subviews separately, without replacing the main screenshot review.
const routes = depth ? [
  ['drive?demo=1', '.drive-workspace[data-demo=live]', 'live'],
  ['system?panel=vehicle', 'dialog[open] .app-sheet-option', 'vehicle'],
  ['system/device', '.system-task-page .cw-select', 'device'],
  ['system/update', '.preference-list .cw-switch', 'policy'],
  ['drive?panel=destination', 'dialog.destination-dialog[open] .destination-search input', 'destinationPicker'],
  ['system/navigation', '.preference-list .cw-select', 'navigationPrefs'],
  ['system/diagnostics?focus=upload', '.upload-preferences input[type=url]', 'upload'],
  ['system/models?panel=gpu', '#models-tab-gpu[aria-selected=true]', 'gpu'],
  ['system/models?panel=onnx', '.vision-scene', 'onnx'],
  ['system/diagnostics/assistant', '.as-panel', 'assistant'],
  ['system/diagnostics/obd', '.bt-panel', 'obd'],
  ['system/diagnostics?focus=ssh-keys', '#system-result-ssh-keys', 'ssh'],
  ['system/diagnostics?focus=mapbox-token', '#mapbox-demo', 'tokens'],
  ['settings?panel=fingerprint', 'dialog[open].settings-audit', 'audit'],
] : details ? [
  ['navigation', '.destination-search input', 'destination'],
  ['system/diagnostics/bluetooth', '.bt-page .bt-panel', 'bluetooth'],
  ['drive', '.drive-dock__btn--layout', 'layout'],
  ['logs/replay/seg-1?demo=1', '.replay-workspace', 'graphs'],
  ['logs?filter=screen', '.logs-screen-card__thumb', 'player'],
  ['logs', '.logs-preview', 'dashcam'],
  ['logs', '.logs-preview', 'insights'],
  ['settings/ATC?group=__modified', '.settings-empty[role=status]', 'modified'],
  ['logs?filter=screen', '.logs-screen-card__thumb', 'expanded'],
  ['system/diagnostics', '.system-row--button[aria-expanded]', 'diagnostic'],
  ['logs', '.logs-preview__menu .cw-action-menu__trigger', 'summary'],
  ['settings?profiles=1', '.profiles-dialog[open] .profile-add', 'profiles'],
  ['settings?profiles=1', '.profiles-dialog[open] .profile-add', 'create'],
  ['settings?profiles=1', '.profiles-dialog[open] .profile-add', 'profileEdit'],
] : [
  ['drive', '.drive-workspace[data-status="ready"] .drive-dock'],
  ['logs', '.logs-card--dashcam'],
  ['logs', '.logs-card--dashcam', 'selection'],
  ['settings', '.settings-drill-row, .settings-cat-link'],
  ['system', '.system-status-bar'],
  ['logs/replay/seg-1', '.replay-workspace'],
  ['logs?filter=screen', '.logs-card--screen'],
  ['settings/ATC?group=ATC_GENERAL', '[data-setting="AutoTurnControlSpeedTurn"]'],
  ['terminal', '.terminal-screen'],
  ...['update', 'models', 'backup', 'diagnostics', 'danger']
    .map((task) => ['system/' + task, '.system-task-head']),
];
const menus = catalog.targets.filter((entry) => entry.path.startsWith('/apps/web/dist/#/'))
  .map((entry) => entry.path.split('#/')[1]);

// Extract media query edges from the built app, including imported UI styles.
async function boundaries(browser, base) {
  const page = await browser.newPage();
  try {
    // Route chunks include their own stylesheets. Visit each CSS entry once before
    // discovering breakpoints, keeping the same document across hash changes.
    const cssRoutes = [
      ['drive', '.drive-dock'], ['logs', '.logs-card'], ['system', '.system-card'],
      ['system/diagnostics/bluetooth', '.bt-page'], ['system/diagnostics/assistant', '.as-panel'],
      ['navigation', '.destination-layout'], ['settings', '.settings-page'],
    ];
    for (const [route, selector] of cssRoutes) {
      await page.goto(base + '#/' + route);
      await page.locator(selector).first().waitFor();
    }
    return await page.evaluate(() => {
      const values = { width: new Set(), height: new Set() };
      const visit = (rules) => {
        for (const rule of rules) {
          if (rule instanceof CSSMediaRule) {
            for (const match of rule.conditionText.matchAll(/(width|height)\s*(?::|[<>]=?|=)\s*(\d+)px/g)) {
              for (const delta of [-1, 0, 1]) values[match[1]].add(Number(match[2]) + delta);
            }
          }
          if (rule.cssRules) visit(rule.cssRules);
        }
      };
      for (const sheet of document.styleSheets) visit(sheet.cssRules);
      return [...Array.from(values.width, (width) => ({ width, height: 800 })),
        ...Array.from(values.height, (height) => ({ width: 844, height }))];
    });
  } finally {
    await page.close();
  }
}

function makeCases(edges) {
  const cases = [];
  const pair = (device, kind, width, height, dpr) => {
    const touch = device.group !== 'pc' && kind !== 'raw';
    cases.push({ id: device.id, kind, width, height, dpr, touch });
    cases.push({ id: device.id, kind: kind + '-rotated', width: height, height: width, dpr, touch });
  };
  for (const d of devices) {
    pair(d, 'preset', d.width, d.height, d.dpr);
    if (d.panelWidth && d.panelHeight) pair(d, 'raw', d.panelWidth, d.panelHeight, 1);
  }
  for (const size of edges) cases.push({ id: 'css', kind: 'edge', ...size, dpr: 1, touch: false });
  pair({ id: 'dpr4' }, 'density', 320, 568, 4);
  return cases;
}

async function inspect({ width, height, dpr, theme, touch, state }) {
  await document.fonts.ready;
  // Rotation may emit an intermediate viewport. Measure after the target layout
  // has had a paint and ResizeObserver has repositioned the active indicator.
  let frames = 0;
  for (let i = 0; i < 8 && frames < 2; i++) {
    await new Promise(requestAnimationFrame);
    frames = innerWidth === width && innerHeight === height ? frames + 1 : 0;
  }
  const problems = [];
  const visible = (element) => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden';
  const all = (selector) => [...document.querySelectorAll(selector)].filter(visible);
  const html = document.documentElement;
  if (frames < 2 || Math.abs(devicePixelRatio - dpr) > 0.001 || matchMedia('(any-pointer: coarse)').matches !== touch)
    problems.push('viewport or DPR');
  if (html.dataset.theme !== theme) problems.push('theme');
  if (html.scrollWidth > html.clientWidth + 1) problems.push('document width');
  const bar = all('.app-topbar a, .app-topbar button, .app-rec').map((n) => n.getBoundingClientRect());
  if (bar.some((r, i) => r.left < -1 || r.right > html.clientWidth + 1 || (i && bar[i - 1].right > r.left + 1)))
    problems.push('app bar overlap');
  const destinations = all('.app-rail__link, .app-bottomnav__link');
  if (destinations.length !== 4 || destinations.filter((e) => e.hasAttribute('aria-current')).length !== 1)
    problems.push('navigation');
  if (document.querySelector('.replay-page') &&
      !destinations.some((el) => el.getAttribute('aria-current') === 'page' && el.getAttribute('href') === '#/logs'))
    problems.push('replay outside logs');
  const targets = ['.app-topbar .cw-icon-btn', '.app-brand', '.cw-page-back', '.logs-card__toggle',
    '.cw-action-menu__trigger', '.logs-segment-play', '.logs-segment-tile .cw-checkbox',
    '.logs-card__selection .cw-checkbox', '.logs-card__selection button', '.logs-screen-card__actions .cw-btn', '.logs-screen-card__thumb',
    '.log-player__tools button', '.log-player__rate', '.cw-media-controls__progress', '.cw-media-controls .cw-icon-btn',
    '.logs-tabs button', '.replay-side__tabs button', '.drive-empty-state__btn',
    '.drive-dock-wrap[data-collapsed="false"] .drive-dock button', '.drive-dock-handle[aria-expanded="false"]'];
  if (['player', 'expanded', 'dashcam', 'insights'].includes(state)) {
    const player = document.querySelector('.log-player');
    const screen = player?.querySelector('video')?.getBoundingClientRect();
    const controls = player?.querySelector('.cw-media-controls')?.getBoundingClientRect();
    if (!screen || !controls || screen.width < 44 || screen.height < 44 ||
        controls.left < -1 || controls.right > html.clientWidth + 1 || controls.bottom > innerHeight + 1 ||
        (state === 'expanded') !== Boolean(player?.classList.contains('log-player--expanded')))
      problems.push('recording viewport or controls');
  }
  if ((state === 'graphs' || state === 'insights') && all('.replay-graph__sample').length !== 3) problems.push('missing graph cursor');
  if (['profiles', 'create', 'summary'].includes(state)) {
    const dialog = document.querySelector('dialog[open]');
    const body = dialog?.querySelector('.cw-dialog__body');
    const content = { profiles: '.profile-actions', create: '.profile-create input', summary: '.log-trip__metrics' }[state];
    if (!dialog?.querySelector(content) || !body?.clientHeight || body.scrollWidth > body.clientWidth + 1 ||
        dialog.scrollWidth > dialog.clientWidth + 1 || dialog.getBoundingClientRect().bottom > innerHeight + 1)
      problems.push('dialog content or bounds');
    targets.push('.profiles-dialog[open] button', '.log-trip[open] button');
  }
  if (state === 'profileEdit') {
    const header = document.querySelector('.settings-profile-view__head');
    const title = header?.querySelector('.settings-category-title')?.getBoundingClientRect();
    const action = header?.querySelector('.settings-profile-view__action button')?.getBoundingClientRect();
    if (!title || !action || title.right > action.left || action.right > html.clientWidth ||
        title.bottom < action.top || action.bottom < title.top || all('.settings-drill-bar').length)
      problems.push('profile title or apply button');
    targets.push('.settings-profile-view__head button');
  }
  if (state === 'layout') {
    const head = document.querySelector('dialog[open] .cw-dialog__head');
    if (!head?.querySelector('.drive-layout__orientation') || head.scrollWidth > head.clientWidth + 1)
      problems.push('layout orientation outside title');
    targets.push('.drive-layout__orientation button');
  }
  if (state === 'diagnostic' && !all('.system-diagnostic-result').length) problems.push('missing diagnostic');
  if (state === 'selection' && (!all('.logs-card__selection').length || !all('.logs-segment-tile input:checked').length))
    problems.push('missing segment selection');
  for (const preview of all('.logs-preview-wrap')) {
    const rect = (selector) => preview.querySelector(selector)?.getBoundingClientRect();
    const time = rect('.logs-card__time');
    const menu = rect('.cw-action-menu__trigger');
    const play = rect('.logs-preview__play');
    if (time.right > menu.left || (play && time.bottom > play.top))
      problems.push('recording labels overlap controls');
  }
  for (const group of all('.logs-card__selection')) {
    const rows = group.nextElementSibling;
    if (group.getBoundingClientRect().bottom > rows.getBoundingClientRect().top + 1)
      problems.push('toolbar below or overlapping segments');
    const summary = group.querySelector('.logs-selection__trip');
    if (!summary || !visible(summary) || summary.disabled) problems.push('trip summary unavailable');
    const selected = Boolean(rows.querySelector('input:checked'));
    const actions = group.querySelectorAll('.logs-selection__send, .logs-selection__download, .logs-selection__cancel');
    if (actions.length !== 3 || [...actions].some((action) => action.disabled === selected))
      problems.push('bulk actions out of sync');
    if (group.scrollWidth > group.clientWidth + 1) problems.push('segment toolbar overflow');
  }
  for (const row of all('.logs-screen-card__row')) {
    const rect = (selector) => row.querySelector(selector).getBoundingClientRect();
    const thumb = rect('.logs-screen-card__thumb');
    const play = rect('.logs-screen-card__play');
    const actions = rect('.logs-screen-card__actions');
    const menu = rect('.cw-action-menu__trigger');
    if (Math.abs(play.left + play.right - thumb.left - thumb.right) > 1 ||
        Math.abs(play.top + play.bottom - thumb.top - thumb.bottom) > 1)
      problems.push('recording play off center');
    if (Math.abs(menu.right - row.getBoundingClientRect().right) > 1 ||
        actions.left < thumb.right || actions.top >= thumb.bottom || actions.bottom <= thumb.top)
      problems.push('recording actions left right-hand column');
  }
  for (const strip of all('.system-status-strip')) {
    const cells = [...strip.children].map((node) => node.getBoundingClientRect());
    const aligned = (axis) => cells.every((cell) => Math.abs(cell[axis] - cells[0][axis]) < 1);
    if (!aligned('left') && !aligned('top')) problems.push('mixed device status alignment');
  }
  if (touch) targets.push('.setting-row__control .cw-number-group button', '.setting-row__control .cw-segmented button');
  for (const el of all(targets.join(','))) {
    const rect = el.getBoundingClientRect();
    if (rect.width < 43.9 || rect.height < 43.9) problems.push('small target ' + el.classList[0]);
  }
  // The idle dock moves offstage and scales down. Only its reopen button is interactive then.
  const dock = all('.drive-dock-wrap[data-collapsed="false"] .drive-dock, .drive-dock-handle[aria-expanded="false"]')[0]?.getBoundingClientRect();
  if (dock) {
    for (const el of all('.drive-empty-state__row, .drive-empty-state__hint')) {
      const r = el.getBoundingClientRect();
      if (r.bottom > dock.top && r.top < dock.bottom && r.left < dock.right && r.right > dock.left)
        problems.push('drive status overlaps controls');
    }
  }
  const sections = ['.cw-page-head', '.settings-pane--primary', '.settings-pane--detail', '.settings-group',
    '.logs-card__info', '.logs-card__selection', '.logs-segment-tile', '.logs-segment-tile__copy',
    '.logs-screen-card__actions', '.logs-card__details', '.log-player', '.log-player .cw-media-controls',
    '.preference-list', '.upload-preferences', '.as-panel', '.as-actions', '.system-grid', '.system-card', '.live-drive-bar',
    '.destination-heading', '.destination-search', '.destination-layout', '.bt-page', '.bt-panel', '.bt-device',
    '.system-diagnostic-result', '.replay-graph__head', '.settings-empty',
    '.logs-card', '.system-row', '.system-status-bar', '.replay-workspace', '.replay-side__tabs',
    '.replay-transport', '.drive-dock-wrap', '.cw-page-head__title', '.cw-section-title', '.cw-section-label'];
  for (const el of all(sections.join(','))) {
    if (el.scrollWidth > el.clientWidth + 1) problems.push('clipped ' + el.classList[0] + ' ' + el.scrollWidth + '/' + el.clientWidth);
  }
  return [...new Set(problems)];
}

const server = await startServer();
const base = server.baseUrl + '/apps/web/dist/';
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const edges = await boundaries(browser, base);
  if (!edges.length) throw new Error('Missing CSS breakpoints');
  const cases = makeCases(edges);
  const groups = Object.groupBy(cases, (c) => [c.dpr, c.touch].join('/'));
  const jobs = Object.values(groups).flatMap((sizes) => ['dark', 'light'].map((theme) => ({ sizes, theme })));
  const errors = [];
  const captures = [];
  let checks = 0;
  async function run({ sizes, theme }) {
    const { dpr, touch } = sizes[0];
    const page = await browser.newPage({ deviceScaleFactor: dpr, hasTouch: touch, reducedMotion: 'reduce',
      locale: 'ko-KR', colorScheme: theme });
    page.setDefaultTimeout(7000);
    page.on('pageerror', (e) => errors.push({ url: page.url(), message: e.message }));
    try {
      await page.addInitScript((mode) => localStorage.setItem('cw-theme-mode', mode), theme);
      for (const [route, selector, state] of routes) {
        await page.goto(base + '#/' + route, { waitUntil: 'domcontentloaded' });
        await page.locator(selector).first().waitFor({ state: 'attached' });
        // Keep the dock open while measuring it, even in a long run. The separate
        // Drive regression suite exercises automatic collapse and reopening.
        if (route === 'drive') await page.locator('.drive-dock button').first().focus();
        if (state === 'graphs') {
          await page.locator('.replay-side__tabs button').nth(1).click();
          await page.locator('.replay-graph__sample').first().waitFor();
        }
        if (['player', 'expanded', 'dashcam', 'insights'].includes(state)) {
          await page.locator(selector).first().click();
          const video = page.locator('.log-player video');
          await video.waitFor();
          await page.waitForFunction(() => document.querySelector('.log-player video')?.readyState >= 2);
          await video.evaluate((element) => element.pause());
          if (state === 'insights') {
            await page.locator('.log-player__menu .cw-action-menu__trigger').click();
            await page.locator('.log-player__menu [role=menuitemcheckbox]').first().click();
            await page.locator('.log-player .replay-side').waitFor();
            await page.locator('.log-player .replay-side__tabs button').nth(1).click();
            await page.locator('.replay-graph__sample').first().waitFor();
          }
          if (state === 'expanded') await page.locator('.log-player__expand').click();
        }
        if (state === 'summary') {
          await page.locator(selector).first().click();
          await page.locator('.logs-preview__menu [role=menuitem]').first().click();
          await page.locator('.log-trip[open] .log-trip__metrics').waitFor();
        }
        if (['profiles', 'create', 'profileEdit'].includes(state)) {
          await page.locator(selector).click();
          const form = page.locator('.profiles-dialog[open] .profile-create');
          await form.locator('input').fill(state === 'profileEdit' ? '야간 주행' : '고속도로 야간 주행');
          if (state !== 'create') {
            await form.locator('[type=submit]').click();
            const actions = page.locator('.profile-row:not([data-default]) .profile-actions').first();
            await actions.waitFor();
            if (state === 'profileEdit') {
              await actions.locator('.cw-action-menu__trigger').click();
              await actions.getByRole('menuitem', { name: '옵션 편집' }).click();
              await page.locator('[data-setting="AutoTurnControlSpeedTurn"] .cw-number-field__btn').last().click();
              await page.locator('.settings-profile-view__action button').waitFor();
            }
          }
        }
        if (state === 'layout') {
          await page.locator(selector).click();
          await page.locator('.cw-dialog__head .drive-layout__orientation').waitFor();
        }
        if (state === 'diagnostic') {
          await page.locator(selector).first().click();
          await page.locator('.system-diagnostic-result').waitFor();
        }
        if (state === 'selection') {
          // Open it in compact layout, then exercise resizing with the selection intact.
          await page.setViewportSize({ width: 390, height: 844 });
          const first = page.locator(selector).first();
          await first.locator('.logs-card__toggle').click();
          await first.locator('.logs-segment-tile .cw-checkbox').first().click();
          await first.locator('.logs-card__selection').waitFor();
        }
        for (const size of sizes) {
          const { width, height } = size;
          await page.setViewportSize({ width, height });
          const issues = await page.evaluate(inspect, { ...size, theme, state });
          if (shots && !state && theme === 'dark' && size.kind === 'preset' && menus.includes(route)) {
            const file = route + '-' + size.id + '.png';
            const png = await page.screenshot({ path: output + file, scale: 'device' });
            const pixels = [png.readUInt32BE(16), png.readUInt32BE(20)];
            if (Math.abs(pixels[0] - width * dpr) > 1 || Math.abs(pixels[1] - height * dpr) > 1)
              issues.push('raster size');
            captures.push({ file, pixels });
          }
          if (issues.length) errors.push({ route, state, theme, ...size, issues });
          checks++;
        }
        if (['vehicle', 'audit'].includes(state)) await page.keyboard.press('Escape');
        if (state === 'create') await page.keyboard.press('Escape');
        if (['profiles', 'create', 'summary', 'layout'].includes(state)) await page.keyboard.press('Escape');
      }
    } finally {
      await page.close();
    }
  }
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (jobs.length) await run(jobs.shift());
  }));
  const report = { checks, routes: routes.map(([route, , state]) => state ? route + ' (' + state + ')' : route), themes: ['dark', 'light'], devices,
    cases, captures, errors };
  writeFileSync(output + (depth ? 'depth.json' : details ? 'details.json' : 'report.json'), JSON.stringify(report, null, 2));
  if (shots) writeReview(report);
  console.log({ checks, routes: routes.length, viewports: cases.length, edges: edges.length,
    devices: devices.length, captures: captures.length, failures: errors.length });
  if (errors.length) {
    console.error(errors.slice(0, 3));
    process.exitCode = 1;
  }
} finally {
  await browser?.close();
  server.stop();
}

// Static local evidence. Keep catalog panel pixels and the actual PNG size separate.
function writeReview({ captures, checks, errors }) {
  const byFile = new Map(captures.map(({ file, pixels }) => [file, pixels.join(' × ')]));
  const escape = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
  const rows = devices.map((d) => {
    const title = escape([d.model, d.state].filter(Boolean).join(' · '));
    const panel = d.panelWidth ? `패널 ${d.panelWidth} × ${d.panelHeight} px` : '레이아웃 기준';
    const cells = menus.map((menu) => {
      const file = `${menu}-${d.id}.png`;
      if (!byFile.has(file)) throw new Error('Missing capture ' + file);
      return `<a href="${escape(file)}"><img loading="lazy" alt="${title} · ${escape(menu)}" src="${escape(file)}">
        ${escape(menu)} · ${byFile.get(file)} px</a>`;
    });
    return `<section><h2>${title}</h2><p>${d.width} × ${d.height} CSS px · DPR ${d.dpr} · ${panel}</p>
      <div>${cells.join('')}</div></section>`;
  });
  writeFileSync(output + 'review.html', `<!doctype html><html lang="ko" data-theme="dark">
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Carrot Web 화면 비교</title><link rel="stylesheet" href="../../packages/tokens/dist/tokens.css">
    <style>
    body{background:var(--cw-bg-canvas);color:var(--cw-fg-default);font:var(--cw-text-size-sm)/var(--cw-text-leading-normal) var(--cw-text-family);max-width:92rem;margin:auto;padding:var(--cw-space-4)}
    h1{font-size:var(--cw-text-size-xl)}h2{font-size:var(--cw-text-size-lg);margin:0}
    section{padding-block:var(--cw-space-5);border-top:var(--cw-border-width-thin) solid var(--cw-border-default)}
    p{color:var(--cw-fg-muted);margin:var(--cw-space-1) 0 var(--cw-space-4)}
    div{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--cw-space-3)}
    a{color:var(--cw-accent-fg-default);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
    img{display:block;width:100%;height:clamp(12rem,30vw,30rem);object-fit:contain;background:var(--cw-bg-surface);margin-bottom:var(--cw-space-2)}
    @media(max-width:48rem){div{grid-template-columns:repeat(2,minmax(0,1fr))}}
    </style><h1>Carrot Web 화면 비교</h1>
    <p>PC Chrome · 웹 프리셋 ${devices.length}개 · 다크 테마 기본 방향 ${captures.length}장 · <a href="report.json">검사 ${checks}건 중 오류 ${errors.length}건</a></p>
    <p>사진 아래 숫자는 브라우저가 그린 이미지 크기입니다. 배율과 표시 설정에 따라 패널 해상도와 다를 수 있습니다. 이미지를 누르면 원본이 열립니다.</p>
    ${rows.join('')}</html>`);
}

#!/usr/bin/env node
// Automated multi-viewport responsive, foldable-continuity, console/network, and accessibility runner.
// Single Source of Truth: apps/gallery/responsive/devices.json (targets + 52 device presets).
//
// Usage:
//   node scripts/check-responsive.mjs                         # Fast boundary gate (6 key viewports + fold continuity)
//   node scripts/check-responsive.mjs --full                  # All web-eligible devices in devices.json (51 devices)
//   node scripts/check-responsive.mjs --target=catalog,brand  # Filter target IDs
//   node scripts/check-responsive.mjs --theme=both            # Check dark + light themes (default: dark)
//   node scripts/check-responsive.mjs --axe                   # Run axe-core WCAG AA scan on representative viewports
//   node scripts/check-responsive.mjs --concurrency=4         # Parallel browser pages (default: 4)
//   node scripts/check-responsive.mjs --base-url=http://...   # Reuse running server instead of spawning serve.mjs
//   node scripts/check-responsive.mjs --json=report.json      # Write machine-readable JSON report

import { startServer } from './preview-server.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLAYGROUND_ROOT = path.resolve(__dirname, '..');
const DEVICES_PATH = path.join(PLAYGROUND_ROOT, 'apps', 'gallery', 'responsive', 'devices.json');
const REPORT_DIR = path.join(PLAYGROUND_ROOT, '.reports', 'responsive');

const requireFromIntro = createRequire(path.join(PLAYGROUND_ROOT, 'apps', 'intro', 'package.json'));
const { chromium } = requireFromIntro('playwright-core');
const AXE_PATH = path.join(PLAYGROUND_ROOT, 'apps', 'intro', 'node_modules', 'axe-core', 'axe.min.js');


// ---------------------------------------------------------------------------
// CLI flags
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);
const hasFlag = (name) => args.includes(`--${name}`);
const getArg = (name, fallback = null) => {
  const prefix = `--${name}=`;
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
};

const FULL_MODE = hasFlag('full');
const RUN_AXE = hasFlag('axe');
const AXE_SOURCE = RUN_AXE ? readFileSync(AXE_PATH, 'utf8') : null;
const TARGET_FILTER = getArg('target') ? new Set(getArg('target').split(',').map((s) => s.trim()).filter(Boolean)) : null;
const THEME_OPT = getArg('theme', 'dark'); // dark | light | both
const THEMES = THEME_OPT === 'both' ? ['dark', 'light'] : [THEME_OPT === 'light' ? 'light' : 'dark'];
const CONCURRENCY = Math.max(1, Math.min(8, Number(getArg('concurrency', '4')) || 4));
const BASE_URL_ARG = getArg('base-url');
const JSON_OUT = getArg('json');
const CHROME_PATH = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

// ---------------------------------------------------------------------------
// Load SSOT devices.json
// ---------------------------------------------------------------------------
const catalog = JSON.parse(readFileSync(DEVICES_PATH, 'utf8'));
const app = getArg('app');
const allTargets = catalog.targets.filter((t) =>
  (!app || t.path.startsWith('/apps/' + app + '/')) && (!TARGET_FILTER || TARGET_FILTER.has(t.id)));
if (TARGET_FILTER && allTargets.length !== TARGET_FILTER.size) {
  throw new Error('Unknown target(s): ' + [...TARGET_FILTER].filter((id) => !allTargets.some((t) => t.id === id)).join(', '));
}
if (allTargets.length === 0) {
  console.error('No matching targets found in devices.json.');
  process.exit(2);
}

const webDevices = catalog.devices.filter((d) => d.web !== false);

// Fast mode dynamically selects 1 representative device per width bucket from devices.json (zero hardcoded IDs)
function pickFastDevices(devices) {
  const buckets = [
    (d) => d.width <= 340,
    (d) => d.width >= 380 && d.width <= 430,
    (d) => d.width >= 580 && d.width <= 620,
    (d) => d.width >= 740 && d.width <= 780,
    (d) => d.width >= 840 && d.width <= 1100,
    (d) => d.width >= 1400 && d.width <= 1500,
  ];
  const picked = [];
  const seen = new Set();
  for (const match of buckets) {
    const found = devices.find((d) => !seen.has(d.id) && match(d));
    if (found) {
      seen.add(found.id);
      picked.push(found);
    }
  }
  return picked.length ? picked : devices.slice(0, 6);
}

const selectedDevices = FULL_MODE ? webDevices : pickFastDevices(webDevices);

// ---------------------------------------------------------------------------
// Programmatic DOM overflow + offender inspection (enterprise Playwright pattern)
// ---------------------------------------------------------------------------
async function inspectViewport(page) {
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  return page.evaluate(() => {
    const docEl = document.documentElement;
    const clientW = docEl.clientWidth;
    const scrollW = docEl.scrollWidth;
    const overflowPx = Math.max(0, Math.round(scrollW - clientW));
    const offenders = [];
    if (overflowPx > 1) {
      const nodes = document.querySelectorAll('body *');
      for (const el of nodes) {
        if (offenders.length >= 5) break;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.position === 'fixed') continue;
        // Skip elements inside an intentionally horizontally scrollable container
        let parent = el.parentElement;
        let inScroller = false;
        while (parent && parent !== document.body) {
          const ox = getComputedStyle(parent).overflowX;
          if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') {
            inScroller = true;
            break;
          }
          parent = parent.parentElement;
        }
        if (inScroller) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.right > clientW + 1.5) {
          const cls = typeof el.className === 'string' && el.className.trim()
            ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
            : '';
          offenders.push({
            selector: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls}`,
            excessPx: Math.round(rect.right - clientW),
          });
        }
      }
    }
    return { clientW, scrollW, overflowPx, offenders };
  });
}

// ---------------------------------------------------------------------------
// Main runner
// ---------------------------------------------------------------------------
const startedAt = Date.now();
const server = BASE_URL_ARG ? { baseUrl: BASE_URL_ARG.replace(/\/$/, ''), stop: () => {} } : await startServer();

let browser;

const jobs = [];
for (const target of allTargets) {
  for (const theme of THEMES) {
    jobs.push({ target, theme });
  }
}

const results = [];
let totalChecks = 0;
let totalFailures = 0;

async function runJob(page, { target, theme }) {
  const url = `${server.baseUrl}${target.path}`;
  const consoleErrors = [];
  const pageErrors = [];
  const badResponses = [];

  page.removeAllListeners('console');
  page.removeAllListeners('pageerror');
  page.removeAllListeners('response');
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => pageErrors.push(String(e.message || e).slice(0, 200)));
  page.on('response', (r) => { if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url()}`); });

  // Pre-seed theme in localStorage before navigation (guard documentElement since initScript runs pre-DOM)
  await page.addInitScript((t) => {
    localStorage.setItem('cw-tokens-theme', t);
    localStorage.setItem('cw-theme-mode', t);
    localStorage.setItem('cw-theme', t);
    localStorage.setItem('cw-web-theme', t === 'light' ? '라이트' : '다크');
  }, theme);

  // Set initial viewport to first selected device and load page ONCE,
  // then resize across all devices (tests live responsive continuity + 10x faster!)
  const first = selectedDevices[0];
  await page.setViewportSize({ width: first.width, height: first.height });
  await page.goto(url, { waitUntil: 'networkidle', timeout: 20000 });
  const jobFailures = [];
  const actualTheme = await page.locator('html').getAttribute('data-theme');
  totalChecks++;
  if (actualTheme !== theme) {
    totalFailures++;
    jobFailures.push({ type: 'theme', expected: theme, actual: actualTheme });
  }

  for (let i = 0; i < selectedDevices.length; i++) {
    const dev = selectedDevices[i];
    if (i > 0) {
      await page.setViewportSize({ width: dev.width, height: dev.height });
      await page.waitForTimeout(40);
    }
    const { clientW, scrollW, overflowPx, offenders } = await inspectViewport(page);
    totalChecks++;
    if (overflowPx > 1) {
      totalFailures++;
      mkdirSync(REPORT_DIR, { recursive: true });
      const shotFile = path.join(REPORT_DIR, `fail-${target.id}-${theme}-${dev.id}.png`);
      await page.screenshot({ path: shotFile, fullPage: false }).catch(() => {});
      jobFailures.push({
        type: 'overflow',
        device: dev.id,
        viewport: `${dev.width}x${dev.height}`,
        overflowPx,
        clientW,
        scrollW,
        offenders,
        screenshot: shotFile,
      });
    }
  }

  // Foldable state continuity check (cover -> main -> cover without reload)
  const foldCover = webDevices.find((d) => d.group === 'fold' && d.id.endsWith('-cover') &&
    webDevices.some((other) => other.family === d.family && other.id.endsWith('-main')));
  const foldMain = webDevices.find((d) => d.family === foldCover?.family && d.id.endsWith('-main'));
  if (foldCover && foldMain) {
    const resize = async ({ width, height }) => {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    };
    await resize(foldCover);
    const route = page.url();
    const documentHandle = await page.evaluateHandle(() => document);
    const product = target.path.startsWith('/apps/web/dist/');
    const terminal = target.id === 'web-terminal';
    const field = page.locator(terminal ? '.terminal-command input' : 'dialog[open] input[type=search]');
    const draft = terminal ? 'git status' : 'AutoTurn';
    if (product) {
      if (!terminal) await page.locator('.app-search').click();
      await field.fill(draft);
    }
    for (const device of [foldMain, foldCover]) {
      await resize(device);
      const { overflowPx } = await inspectViewport(page);
      const sameDocument = await documentHandle.evaluate((original) => original === document).catch(() => false);
      const input = product ? await field.evaluateAll((inputs) => inputs[0]?.value) : null;
      totalChecks++;
      if (!sameDocument || page.url() !== route || overflowPx > 1 || (product && input !== draft)) {
        totalFailures++;
        jobFailures.push({ type: 'fold-continuity', device: device.id, sameDocument, overflowPx, input, route: page.url() });
      }
    }
    await documentHandle.dispose();
    if (product) await page.keyboard.press('Escape');
  }

  if (RUN_AXE) {
    await page.addScriptTag({ content: AXE_SOURCE });
    const narrow = webDevices.reduce((best, d) => d.width < best.width ? d : best);
    for (const { width, height } of [narrow, { width: 1440, height: 900 }]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
        await Promise.allSettled(document.getAnimations()
          .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime <= 1000)
          .map((a) => a.finished));
      });
      const violations = await page.evaluate(async () => {
        const r = await window.axe.run();
        return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, sample: v.nodes[0]?.target }));
      });
      totalChecks++;
      if (violations.length) {
        totalFailures++;
        jobFailures.push({ type: 'axe', width, violations });
      }
    }
  }

  if (consoleErrors.length || pageErrors.length || badResponses.length) {
    totalFailures++;
    jobFailures.push({ type: 'runtime', consoleErrors, pageErrors, badResponses });
  }

  const ok = jobFailures.length === 0;
  results.push({ target: target.id, path: target.path, theme, devicesTested: selectedDevices.length, ok, failures: jobFailures });
  const badge = ok ? 'PASS' : 'FAIL';
  console.log(`  ${badge}  ${target.id.padEnd(14)} [${theme.padEnd(5)}]  ${selectedDevices.length} viewports${ok ? '' : ` — ${jobFailures.length} issue(s)`}`);
  if (!ok) {
    for (const f of jobFailures) {
      console.log(`        -> ${JSON.stringify(f)}`);
    }
  }
}

try {
  console.log(`\nCarrot Responsive QA (${FULL_MODE ? 'FULL' : 'FAST'} mode) — ${allTargets.length} targets × ${selectedDevices.length} viewports × ${THEMES.join('/')} (concurrency=${CONCURRENCY})\n`);
  browser = await chromium.launch({ executablePath: existsSync(CHROME_PATH) ? CHROME_PATH : undefined, headless: true });
  let cursor = 0;
  const workers = Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, async () => {
    while (cursor < jobs.length) {
      const job = jobs[cursor++];
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: job.theme });
      try {
        const page = await ctx.newPage();
        page.setDefaultTimeout(8000);
        await runJob(page, job);
      } catch (error) {
        totalFailures++;
        const failure = { type: 'exception', message: error.message };
        console.error(job.target.id, job.theme, failure);
        results.push({ target: job.target.id, theme: job.theme, ok: false, failures: [failure] });
      } finally {
        await ctx.close();
      }
    }
  });
  await Promise.all(workers);
} finally {
  await browser?.close();
  server.stop();
}

const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
const summary = {
  mode: FULL_MODE ? 'full' : 'fast',
  targets: allTargets.length,
  devices: selectedDevices.length,
  themes: THEMES,
  axe: RUN_AXE,
  totalChecks,
  totalFailures,
  elapsedSec: Number(elapsedSec),
  results,
};

if (JSON_OUT) {
  mkdirSync(path.dirname(path.resolve(JSON_OUT)), { recursive: true });
  writeFileSync(path.resolve(JSON_OUT), JSON.stringify(summary, null, 2), 'utf8');
}

console.log(`\nDone in ${elapsedSec}s — checks=${totalChecks}, failures=${totalFailures}`);
if (totalFailures > 0) process.exit(1);

#!/usr/bin/env node
// Automated multi-locale (ko / en / zh-Hans) Settings layout & clipping check.
// Visits all 25 groups at 320px across all 3 locales and verifies:
//   1. Zero document horizontal overflow
//   2. Zero SegmentedControl button text clipping (scrollWidth <= clientWidth + 2)
//   3. Zero control box overflow outside its .setting-row
//   4. Zero console / page errors

import { readFileSync, existsSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

function startStatic(rootDir) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      let filePath = path.join(rootDir, urlPath);
      if (existsSync(filePath) && statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
      if (!existsSync(filePath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(readFileSync(filePath));
    });
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      resolve({ baseUrl: `http://127.0.0.1:${port}`, close: () => srv.close() });
    });
  });
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLAYGROUND_ROOT = path.resolve(__dirname, '..');
const CATALOG_PATH = path.join(
  PLAYGROUND_ROOT,
  'apps/web/src/entities/settings-catalog/generated/settings-catalog.json',
);

const require = createRequire(path.join(PLAYGROUND_ROOT, 'apps/intro/package.json'));
const { chromium } = require('playwright-core');

const catalog = JSON.parse(readFileSync(CATALOG_PATH, 'utf8'));
const allGroups = [];
for (const cat of catalog.categories) {
  for (const grp of cat.groups) {
    allGroups.push({ catId: cat.id, grpId: grp.id });
  }
}

const LOCALES = ['ko', 'en', 'zh-Hans'];
const server = await startStatic(PLAYGROUND_ROOT);
const browser = await chromium.launch({ headless: true, channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 320, height: 700 }, hasTouch: true });

const issues = [];
const consoleErrors = [];
const pageErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => pageErrors.push(e.message));

try {
  await page.goto(`${server.baseUrl}/apps/web/dist/index.html#/settings`, { waitUntil: 'networkidle' });

  for (const lang of LOCALES) {
    await page.evaluate((l) => localStorage.setItem('cw-locale', l), lang);
    await page.reload({ waitUntil: 'networkidle' });
    const activeLang = await page.evaluate(() => document.documentElement.lang);
    if (activeLang !== lang) {
      issues.push({ lang, type: 'lang-mismatch', activeLang });
    }

    for (const g of allGroups) {
      await page.evaluate(({ catId, grpId }) => {
        window.location.hash = `#/settings/${catId}?group=${encodeURIComponent(grpId)}`;
      }, g);
      await page.waitForFunction((id) => document.getElementById('group-' + id), g.grpId);

      const found = await page.evaluate(() => {
        const bad = [];
        const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        if (docOverflow > 1) bad.push({ type: 'doc-overflow', px: docOverflow });

        for (const item of document.querySelectorAll('.cw-segmented__item')) {
          if (item.scrollWidth > item.clientWidth + 2) {
            const row = item.closest('.setting-row');
            bad.push({
              type: 'seg-clip',
              setting: row?.getAttribute('data-setting'),
              text: item.textContent?.trim(),
              scrollW: Math.round(item.scrollWidth),
              clientW: Math.round(item.clientWidth),
            });
          }
        }
        for (const row of document.querySelectorAll('.setting-row')) {
          const rr = row.getBoundingClientRect();
          const ctrl = row.querySelector('.setting-row__control');
          if (ctrl) {
            const cr = ctrl.getBoundingClientRect();
            if (cr.right > rr.right + 2 || cr.left < rr.left - 2) {
              bad.push({
                type: 'ctrl-overflow',
                setting: row.getAttribute('data-setting'),
                excess: Math.round(Math.max(cr.right - rr.right, rr.left - cr.left)),
              });
            }
          }
        }
        return bad;
      });
      for (const item of found) issues.push({ lang, ...g, ...item });
    }
  }
} finally {
  await browser.close();
  server.close();
}

const totalScanned = LOCALES.length * allGroups.length;
if (issues.length > 0 || consoleErrors.length > 0 || pageErrors.length > 0) {
  console.error(`Settings i18n QA FAILED (${totalScanned} group×locale checks):`);
  if (issues.length) console.error(JSON.stringify(issues, null, 2));
  if (consoleErrors.length) console.error('consoleErrors:', consoleErrors);
  if (pageErrors.length) console.error('pageErrors:', pageErrors);
  process.exit(1);
}

console.log(`Settings i18n QA ok: ${LOCALES.join('/')} × ${allGroups.length} groups (${totalScanned} checks at 320px), 0 clipping/overflow`);

import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const site = new URL('site/', root);
const web = createRequire(new URL('apps/web/package.json', root));
const { chromium } = web('playwright-core');
const { preview } = await import(pathToFileURL(web.resolve('vite')));
const files = new Set((await readdir(site, { recursive: true })).map(name => name.replaceAll('\\', '/')));
const manifest = JSON.parse(await readFile(new URL('apps/gallery/responsive/devices.json', site), 'utf8'));
const server = process.env.SITE_URL ? null : await preview({
  configFile: false, root: fileURLToPath(root), build: { outDir: 'site' },
  base: '/preview/', appType: 'mpa', preview: { host: '127.0.0.1', port: 0, open: false },
});
const base = new URL(process.env.SITE_URL || 'http://127.0.0.1:' + server.httpServer.address().port + '/preview/');
const errors = new Set();
let browser;
try {
  // Check exact filename case even on Windows. Only HTTP(S) links within this site are local.
  let links = 0;
  for (const name of files) {
    if (!/\.(html|css)$/.test(name)) continue;
    const source = await readFile(new URL(name, site), 'utf8');
    for (const [, raw] of source.matchAll(/(?:\b(?:src|href)=["']|url\(["']?)([^"'\s)]+)/g)) {
      const url = new URL(raw, new URL(name, base));
      if (url.origin !== base.origin) continue;
      const target = decodeURIComponent(url.pathname.slice(base.pathname.length)) + (url.pathname.endsWith('/') ? 'index.html' : '');
      if (!url.pathname.startsWith(base.pathname) || !files.has(target)) errors.add(name + ' → ' + raw);
      links++;
    }
  }
  assert.deepEqual([...errors], []);
  console.log('Checked ' + links + ' local references');
  browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.add(page.url() + ' ' + error.message));
  page.on('response', response => {
    if (response.status() >= 400) errors.add(response.status() + ' ' + response.url());
  });
  page.on('request', request => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && !url.href.startsWith(base.href)) errors.add('Off-site request ' + url.href);
  });
  await page.goto(base.href);
  await page.locator('#docMain').waitFor();
  assert.equal(page.url(), new URL('apps/gallery/', base).href);
  const open = async (path, selector) => {
    await page.goto(new URL(path, base).href);
    await page.locator(selector).first().waitFor();
  };
  await open('apps/gallery/responsive/', '#target-select');
  await page.waitForFunction(() => window.__responsiveLabReady);
  for (const target of manifest.targets) {
    await page.selectOption('#target-select', target.id);
    const href = new URL(target.path.replace(/^\/+/, ''), base).href;
    assert.equal(await page.locator('#open-target').evaluate(el => el.href), href);
    await page.waitForFunction(expected => {
      const frame = document.querySelector('#preview-frame').contentDocument;
      if (frame?.readyState !== 'complete' || !frame.body?.innerText.trim()) return false;
      return new URL(expected).hash ? frame.URL === expected : frame.URL.split('#')[0] === expected;
    }, href).catch(error => {
      throw new Error(target.id + ' expected ' + href + ', frames: ' + page.frames().map(f => f.url()), { cause: error });
    });
  }
  await open('apps/gallery/compare.html', 'tbody tr a');
  console.log('Loaded ' + manifest.targets.length + ' previews, ' + await page.locator('tbody tr').count() + ' comparison rows');
  await open('apps/vision-example/', '#carrotStage');
  await page.evaluate(() => document.fonts.ready);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [route, selector] of [
    ['drive?demo=1', '.drive-workspace'], ['settings', '.settings-page'],
    ['terminal', '.terminal-command input'],
    ['system/update', '.system-task-page'], ['logs?filter=screen', '.logs-card--screen'],
    ['logs?video=seg-2&analysis=1', '.replay-side'],
  ]) await open('apps/web/dist/#/' + route, selector);
  await page.waitForFunction(() => document.querySelector('dialog video')?.readyState >= 2);
  await open('apps/intro/dist/#/intro?preview=1', 'h1');
  await open('apps/web-static/#/recovery', '.recovery-wrap');
  assert.deepEqual([...errors], []);
  console.log('Gallery and template navigation passed on ' + base.href);
} catch (error) {
  for (const message of errors) console.error(message);
  throw error;
} finally {
  await browser?.close();
  await server?.close();
}

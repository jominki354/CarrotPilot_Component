import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function archiveEntries(buffer) {
  const entries = new Map();
  let offset = 0;
  while (buffer[offset]) {
    const header = buffer.subarray(offset, offset + 512);
    const path = header.toString('ascii', 0, 100).split('\0')[0];
    const size = parseInt(header.toString('ascii', 124, 136), 8);
    assert.equal(header.toString('ascii', 257, 265), 'ustar\0' + '00');
    const checksum = header.reduce((sum, byte, i) => sum + (i >= 148 && i < 156 ? 32 : byte), 0);
    assert.equal(checksum, parseInt(header.toString('ascii', 148, 156), 8));
    offset += 512;
    entries.set(path, buffer.subarray(offset, offset + size));
    offset += Math.ceil(size / 512) * 512;
  }
  assert.equal(buffer.length - offset, 1024);
  return entries;
}

export async function verifyLogTasks(browser, base) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, locale: 'en-US', timezoneId: 'Asia/Seoul' });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const cards = page.locator('.logs-card--dashcam');
  const tools = page.locator('.logs-tools');
  const choose = async (label) => {
    await tools.locator('.cw-action-menu__trigger').press('Enter');
    await tools.getByText(label, { exact: true }).click();
  };
  const send = page.locator('dialog[open].log-send');
  const jobs = page.locator('dialog[open].log-jobs');
  const close = async (dialog) => {
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  };

  try {
    await page.goto(new URL('#/logs', base).href);
    await cards.first().waitFor();
    const newest = await cards.first().getAttribute('data-record');
    assert.equal(await cards.count(), 6);
    await page.locator('.logs-load-more').scrollIntoViewIfNeeded();
    await cards.nth(11).waitFor();
    assert.equal(await cards.count(), 12);
    await choose('Oldest first');
    await page.waitForURL('**/#/logs?sort=oldest');
    assert.notEqual(await cards.first().getAttribute('data-record'), newest);
    await choose('Send latest 10 segments');
    await send.locator('.cw-radio').last().click();
    assert.equal(await send.locator('.log-send__summary').innerText(), 'Segments: 10 · Files: 40');
    await send.locator('summary').click();
    const folders = await send.locator('li bdi').allInnerTexts();
    assert.equal(new Set(folders).size, 10);
    assert.ok(folders.every((folder) => folder.startsWith(newest)));
    await send.locator('.cw-btn--primary').click();
    await choose('Send latest 2 segments');
    await send.locator('.cw-btn--primary').click();
    await choose('Transfers');
    await jobs.locator('[data-phase="queued"]').first().waitFor();
    const first = jobs.locator('.log-job').last();
    await jobs.locator('[data-phase="uploading"]').waitFor();
    await first.getByText('Cancel transfer').click();
    await first.locator('h3').getByText('Canceled').waitFor();
    await page.evaluate(() => { window.__CW_WEB_MOCK__ = { failLogs: true }; });
    const latest = jobs.locator('.log-job').first();
    await latest.locator('[role="alert"]').waitFor();
    await page.evaluate(() => { window.__CW_WEB_MOCK__ = {}; });
    // Retry by keyboard even while the native dialog is resizing to show the error.
    await jobs.locator('.log-job[data-status="failed"] button').press('Enter');
    await jobs.locator('.log-job[data-status="running"]').waitFor();
    await jobs.locator('.log-job[data-phase="complete"]').waitFor();
    assert.match(await latest.innerText(), /2 of 2 segments completed/);
    assert.match(await latest.innerText(), /100%/);
    await close(jobs);
    await choose('Newest first');
    await page.waitForURL('**/#/logs');
    const rows = cards.first().locator('.logs-segment-tile');
    const original = await rows.first().getAttribute('data-segment');
    const last = await rows.last().getAttribute('data-segment');
    await choose('Newest segment first');
    assert.equal(await rows.first().getAttribute('data-segment'), last);
    await choose('Newest segment first');
    assert.equal(await rows.first().getAttribute('data-segment'), original);
    await rows.first().locator('.logs-segment-play').click();
    const player = page.locator('dialog[open].log-player');
    await player.waitFor();
    await close(player);
    await page.reload();
    await rows.first().locator('.logs-recent').waitFor();
    await choose('Transfers');
    await jobs.locator('[data-status="done"]').waitFor();
    assert.equal(await jobs.locator('.log-job').count(), 2);
    await close(jobs);
    const selected = [0, 2];
    const expected = [];
    for (const index of selected) {
      const row = rows.nth(index);
      expected.push(await row.getAttribute('data-segment') + '/fcamera.sample.mp4');
      await row.locator('.cw-checkbox').click();
    }
    await cards.first().locator('.logs-selection__download').click();
    const dialog = page.locator('dialog[open].log-download');
    await page.setViewportSize({ width: 320, height: 560 });
    const summary = dialog.locator('.log-download__summary');
    assert.equal(await summary.innerText(), 'Segments: 2 · Files: 4');
    assert.equal(await dialog.locator('input:not([type=checkbox]), details').count(), 0);
    assert.equal(await dialog.getByRole('checkbox', { checked: true }).count(), 3);
    const save = dialog.getByRole('button', { name: 'Download', exact: true });
    const toggle = name => dialog.getByRole('checkbox', { name, exact: true }).press('Space');
    await toggle('Front camera');
    await toggle('Full log');
    assert.ok(await save.isDisabled(), 'Missing wide video cannot produce a download');
    await toggle('Wide camera');
    assert.ok(await save.isDisabled(), 'No file types selected');
    await toggle('Full log');
    assert.equal(await summary.innerText(), 'Segments: 2 · Files: 2');
    await close(dialog);
    await cards.first().locator('.logs-selection__download:focus').waitFor();
    assert.equal(await rows.locator('input:checked').count(), selected.length);
    await cards.first().locator('.logs-selection__download').click();
    assert.equal(await dialog.getByRole('checkbox', { checked: true }).count(), 3);
    const footer = dialog.locator('.cw-dialog__foot');
    assert.ok(await footer.getByRole('button', { name: 'Cancel' }).isVisible());
    assert.ok(await footer.evaluate(el => el.getBoundingClientRect().bottom <= window.innerHeight + 1
      && el.scrollWidth <= el.clientWidth + 1));
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      footer.getByRole('button', { name: 'Download', exact: true }).click(),
    ]);
    assert.match(download.suggestedFilename(), /\.tar$/);
    const entries = archiveEntries(readFileSync(await download.path()));
    const logNames = expected.map(name => name.replace('fcamera.sample.mp4', 'rlog.sample.json'));
    const names = [...expected, ...logNames].sort();
    const manifest = JSON.parse(entries.get('manifest.json').toString());
    assert.deepEqual(manifest.files.map(file => file.path).sort(), names);
    assert.deepEqual([...entries.keys()].sort(), [...names, 'manifest.json'].sort());
    for (const name of expected) assert.equal(entries.get(name).toString('ascii', 4, 8), 'ftyp');
    for (const name of logNames) assert.equal(JSON.parse(entries.get(name).toString()).kind, 'rlog');
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';

export async function verifyBackup(browser, base) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 320, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const open = id => page.locator('[data-backup="' + id + '"] button').click();
  const dialog = page.locator('dialog[open]:has(.system-backup)');
  const button = name => dialog.getByRole('button', { name, exact: true });
  const close = async () => {
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
  };
  const input = dialog.locator('input[type=file]');
  const save = async click => {
    const [download] = await Promise.all([page.waitForEvent('download'),click()]);
    return readFile(await download.path());
  };
  const legacy = (version, data) => {
    const bytes = deflateSync(JSON.stringify(data));
    const checksum = createHash('sha256').update(bytes).digest('hex').slice(0,version === 1 ? 16 : 12);
    return 'CQR' + version + '.' + bytes.toString('base64url') + '.' + checksum;
  };
  try {
    await page.goto(base + '#/system/backup');
    const snapshot = JSON.parse(await save(() => open('backup-file')));
    assert.ok(Object.keys(snapshot).length > 100);
    assert.ok(!('DriverMonitoringEnabled' in snapshot) && !('ModelVSignalDecel' in snapshot));
    for (const action of ['copy-values','view-values']) {
      await open(action);
      assert.deepEqual(JSON.parse(await dialog.locator('textarea').inputValue()),snapshot);
      await close();
    }
    await open('qr-backup');
    const png = await save(() => button('Save PNG').click());
    const payload = await dialog.locator('textarea').inputValue();
    assert.match(payload,/^CQR4:/);
    await close();
    await open('qr-restore');
    await dialog.locator('textarea').fill(payload.slice(0,-1)+'X');
    await button('Preview changes').click();
    await dialog.getByText(/QR data is damaged/).waitFor();
    await input.setInputFiles({ name:'settings.png', mimeType:'image/png', buffer:png });
    await dialog.getByText(/0 changed .* 0 skipped/).waitFor();
    await close();

    for (const old of [
      legacy(1,{type:'params_backup',version:1,values:{NNFF:snapshot.NNFF}}),
      legacy(2,[2,[[createHash('sha256').update('NNFF').digest().subarray(0,3).toString('base64url'),snapshot.NNFF]]]),
    ]) {
      await open('qr-restore');
      await dialog.locator('textarea').fill(old);
      await button('Preview changes').click();
      await dialog.getByText(/1 unchanged/).waitFor();
      await close();
    }
    await open('restore-file');
    await input.setInputFiles({ name:'bad.json', mimeType:'application/json', buffer:Buffer.from('{') });
    await dialog.getByText(/Choose a valid JSON/).waitFor();
    const values = { NNFF:1-snapshot.NNFF, UseHiPass:1-snapshot.UseHiPass, DriverMonitoringEnabled:1, Unknown:3, ManualTurnIndicator:99 };
    await input.setInputFiles({name:'restore.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({values}))});
    await dialog.getByText(/2 changed .* 3 skipped/).waitFor();
    await dialog.locator('label').filter({hasText:'UseHiPass'}).click();
    await button('Review 1 selected').click();
    const review = dialog.locator('.system-backup strong:focus');
    await review.waitFor();
    assert.equal(await review.innerText(), 'Review 1 selected');
    assert.equal(await dialog.locator('.system-backup').getByText(/UseHiPass/).count(), 0);
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    await button('Restore 1 selected').click();
    await dialog.getByText(/1 restored .* 0 failed/).waitFor();
    await close();
    await page.reload();
    const restored = JSON.parse(await save(() => open('backup-file')));
    assert.deepEqual(restored,{...snapshot, NNFF:values.NNFF});
    assert.deepEqual(errors,[]);
  } finally {
    await page.close();
  }
}

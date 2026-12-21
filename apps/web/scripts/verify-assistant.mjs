import assert from 'node:assert/strict';

export async function verifyAssistant(browser, base) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 320, height: 720 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const field = (role, name) => page.getByRole(role, { name, exact: true });
  const click = (name) => field('button', name).click();
  const select = async (name, value) => {
    await field('combobox', name).click();
    await field('option', value).click();
  };
  const run = async (text) => {
    await click('Test command');
    await page.locator('.as-result').filter({ hasText: text }).waitFor();
  };
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const setting = 'Read and change settings';
  const command = 'Sample command';
  const state = 'Simulated device state';
  try {
    await page.goto(base + '#/system/diagnostics/assistant');
    await field('heading', 'CarrotAssist').waitFor();
    await run('Search result');
    await select(command, 'Set acceleration setting zero to 240');
    await run('device permission');
    await field('switch', setting).click();
    await run('240');
    await select('Command source', 'ChatGPT');
    await run('Connect ChatGPT first');
    await click('Create demo code');
    await fits();
    await click('Connect for navigation only');
    await run('Reconnect');
    await click('Create demo code');
    await field('switch', 'ChatGPT · ' + setting).click();
    await click('Simulate approval');
    await select(command, 'Read acceleration setting zero');
    await run('240');
    await click('Create demo code');
    await click('Simulate code expiry');
    await page.getByText('Code expired.', { exact: false }).waitFor();
    await run('240');
    await click('Disconnect');
    await page.locator('dialog[open] .cw-btn--danger').click();
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
    assert.equal(await field('switch', setting).getAttribute('aria-checked'), 'false');
    await select('Command source', 'Direct phone command');
    await field('switch', 'Lane changes and set speed').click();
    await select(command, 'Set speed to 90 km/h');
    await run('Moving');
    await select(state, 'Moving · engaged');
    await run('90 km/h');
    assert.ok(await field('switch', 'Tools and maintenance').isDisabled());
    await select(state, 'Parked · disengaged');
    await field('switch', 'Tools and maintenance').click();
    await select(command, 'Upload diagnostics');
    await click('Test command');
    await page.locator('dialog[open] .cw-btn--danger').click();
    await page.locator('.as-result').filter({ hasText: 'No files sent' }).waitFor();
    await fits();
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

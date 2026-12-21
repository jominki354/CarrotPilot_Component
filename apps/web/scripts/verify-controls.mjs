import assert from 'node:assert/strict';

export async function verifyControls(browser, base) {
  const page = await browser.newPage({ locale: 'ko-KR', colorScheme: 'light', reducedMotion: 'reduce' });
  page.setDefaultTimeout(6000);
  try {
    await page.addInitScript(() => {
      localStorage.setItem('cw-theme', 'dark');
      localStorage.setItem('cw-theme-mode', 'system');
    });
    await page.goto(`${base}#/settings`);
    await page.locator('.settings-cat-link', { hasText: '공통 ATC' }).click();
    const field = page.locator('[data-setting="AutoTurnControlSpeedTurn"] .cw-number-field__value');
    const before = await field.innerText();
    const saved = () => page.evaluate(() => localStorage.getItem('cw-web-settings-v1'));
    const initial = await saved();
    assert.equal(await field.getAttribute('aria-haspopup'), 'dialog');
    await field.press('Enter');
    const input = page.locator('.cw-number-modal input');
    await page.locator('.cw-number-modal input:focus').waitFor();
    const apply = page.locator('dialog[open] .cw-btn--primary');
    for (const draft of ['', '   ', '0x10', '1.2.3']) {
      await input.fill(draft);
      await apply.click();
      await page.locator('.cw-number-modal [role=alert]').waitFor();
      assert.equal(await input.getAttribute('aria-invalid'), 'true');
      assert.ok(await input.evaluate((element) => element === document.activeElement));
      assert.equal(await saved(), initial);
    }
    await page.keyboard.press('Escape');
    await input.waitFor({ state: 'hidden' });
    assert.equal(await field.innerText(), before);
    assert.ok(await field.evaluate((element) => element === document.activeElement));

    await page.locator('[data-setting="AutoTurnControlSpeedTurn"] .setting-row__main').click();
    const dialog = page.locator('dialog[open]');
    const tabs = dialog.getByRole('tab');
    const panels = dialog.locator('.cw-tab-panels');
    await tabs.first().press('ArrowRight');
    await dialog.locator('[role=tab][aria-selected=true]:focus').waitFor();
    assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true');
    assert.ok(await panels.evaluate((stage) =>
      !stage.style.height && !stage.dataset.switched && !stage.getAnimations().length,
    ));
    await page.keyboard.press('Tab');
    await dialog.locator('[role=tabpanel]:focus').waitFor();

    // A height transition must finish naturally, even when longer than the entrance.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await panels.evaluate(async (stage) => {
      // Start from a rendered panel after switching the OS motion preference.
      await document.fonts.ready;
      await new Promise((resolve) => {
        const observer = new ResizeObserver(() => {
          observer.disconnect();
          resolve();
        });
        observer.observe(stage);
      });
      for (const name of ['transitionend', 'transitioncancel']) {
        stage.addEventListener(name, (event) => {
          if (event.target === stage && event.propertyName === 'height') stage.dataset.outcome = name;
        });
      }
    });
    await tabs.nth(1).press('End');
    await dialog.locator('.cw-tab-panels[data-outcome]').waitFor();
    assert.equal(await panels.getAttribute('data-outcome'), 'transitionend');
    await dialog.locator('.cw-tab-panels:not([data-switched])').waitFor();
    assert.equal(await panels.evaluate((stage) => stage.style.height), '');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    const theme = () => page.locator('html').getAttribute('data-theme');
    assert.equal(await theme(), 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.locator('html[data-theme=dark]').waitFor();
    await page.setViewportSize({ width: 844, height: 390 });
    await page.locator('.app-rail__link').first().waitFor();
    await page.waitForFunction(() => {
      const links = [...document.querySelectorAll('.app-rail__link')];
      return links.length && links.every((link) => {
        const rect = link.getBoundingClientRect();
        return rect.height > 0 && rect.top >= 0 && rect.bottom <= window.innerHeight + 1;
      });
    });

    // A system close request without a key event dismisses only the top layer.
    await page.goto(`${base}#/drive`);
    const handle = page.locator('.drive-dock-handle');
    if (await handle.getAttribute('aria-expanded') === 'false') await handle.click();
    await page.locator('.drive-dock__btn--layout').click();
    const combo = dialog.getByRole('combobox').first();
    const longLabel = await combo.evaluate(el => {
      const last = el.nextElementSibling.querySelector('[role=option]:last-child .cw-select__option-label');
      const original = last.textContent;
      last.textContent = original.repeat(50);
      return original;
    });
    await combo.press('ArrowDown');
    const choices = dialog.getByRole('listbox');
    await choices.waitFor();
    await combo.press('End');
    assert.ok(await choices.evaluate(list => {
      const label = list.querySelector('[role=option]:last-child .cw-select__option-label');
      return list.scrollWidth <= list.clientWidth + 1 && label.scrollWidth <= label.clientWidth + 1 &&
        label.clientHeight > parseFloat(getComputedStyle(label).lineHeight) &&
        label.scrollHeight <= label.clientHeight + 1 && label.parentElement.scrollHeight <= label.parentElement.clientHeight + 1;
    }), 'Long options wrap inside their rows at the viewport limit');
    await choices.locator('[role=option]:last-child .cw-select__option-label').evaluate((el, text) => { el.textContent = text; }, longLabel);
    await dialog.evaluate((el) => el.requestClose());
    await dialog.locator('[role="combobox"][aria-expanded="false"]:focus').waitFor();
    assert.equal(await dialog.getByRole('listbox').count(), 0);
    await dialog.evaluate((el) => el.requestClose());
    await dialog.waitFor({ state: 'hidden' });

    await page.setViewportSize({ width: 640, height: 280 });
    await page.goto(`${base}#/system/device`);
    await page.locator('.device-panel').getByRole('combobox').first().click();
    const menu = page.getByRole('listbox');
    assert.ok(await menu.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return rect.height > 0 && rect.top >= 0 && rect.bottom <= window.innerHeight;
    }));
    await page.keyboard.press('End');
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
  } finally {
    await page.close();
  }
}

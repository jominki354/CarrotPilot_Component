import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { startServer } from '../../../scripts/preview-server.mjs';
import { verifyControls } from './verify-controls.mjs';
import { verifyConnections } from './verify-connection-regressions.mjs';
import { verifyDriveRegressions } from './verify-drive-regressions.mjs';
import { verifyLogsRegressions } from './verify-logs-regressions.mjs';
import { verifySettingsRegressions } from './verify-settings-regressions.mjs';
import { verifySystemRegressions } from './verify-system-regressions.mjs';
import { verifyShellNavigation } from './verify-shell-navigation.mjs';

import { verifyAssistant } from './verify-assistant.mjs';
import { verifyBackup } from './verify-backup.mjs';
import { verifyDiagnosticDepth } from './verify-diagnostic-depth.mjs';
import { verifyDriveFullscreen } from './verify-drive-fullscreen.mjs';
import { verifyLiveDrive } from './verify-live-drive.mjs';
import { verifyLoading } from './verify-loading.mjs';
import { verifyLogTasks } from './verify-log-tasks.mjs';
import { verifyMaintenance } from './verify-maintenance.mjs';
import { verifyModels } from './verify-models.mjs';
import { verifyNotifications } from './verify-notifications.mjs';
import { verifyPreferences } from './verify-preferences.mjs';
import { verifyReplayDepth } from './verify-replay-depth.mjs';
import { verifySettingDepth } from './verify-setting-depth.mjs';
import { verifySupport } from './verify-support.mjs';
import { verifyVehicle } from './verify-vehicle.mjs';

async function verifyResponsiveLab(browser, base) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(8000);
  try {
    await page.goto(new URL('/apps/gallery/responsive/?target=web', base).href);
    const frame = page.frameLocator('#preview-frame');
    const result = page.locator('#overflow-result');
    await frame.locator('.drive-workspace').waitFor();
    await page.locator('#custom-w').fill('844');
    await page.locator('#custom-h').fill('390');
    await page.locator('#custom-h').press('Enter');
    await result.filter({ hasText: '844px' }).waitFor();
    assert.ok(await result.evaluate((el) => el.classList.contains('is-ok')));
    await page.locator('#target-select').selectOption('web-logs');
    await frame.locator('.logs-card').first().waitFor();
    await result.filter({ hasText: '844px' }).waitFor();
    assert.ok(await result.evaluate((el) => el.classList.contains('is-ok')));
  } finally {
    await page.close();
  }
}

const server = process.env.WEB_URL ? null : await startServer();
const base = process.env.WEB_URL || `${server.baseUrl}/apps/web/dist/`;
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const suites = [verifyControls, verifySettingsRegressions, verifyDriveRegressions, verifyLogsRegressions, verifySystemRegressions, verifyShellNavigation, verifyConnections, verifyResponsiveLab,
    verifyAssistant, verifyBackup, verifyDiagnosticDepth, verifyDriveFullscreen, verifyLiveDrive, verifyLoading, verifyLogTasks, verifyMaintenance,
    verifyModels, verifyNotifications, verifyPreferences, verifyReplayDepth, verifySettingDepth, verifySupport, verifyVehicle,
  ];
  const queue = suites.filter((suite) => !process.env.WEB_SUITE || suite.name.match(process.env.WEB_SUITE));
  if (!queue.length) throw new Error('No matching suite');
  // Avoid throttling video and short progress animations with too many tabs.
  async function worker() {
    for (let suite = queue.shift(); suite; suite = queue.shift()) {
      try {
        await suite(browser, base);
        console.log('PASS', suite.name);
      } catch (error) {
        console.error('FAIL', suite.name, error);
        process.exitCode = 1;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(queue.length, 4) }, worker));
} finally {
  await browser?.close();
  server?.stop();
}

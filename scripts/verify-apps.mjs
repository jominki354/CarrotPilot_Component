import { spawn } from 'node:child_process';
import { startServer } from './preview-server.mjs';

// Build first. Both production previews are served from the same local origin,
// with isolated browser contexts and test data in each verification process.
const server = await startServer();
try {
  const apps = ['web', 'intro'];
  const results = await Promise.allSettled(apps.map((app) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/verify.mjs'], {
      cwd: new URL('../apps/' + app + '/', import.meta.url),
      env: { ...process.env, [app.toUpperCase() + '_URL']: server.baseUrl + '/apps/' + app + '/dist/' },
      stdio: 'inherit', windowsHide: true,
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(app + ' verification failed (' + (signal || code) + ')'));
    });
  })));
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error(result.reason);
      process.exitCode = 1;
    }
  }
} finally {
  server.stop();
}

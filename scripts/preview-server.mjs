import { fork } from 'node:child_process';

/** Each check owns a loopback-only preview. Port 0 lets the OS reserve a free port. */
export async function startServer() {
  const child = fork(new URL('./serve.mjs', import.meta.url), [], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0' },
    execArgv: [],
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    windowsHide: true,
  });
  const stop = () => child.kill();
  let timer;
  try {
    const port = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Preview startup timed out')), 8000);
      child.once('message', (message) => resolve(message.port));
      child.once('error', reject);
      child.once('exit', (code) => reject(new Error(`Preview exited (${code})`)));
    });
    return { baseUrl: `http://127.0.0.1:${port}`, stop };
  } catch (error) {
    stop();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

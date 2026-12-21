#!/usr/bin/env node
// Zero-dependency auto-watcher for Carrot Responsive QA.
// Watches apps/ and packages/ on Windows/macOS/Linux and automatically runs check-responsive.mjs
// whenever UI/token/doc files change (with smart target scoping + 1.2s debounce).
//
// Usage:
//   npm run watch:responsive                 # Run once on startup, then auto-run on file changes
//   node scripts/watch-responsive.mjs --axe  # Include axe-core WCAG scan on every auto-run

import { spawn } from 'node:child_process';
import { readFileSync, watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLAYGROUND_ROOT = path.resolve(__dirname, '..');
const CHECK_SCRIPT = path.join(__dirname, 'check-responsive.mjs');
const REPORT_JSON = path.join(PLAYGROUND_ROOT, '.reports', 'responsive', 'latest.json');
const EXTRA_ARGS = process.argv.slice(2);

const WATCH_EXTS = new Set(['.html', '.css', '.js', '.mjs', '.ts', '.tsx', '.json']);
const IGNORE_SEGMENTS = ['node_modules', '.reports', '.git', 'dist', '.vite'];
const DEVICES = path.join(PLAYGROUND_ROOT, 'apps/gallery/responsive/devices.json');

function shouldIgnore(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  if (IGNORE_SEGMENTS.some((seg) => norm.split('/').includes(seg))) return true;
  // Documentation pages and the catalog are written by build-docs. The
  // catalog is also an input, so ignore only the generator's own last output.
  if (/^apps\/gallery\/(?:index\.html|resources\.html|(?:templates|components|foundations)\/.*\.html)$/.test(norm)) return true;
  if (!WATCH_EXTS.has(path.extname(norm).toLowerCase())) return true;
  return false;
}

// Derive target IDs from their actual preview paths, including future Web routes.
function affectedTargets(changes) {
  const { targets } = JSON.parse(readFileSync(DEVICES, 'utf8'));
  if (!changes.length || changes.some((file) =>
    !/^apps\/(web|intro|web-static|gallery)\//.test(file) || /(?:site-chrome\.css|tool-chrome\.js)$/.test(file)
  )) return targets;
  const roots = changes.map((file) => '/' + file.split('/').slice(0, 2).join('/') + '/');
  return targets.filter((target) => roots.some((root) => target.path.startsWith(root)));
}

function run(args, cwd = PLAYGROUND_ROOT) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { stdio: 'inherit', cwd, windowsHide: true });
    child.on('error', reject);
    child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(args[0] + ' failed (' + code + ')')));
  });
}

async function buildApp(app) {
  const dir = path.join(PLAYGROUND_ROOT, 'apps', app);
  if (process.env.npm_execpath) return run([process.env.npm_execpath, 'run', 'build'], dir);
  // Running the watcher directly under node has no npm launcher in the environment.
  await run(['node_modules/typescript/bin/tsc', '--noEmit'], dir);
  await run(['node_modules/vite/bin/vite.js', 'build'], dir);
}

const catalogPath = path.join(PLAYGROUND_ROOT, 'apps/gallery/catalog.html');
let builtCatalog;
async function refresh(changes, targets) {
  const includesApp = (app) => targets.some((t) => t.path.startsWith('/apps/' + app + '/'));
  if (!changes.length || changes.some((file) => file.startsWith('packages/tokens/'))) {
    await run(['packages/tokens/build.mjs']);
    await run(['packages/tokens/check.mjs']);
  }
  if (includesApp('web') || includesApp('intro')) await run(['apps/web/scripts/check-boundaries.mjs']);
  if (includesApp('web')) await buildApp('web');
  if (includesApp('intro')) await buildApp('intro');
  if (includesApp('gallery')) {
    await run(['apps/gallery/build-docs.mjs']);
    builtCatalog = readFileSync(catalogPath, 'utf8');
  }
  await run(['scripts/build-site.mjs']);
}

let running = false;
let pendingFiles = new Set();
let debounceTimer = null;

function now() {
  return new Date().toTimeString().slice(0, 8);
}

async function runCheck(changedFiles) {
  if (running) {
    for (const f of changedFiles) pendingFiles.add(f);
    return;
  }
  running = true;
  try {
    const changes = changedFiles.map((f) => f.replaceAll('\\', '/')).filter((f) =>
      f !== 'apps/gallery/catalog.html' || readFileSync(catalogPath, 'utf8') !== builtCatalog);
    if (changedFiles.length && !changes.length) return;
    const explicit = EXTRA_ARGS.some((arg) => arg.startsWith('--target=') || arg.startsWith('--app='));
    const targets = affectedTargets(explicit ? [] : changes);
    const ids = targets.map((t) => t.id).join(',');
    console.log('[' + now() + '] Rebuilding previews for ' + ids);
    await refresh(changes, targets);
    const args = [CHECK_SCRIPT, '--json=' + REPORT_JSON, ...EXTRA_ARGS];
    if (!explicit) args.push('--target=' + ids);
    await run(args);
    console.log('[' + now() + '] Responsive checks passed.');
  } catch (error) {
    console.error('[' + now() + '] Verification failed:', error.message);
  } finally {
    running = false;
    if (pendingFiles.size > 0) {
      clearTimeout(debounceTimer);
      const next = [...pendingFiles];
      pendingFiles.clear();
      void runCheck(next);
    }
  }
}

function schedule(relPath) {
  pendingFiles.add(relPath);
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    const batch = [...pendingFiles];
    pendingFiles.clear();
    runCheck(batch);
  }, 1200);
}

console.log(`[${now()}] Watching {apps,packages} for UI changes (Ctrl+C to stop)...`);
for (const dir of ['apps', 'packages']) {
  const fullDir = path.join(PLAYGROUND_ROOT, dir);
  watch(fullDir, { recursive: true }, (_event, filename) => {
    if (!filename) return;
    const rel = path.join(dir, String(filename));
    if (shouldIgnore(rel)) return;
    schedule(rel);
  });
}

// Initial baseline run on startup
runCheck([]);

#!/usr/bin/env node
// Serve the staged public gallery only.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site');
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.ttf': 'font/ttf',
  '.md': 'text/plain; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

async function serveFile(req, res, file) {
  const info = await stat(file);
  if (!info.isFile()) return false;
  const data = await readFile(file);
  const type = mime[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  const headers = {
    'content-type': type,
    'content-length': data.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  };
  // A media element needs byte ranges to seek in the local recording fixtures.
  if (type === 'video/mp4') {
    headers['accept-ranges'] = 'bytes';
    const range = req.method === 'GET' && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, data.length - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
      if (start > end || start >= data.length) {
        res.writeHead(416, { 'content-range': 'bytes */' + data.length });
        res.end();
        return true;
      }
      res.writeHead(206, {
        ...headers,
        'content-length': end - start + 1,
        'content-range': `bytes ${start}-${end}/${data.length}`,
      });
      res.end(data.subarray(start, end + 1));
      return true;
    }
  }
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : data);
  return true;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${host}:${port}`);
    let rel = decodeURIComponent(url.pathname);
    if (!rel.startsWith('/')) rel = `/${rel}`;


    const target = path.resolve(root, `.${rel}`);
    if (target !== root && !target.startsWith(root + path.sep)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    let info;
    try {
      info = await stat(target);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    if (info.isDirectory()) {
      if (!rel.endsWith('/')) {
        res.writeHead(302, { location: `${rel}/` });
        res.end();
        return;
      }
      if (await serveFile(req, res, path.join(target, 'index.html'))) return;
    } else if (await serveFile(req, res, target)) {
      return;
    }

    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  } catch {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Bad request');
  }
});

server.listen(port, host, () => {
  const displayHost = host === '0.0.0.0' ? '127.0.0.1' : host;
  const boundPort = server.address().port;
  process.send?.({ port: boundPort });
  console.log(`CarrotPilot Gallery: http://${displayHost}:${boundPort}/apps/gallery/  ·  /apps/web/dist/  ·  /apps/web-static/`);
  if (host === '0.0.0.0') console.log('LAN sharing enabled: open http://<this-PC-LAN-IP>:' + boundPort + '/apps/web/dist/ on your device.');
});
if (process.send) process.once('disconnect', () => server.close());

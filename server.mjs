// Крошечный локальный сервер без зависимостей. Нужен только Node.js.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { exec } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./public', import.meta.url));
const lan = process.argv.includes('--lan');
const host = lan ? '0.0.0.0' : '127.0.0.1';
let port = Number(process.env.PORT) || 5173;

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wav': 'audio/wav', '.txt': 'text/plain; charset=utf-8',
};

const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = join(root, path.endsWith('/') ? `${path}index.html` : path);
    if (!file.startsWith(root + sep)) throw new Error('outside');
    const info = await stat(file);
    if (!info.isFile()) throw new Error('not a file');
    res.writeHead(200, {
      'Content-Type': types[extname(file)] || 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': /\.(wasm|woff2)$/.test(file) ? 'max-age=86400' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).on('error', () => res.destroy()).pipe(res);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' && !process.env.PORT && port < 5190) server.listen(++port, host);
  else { console.error(e.message); process.exit(1); }
});
server.on('listening', () => {
  const url = `http://localhost:${port}`;
  console.log(`\n  Chess assistant: ${url}`);
  if (lan) {
    for (const i of Object.values(networkInterfaces()).flat()) {
      if (i.family === 'IPv4' && !i.internal) console.log(`  From a phone on the same network: http://${i.address}:${port}`);
    }
  }
  console.log('  To stop, close this window or press Ctrl+C.\n');
  if (process.argv.includes('--open')) {
    exec({ win32: `start "" ${url}`, darwin: `open ${url}` }[process.platform] || `xdg-open ${url}`);
  }
});
server.listen(port, host);

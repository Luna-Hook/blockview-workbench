// Serve only the freshly checked browser files, on the local loopback device.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { publicFiles } from './files.mjs';

const root = new URL('../dist/', import.meta.url);
const types = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};
const publicPaths = new Map(publicFiles.map((name) => ['/' + name, readFileSync(new URL(name, root))]));
const port = Number(process.env.PORT || '4173');
if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw Error('Invalid PORT');
const server = createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "base-uri 'none'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "connect-src 'self' https://piston-data.mojang.com",
      "img-src 'self' data: blob:",
      "script-src 'self' 'wasm-unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "worker-src 'self'",
      "form-action 'none'",
    ].join('; '),
  );
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
  const hostname = (req.headers.host || '').split(':')[0];
  if (!['127.0.0.1', 'localhost'].includes(hostname)) return res.writeHead(400).end();
  let key = req.url.split('?')[0];
  if (key.endsWith('/')) key += 'index.html';
  if (!publicPaths.has(key)) return res.writeHead(404).end();
  const body = publicPaths.get(key);
  res.writeHead(200, { 'Content-Type': types[extname(key)], 'Content-Length': body.length });
  res.end(req.method === 'HEAD' ? undefined : body);
});
server.listen(port, '127.0.0.1', () => {
  console.log('Blockview is running at http://127.0.0.1:' + server.address().port + '/');
});

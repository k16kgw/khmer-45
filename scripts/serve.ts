/** ビルド結果を、ルートまたはサブパスで配信する確認用サーバー。例: npm run preview -- --base /khmer-45/ --port 4173 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const arg = (n: string, d: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; };
const base = arg('--base', '/'), port = Number(arg('--port', '4173')), dir = join(import.meta.dirname, '..', arg('--dir', 'dist'));
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp3': 'audio/mpeg' };
createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
  if (path === base.slice(0, -1) && base !== '/') { res.writeHead(301, { Location: base }).end(); return; }
  const rel = normalize(path.slice(base.length) || 'index.html');
  const file = join(dir, rel);
  if (!path.startsWith(base) || rel.startsWith('..') || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end('not found'); return; }
  const size = statSync(file).size, r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? ''), type = TYPES[extname(file)] ?? 'application/octet-stream';
  if (r) {
    const a = Number(r[1]), b = r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
    res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1 }); createReadStream(file, { start: a, end: b }).pipe(res); return;
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes' }); createReadStream(file).pipe(res);
}).listen(port, () => console.log(`http://localhost:${port}${base}`));

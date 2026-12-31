// خادم ثابت صغير للتجربة المحلية واختبارات المتصفح: npm run serve
// يخدم مجلد app تحت المسار /star-gps/ كما تفعل GitHub Pages.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app'), BASE = '/star-gps/';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };

/** hook(req, res, url): يعيد true إن تولى الطلب بنفسه. تستعمله اختبارات المتصفح */
export function serve(port = 0, hook = null) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (hook?.(req, res, url)) return;
    if (url.pathname === '/' || url.pathname === '/star-gps') { res.writeHead(302, { location: BASE }).end(); return; }
    let file = decodeURIComponent(url.pathname);
    if (!file.startsWith(BASE)) { res.writeHead(404).end(); return; }
    file = path.normalize(path.join(ROOT, file.slice(BASE.length) || 'index.html'));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }).end('404'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${server.address().port}${BASE}`, port: server.address().port })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) serve(Number(process.argv[2]) || 8080).then(({ url }) => console.log(url));

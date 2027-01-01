// يحفظ التطبيق كله على الجهاز عند أول فتح، ثم يخدمه من الذاكرة المحفوظة دائماً.
// كل ملف يُحفظ ببصمته SHA-256: لا يُقبل ملف ناقص أو من إصدار آخر، ولا يُنزّل من جديد ما لم يتغير.
// القائمة التالية يكتبها الأمر: npm run precache
const FILES = {/*precache*/
  'app.js': '24f5dbbef4b5c531',
  'core/astro.js': '8cabde308e2f4fbf',
  'core/camera.js': '101a4bb01197f7c4',
  'core/decode.js': 'c3d524b5bba339c9',
  'core/demo.js': 'ef650ce0209d1c7b',
  'core/detect.js': '07dc86125b95a1d7',
  'core/exif-write.js': '1ef7b23824528c87',
  'core/geo.js': '8c9008fa896b8b89',
  'core/locate.js': 'e352a38ffebd47e7',
  'core/meta.js': '32c1c024128843b0',
  'core/pipeline.js': '5b215be5a8c13a58',
  'core/skygen.js': 'fe48af77f3273a40',
  'core/solve.js': '91aaab394e0df51b',
  'core/vec.js': '6aaa79f7b0d499c0',
  'index.html': '33a83eee70aca6dc',
  'licenses.html': 'f1d6b4a88bfa5d5c',
  'manifest.webmanifest': 'a60afde3542ca9c2',
  'style.css': '6c000cb2cb063d7a',
  'ui/demo.js': 'b51065e9b23fc323',
  'ui/diag.js': '7e77e8f82d0d850a',
  'ui/gestures.js': '70daed743eae4774',
  'ui/map.js': '4625db19370de8a6',
  'ui/panel.js': '00fb9fd1b666370d',
  'ui/photo.js': '249159a922fa4677',
  'ui/session.js': 'eb32c3341cc77fd0',
  'ui/text.js': '4cdb2823ed4a1cdb',
  'ui/tilt.js': 'ba0adc21f343e488',
  'worker.js': '55a222366ac55db9',
  'data/LICENSE-d3-celestial.txt': '95e8d6c281db7021',
  'data/iraq.json': 'a27620d1f49c9adb',
  'data/sky.json': 'db170cc0bb5ac169',
  'data/world.json': '6629fea74a7e2326',
  'fonts/LICENSE.txt': '37784b44044a4ffd',
  'fonts/plex-ar-400.woff2': '1b4244b65b40e531',
  'fonts/plex-ar-500.woff2': '66dfef7fda7e5d9c',
  'fonts/plex-ar-700.woff2': '2a44540776d2bd5c',
  'fonts/plex-latin-400.woff2': '637eacdd0dcd5583',
  'fonts/plex-latin-500.woff2': '9cd282e7e02316d0',
  'fonts/plex-latin-700.woff2': '5d0e7d15ab9cf994',
  'icons/icon-180.png': '20ba6c34af0c046a',
  'icons/icon-192.png': '29d9a2878de22de4',
  'icons/icon-512.png': '2db9a70990ddfbd0',
  'icons/icon-mask-512.png': 'ae7a1c4c0f2e86db',
  'icons/icon.svg': '4d711b7b7effddb0',
  'vendor/libheif/LICENSE-libheif-js.txt': 'e3a994d82e644b03',
  'vendor/libheif/LICENSE-libheif.txt': 'fa81ce652315b013',
  'vendor/libheif/libheif-bundle.mjs': '14edb3c35672a4d5',
};
const STORE = 'samt-files', keyOf = (path) => `./__saved/${FILES[path]}/${path}`;
const total = Object.keys(FILES).length;

const say = async (m) => { for (const c of await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })) c.postMessage(m); };
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

async function save(cache, path) {
  if (await cache.match(keyOf(path))) return;
  const r = await fetch(path, { cache: 'no-cache', credentials: 'omit' });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  const body = await r.arrayBuffer(), sum = hex(await crypto.subtle.digest('SHA-256', body)).slice(0, 16);
  if (sum !== FILES[path]) throw new Error(`${path}: إصدار مختلف`);
  await cache.put(keyOf(path), new Response(body, { headers: { 'content-type': r.headers.get('content-type') || 'application/octet-stream' } }));
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(STORE), list = Object.keys(FILES);
    let done = 0;
    // أربعة ملفات معاً: أسرع من واحد، ولا تزدحم بها شبكة ضعيفة
    await Promise.all([0, 1, 2, 3].map(async () => { while (list.length) { await save(cache, list.shift()); say({ type: 'progress', done: ++done, total }); } }));
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(STORE), keep = new Set(Object.keys(FILES).map((p) => new URL(keyOf(p), self.registration.scope).href));
    for (const k of await cache.keys()) if (!keep.has(k.url)) await cache.delete(k);
    await self.clients.claim();
    say({ type: 'saved' });
  })());
});

self.addEventListener('message', (e) => { if (e.data?.type === 'now') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url), scope = new URL(self.registration.scope);
  // لا يخرج من التطبيق أي طلب إلى خادم آخر، ولا أي طلب يحمل بيانات
  if (url.origin !== scope.origin || !['GET', 'HEAD'].includes(e.request.method)) { e.respondWith(Response.error()); return; }
  if (!url.pathname.startsWith(scope.pathname)) return;
  const path = decodeURIComponent(url.pathname.slice(scope.pathname.length)) || 'index.html';
  if (!FILES[path]) return;
  e.respondWith((async () => (await (await caches.open(STORE)).match(keyOf(path))) || fetch(e.request))());
});

// فحوص التطبيق المنشور: قائمة الحفظ دون اتصال، والخصوصية، وفك HEIC بالمكتبة المضمّنة.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { at, json, record } from './helpers.js';
import { build, listFiles } from '../tools/precache.js';
import { appliedCode, heifPixels } from '../app/core/decode.js';
import { readMetadata } from '../app/core/meta.js';
import { detectStars } from '../app/core/detect.js';
import { prepareCatalog } from '../app/core/solve.js';
import { inputsOf, locate, solvePhoto } from '../app/core/pipeline.js';
import { distanceKm, loadMaps } from '../app/core/geo.js';

const own = listFiles().filter((f) => /\.(js|css|html)$/.test(f) && !f.startsWith('vendor/')).concat('sw.js');
const text = (f) => fs.readFileSync(at('app', f), 'utf8');

test('قائمة الحفظ دون اتصال تشمل كل الملفات ببصماتها الحالية', () => {
  const { files, fresh, old } = build();
  assert.equal(fresh, old, 'شغّل: npm run precache');
  for (const f of ['index.html', 'worker.js', 'data/sky.json', 'data/iraq.json', 'data/world.json', 'vendor/libheif/libheif-bundle.mjs']) assert.ok(files.includes(f), f);
});

test('كل ملف يطلبه التطبيق موجود داخله', () => {
  const all = new Set(listFiles().concat('sw.js'));
  for (const f of own) {
    const dir = f.includes('/') ? f.slice(0, f.lastIndexOf('/') + 1) : '', refs = [...text(f).matchAll(/(?:from\s+|import\(|new URL\()'(\.[^']+)'|(?:src|href)="([^"#:]+)"|url\(([^)"']+)\)/g)].map((m) => m[1] || m[2] || m[3]);
    for (const r of refs) { if (r.includes('$')) continue; const p = new URL(r, `http://x/${dir}`).pathname.slice(1) || 'index.html'; assert.ok(all.has(p), `${f} يطلب ${r}`); }
  }
});

test('لا يتصل التطبيق بأي خادم آخر، ولا يرسل بيانات', () => {
  for (const f of own) {
    const s = text(f).replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '');
    if (f !== 'licenses.html') assert.doesNotMatch(s, /https?:\/\//, `${f}: عنوان خارجي`);
    assert.doesNotMatch(s, /XMLHttpRequest|sendBeacon|WebSocket|EventSource|RTCPeerConnection|importScripts|method:\s*['"]P/, f);
    for (const m of s.matchAll(/fetch\(([^)]*)/g)) assert.match(m[1], /^(new URL\(`\.\/data\/|path, |e\.request|')/, `${f}: ${m[0]}`);
  }
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(text('index.html'))[1];
  assert.match(csp, /default-src 'self'/); assert.match(csp, /connect-src 'self'/); assert.match(csp, /form-action 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline|'unsafe-eval'|\*/);
});

test('ملفات الحساب لا تعرف شيئاً عن إحداثيات GPS', () => {
  for (const f of ['solve', 'locate', 'pipeline', 'detect', 'astro', 'camera', 'geo', 'vec']) {
    const code = text(`core/${f}.js`).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(code, /gps/i, f);
  }
});

test('صورة HEIC ببنية صور الآيفون: من بايتات الملف إلى الموقع', async () => {
  const bytes = new Uint8Array(fs.readFileSync(at('tests', 'fixtures', 'sky-baghdad.heic'))), { meta } = readMetadata(bytes), px = await heifPixels(bytes);
  assert.deepEqual([meta.width, meta.height, px.width, px.height], [4032, 3024, 3024, 4032], 'المخزن أفقي والمعروض قائم');
  const cat = prepareCatalog(json('app', 'data', 'sky.json')), maps = loadMaps(json('app', 'data', 'world.json'), json('app', 'data', 'iraq.json'));
  const applied = appliedCode(meta, px.width, px.height, true), { points } = detectStars(px.data, px.width, px.height);
  const sol = solvePhoto({ points, view: { w: px.width, h: px.height, applied }, inputs: inputsOf(meta), cat }), place = locate([{ ...sol, id: 1 }], maps), km = distanceKm(place.lat, place.lon, 33.3152, 44.3661);
  record(12, 'إضافي: ملف HEIC كامل ببنية صور الآيفون، يُفك بالمكتبة المضمّنة', 'الخطأ أقل من 3 كم مع ميل معروف', `${km.toFixed(2)} كم، ومركز النتيجة في ${place.centre.gov}`, km < 3);
  assert.ok(km < 3, `${km} كم`);
  assert.equal(place.centre.gov, 'بغداد');
});

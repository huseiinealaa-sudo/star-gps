// فحص مؤقت: يكرر خطوات الاختبار الأول حرفياً، ويغيّر شيئاً واحداً كل مرة
import { createRequire } from 'node:module';
import { serve } from '../../tools/serve.js';
import { at } from '../helpers.js';
import { DEFAULTS, makePhotos } from './photos.js';
let pw; for (const f of [at('package.json'), '/opt/node-tools/node_modules/']) { try { pw = createRequire(f)('playwright'); break; } catch { /* التالي */ } }
const name = process.argv[2] || 'chromium', { server, url } = await serve(), phone = pw.devices['iPhone 14'], GPS = { lat: 30.5085, lon: 47.7804, acc: 5 };
const A = { gps: true, wait: 800, event: true, wrap: false, fresh: true };
for (const [label, v] of [['كما في الاختبار', A], ['انتظار أطول قبل البدء', { ...A, wait: 4000 }], ['بلا GPS', { ...A, gps: false }], ['بلا حدث اختيار', { ...A, event: false }], ['مع تتبع الدوال', { ...A, wrap: true }]]) {
  const browser = await pw[name].launch();
  const ctx = await browser.newContext({ viewport: phone.viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: phone.userAgent, locale: 'ar-IQ', timezoneId: 'Asia/Baghdad', serviceWorkers: 'block' }), page = await ctx.newPage();
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  await page.evaluate(`(async (o) => { const list = await (${makePhotos})(o), dt = new DataTransfer(); list.forEach((x, i) => dt.items.add(new File([Uint8Array.from(atob(x.data), (c) => c.charCodeAt(0))], 'IMG_120' + i + '.JPG', { type: 'image/jpeg' }))); globalThis.picked = dt.files; })(${JSON.stringify({ ...DEFAULTS, count: 4, bias: [0.5, -0.4, 0], gps: v.gps ? GPS : undefined })})`);
  await page.waitForTimeout(v.wait);
  await page.evaluate((v) => {
    const t0 = performance.now(); let last = t0; globalThis.stalls = []; globalThis.calls = [];
    setInterval(() => { const n = performance.now(); stalls.push([Math.round(n - last), Math.round(last - t0)]); last = n; }, 10);
    const on = samt.my.onMessage.bind(samt.my), pl = samt.my.onPlace.bind(samt.my); samt.my.onMessage = (p, m) => { const t = performance.now(); on(p, m); calls.push([Math.round(t - t0), `${m.type}/${m.step || ''}`, Math.round(performance.now() - t)]); }; samt.my.onPlace = (p) => { const t = performance.now(); pl(p); calls.push([Math.round(t - t0), 'place', Math.round(performance.now() - t)]); };
    if (v.wrap) for (const k of ['drawImage', 'fillText', 'strokeText', 'measureText', 'fill', 'stroke', 'setTransform', 'clearRect', 'fillRect', 'save', 'restore', 'clip']) { const f = CanvasRenderingContext2D.prototype[k]; CanvasRenderingContext2D.prototype[k] = function (...a) { const t = performance.now(), r = f.apply(this, a), d = performance.now() - t; if (d > 15) calls.push([Math.round(t - t0), `ctx.${k}`, Math.round(d)]); return r; }; }
    if (v.event) { const f = document.querySelector('#file'); f.files = picked; f.dispatchEvent(new Event('change', { bubbles: true })); } else samt.my.addFiles([...picked]);
  }, v);
  await page.waitForFunction(() => samt.my.photos.length && samt.my.photos.every((p) => !p.step) && !samt.my.stale, null, { timeout: 60000 }); if (v.gps) await page.waitForSelector('.compare.gps');
  const r = await page.evaluate(() => ({ stalls: stalls.filter((x) => x[0] > 90), calls: calls.filter((x) => x[2] > 12 || /photo|preview|place/.test(x[1])) }));
  console.log(`\n#### ${label}\nالتوقفات [المدة، البداية]: ${JSON.stringify(r.stalls)}\nالأحداث [البداية، النوع، المدة]: ${JSON.stringify(r.calls)}`);
  await browser.close();
}
server.closeAllConnections(); server.close();

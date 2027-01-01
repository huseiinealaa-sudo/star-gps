// فحص مؤقت: ما الذي يوقف خيط الصفحة؟
import { createRequire } from 'node:module';
import { serve } from '../../tools/serve.js';
import { at } from '../helpers.js';
import { DEFAULTS, makePhotos } from './photos.js';
let pw; for (const f of [at('package.json'), '/opt/node-tools/node_modules/']) { try { pw = createRequire(f)('playwright'); break; } catch { /* التالي */ } }
const name = process.argv[2] || 'chromium', browser = await pw[name].launch(), { server, url } = await serve(), phone = pw.devices['iPhone 14'];
const LOC = { locale: 'ar-IQ', timezoneId: 'Asia/Baghdad' }, UA = { userAgent: phone.userAgent };
for (const [flow, dsf, extra, poll] of [['files', 2, { ...LOC, ...UA }, true], ['files', 2, { ...LOC, ...UA }, false], ['files', 2, {}, true], ['files', 2, LOC, true], ['files', 1, { ...LOC, ...UA }, true]]) {
  const ctx = await browser.newContext({ viewport: phone.viewport, deviceScaleFactor: dsf, isMobile: true, hasTouch: true, serviceWorkers: 'block', ...extra }), page = await ctx.newPage();
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  if (flow !== 'demo') await page.evaluate(`(async (o) => { globalThis.files = (await (${makePhotos})(o)).map((x, i) => new File([Uint8Array.from(atob(x.data), (c) => c.charCodeAt(0))], 'IMG_120' + i + '.JPG', { type: 'image/jpeg' })); })(${JSON.stringify({ ...DEFAULTS, count: 4, bias: [0.5, -0.4, 0] })})`);
  await page.waitForTimeout(1500);
  const watch = poll ? page.waitForFunction(() => samt.my.photos.length && samt.my.photos.every((p) => !p.step) && !samt.my.stale, null, { timeout: 60000 }) : null;
  const r = await page.evaluate(async (flow) => {
    const pause = (ms) => new Promise((r) => setTimeout(r, ms)), log = [], t0 = performance.now(), ms = (t) => Math.round(t); let last = t0, depth = 0;
    const timer = setInterval(() => { const n = performance.now(); if (n - last > 80) log.push([ms(last - t0), '=== توقف', ms(n - last)]); last = n; }, 10);
    const wrap = (o, k, tag) => { const f = o[k]; if (typeof f !== 'function') return; o[k] = function (...a) { const t = performance.now(), v = f.apply(this, a), d = performance.now() - t; if (d > 25) log.push([ms(t - t0), tag + (k === 'onMessage' ? `:${a[1]?.type}/${a[1]?.step || ''}` : ''), ms(d)]); return v; }; };
    const s = flow === 'demo' ? samt.sky : samt.my;
    for (const k of ['renderStrip', 'renderPhoto', 'renderResult', 'onMessage', 'onPlace', 'onGps', 'fitMap']) wrap(s, k, k);
    for (const [x, t] of [[s.map.api, 'map'], [s.view.api, 'photo']]) for (const k of ['draw', 'redraw', 'show', 'fit', 'paint']) wrap(x, k, `${t}.${k}`);
    wrap(samt.diag, 'update', 'diag'); for (const k of ['drawImage', 'fillText', 'fill', 'stroke', 'strokeText', 'measureText', 'clearRect', 'fillRect']) wrap(CanvasRenderingContext2D.prototype, k, `ctx.${k}`);
    wrap(HTMLCanvasElement.prototype, 'getContext', 'getContext'); wrap(Element.prototype, 'scrollIntoView', 'scrollIntoView'); wrap(Element.prototype, 'getBoundingClientRect', 'rect'); wrap(Element.prototype, 'replaceChildren', 'replaceChildren');
    const raf = requestAnimationFrame; globalThis.requestAnimationFrame = (f) => raf((x) => { const t = performance.now(); f(x); const d = performance.now() - t; if (d > 25) log.push([ms(t - t0), 'rAF', ms(d)]); });
    if (flow === 'idle') { await pause(3000); clearInterval(timer); return { log }; }
    if (flow === 'demo') { location.hash = '#sky'; samt.demo.choose({ lat: 33.3152, lon: 44.3661 }, 'بغداد'); samt.demo.run(); } else s.addFiles(files);
    for (let i = 0; i < 900 && !(s.place && !s.stale && s.photos.length === 4 && s.photos.every((p) => !p.step)); i++) await pause(50);
    await pause(700); clearInterval(timer); return { log, times: s.photos.map((p) => p.res?.times) };
  }, flow);
  console.log(`\n#### ${name} ${flow} ×${dsf} ${JSON.stringify(Object.keys(extra))} ${poll ? 'مع متابعة' : ''} ${JSON.stringify(r.times?.[0])}`); for (const l of r.log.slice(0, 40)) console.log(l.join('\t'));
  await watch?.catch(() => {}); await ctx.close();
}
await browser.close(); server.closeAllConnections(); server.close();

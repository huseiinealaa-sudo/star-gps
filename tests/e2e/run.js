// اختبار التطبيق كاملاً في متصفح حقيقي: npm run test:browser -- [--browser chromium|webkit|firefox] [--shots مجلد] [--only كلمة]
// يحتاج إلى مكتبة playwright ومتصفحاتها. ليس جزءاً من npm test كي يبقى أمر الاختبار بلا تثبيت.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { serve } from '../../tools/serve.js';
import { at } from '../helpers.js';
import { BAGHDAD, DEFAULTS, makePhotos } from './photos.js';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const name = arg('browser', 'chromium'), shots = arg('shots', null), only = arg('only', null);
function find() { for (const from of [at('package.json'), '/opt/node-tools/node_modules/', path.join(process.env.NODE_PATH || '/none', 'x')]) { try { return createRequire(from)('playwright'); } catch { /* التالي */ } } throw new Error('مكتبة playwright غير مثبتة'); }
const pw = find(), browser = await pw[name].launch();
if (shots) fs.mkdirSync(shots, { recursive: true });

const km = (a, b) => { const r = Math.PI / 180, s = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2; return 12742.02 * Math.asin(Math.sqrt(s)); };
const tests = [];
const test = (title, fn) => tests.push([title, fn]);
const ok = (v, why) => { if (!v) throw new Error(why); };

/* ───── أدوات ───── */
async function open({ clean = true } = {}) {
  const { server, url } = await serve(), phone = pw.devices['iPhone 14'];
  const ctx = await browser.newContext({ viewport: phone.viewport, deviceScaleFactor: shots ? 2 : 1, ...(name === 'firefox' ? {} : { isMobile: true }), hasTouch: true, userAgent: name === 'webkit' ? phone.userAgent : undefined, locale: 'ar-IQ', timezoneId: 'Asia/Baghdad', serviceWorkers: clean ? 'allow' : 'block' });
  const page = await ctx.newPage(), errors = [], requests = [];
  page.on('pageerror', (e) => errors.push(String(e.stack || e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  ctx.on('request', (r) => requests.push({ url: r.url(), method: r.method(), body: r.postData() }));
  await page.goto(url);
  await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  return { server, url, ctx, page, errors, requests, async close() { await ctx.close(); server.closeAllConnections?.(); server.close(); } };
}
/** لقطة. تضيف أداة الاختبار أثناءها نمطاً إلى الصفحة فيرفضه Content-Security-Policy في WebKit، وهذه الرسالة وحدها لا تُحسب خطأً */
const snap = async (t, n) => {
  if (!shots) return;
  await t.page.waitForTimeout(500); const from = t.errors.length;
  await t.page.screenshot({ path: path.join(shots, `${name}-${n}.png`), fullPage: true }); await t.page.waitForTimeout(50);
  const kept = t.errors.splice(from).filter((e) => !/^Refused to apply a stylesheet/.test(e)); t.errors.push(...kept);
};

/** يولّد الصور في الصفحة ويعيدها إلى Node كي تُرفع كما يرفعها المستخدم */
async function photos(page, options) {
  const list = await page.evaluate(makePhotos, { ...DEFAULTS, ...options });
  return list.map((x, i) => ({ up: x.up, file: { name: `IMG_${1200 + i}.JPG`, mimeType: 'image/jpeg', buffer: Buffer.from(x.data, 'base64') } }));
}
const upload = (page, files) => page.setInputFiles('#file', files);
const settled = (page, key = 'my') => page.waitForFunction((k) => samt[k].photos.length && samt[k].photos.every((p) => !p.step) && (!samt[k].stale), key, { timeout: 120000 });
const placeOf = (page, key = 'my') => page.evaluate((k) => { const p = samt[k].place; return p && { lat: p.lat, lon: p.lon, r50: p.r50, r95: p.r95, gov: p.gov[0]?.ar, p: p.gov[0]?.p, cities: p.cities.length, centre: p.centre.gov }; }, key);

/* ───── الاختبارات ───── */
test('أربع صور مدوّرة ببيانات آيفون: الموقع والمحافظة والمدن، ثم GPS للمقارنة فقط', async () => {
  const t = await open({ clean: false }), { page } = t, gps = { lat: 30.5085, lon: 47.7804, acc: 5 };            // إحداثيات البصرة عمداً: يجب ألا تجذب النتيجة
  // تُولَّد الملفات في الصفحة نفسها، كي لا يُحسب نقلها من أداة الاختبار إلى المتصفح توقفاً
  await page.evaluate(`(async (o) => {
    const list = await (${makePhotos})(o), dt = new DataTransfer(); list.forEach((x, i) => dt.items.add(new File([Uint8Array.from(atob(x.data), (c) => c.charCodeAt(0))], 'IMG_120' + i + '.JPG', { type: 'image/jpeg' }))); globalThis.picked = dt.files;
    const s = samt.my, p = s.onPlace.bind(s), g = s.onGps.bind(s); globalThis.order = []; s.onPlace = (x) => { order.push('place'); p(x); }; s.onGps = (x) => { order.push('gps'); g(x); };
  })(${JSON.stringify({ ...DEFAULTS, count: 4, bias: [0.5, -0.4, 0], gps })})`);
  await page.waitForTimeout(800);
  await page.evaluate(() => { const t0 = performance.now(); let last = t0; globalThis.stalls = []; setInterval(() => { const n = performance.now(); stalls.push([Math.round(n - last), Math.round(last - t0)]); last = n; }, 10); const f = document.querySelector('#file'); f.files = picked; f.dispatchEvent(new Event('change', { bubbles: true })); });
  await settled(page); await page.waitForSelector('.compare.gps');
  const worst = (await page.evaluate(() => stalls)).sort((a, b) => b[0] - a[0]).slice(0, 5), gap = worst[0][0], order = await page.evaluate(() => order.join());
  const p = await placeOf(page), d = km(p, BAGHDAD), body = await page.innerText('#my-session');
  ok(d < 25, `الخطأ ${d.toFixed(1)} كم`); ok(p.gov === 'بغداد', `المحافظة ${p.gov}`); ok(p.r95 < 30, `الدائرة ${p.r95}`);
  ok(/المحافظة الأرجح/.test(body) && /الثقة/.test(body) && /المدن داخل دائرة الخطأ/.test(body) && /الأقضية المحتملة/.test(body), 'أجزاء النتيجة ناقصة');
  ok(/إحداثيات GPS المكتوبة في الصورة/.test(body) && /4[45]\d كم/.test(await page.innerText('.compare.gps')), 'مقارنة GPS غائبة'); ok(order === 'place,gps', `الترتيب ${order}`);
  const report = await page.evaluate(() => samt.diag.report()); ok(!/30\.508|47\.780/.test(report), 'نص التشخيص يحوي GPS');
  await snap(t, 'result'); await page.click('nav a[href="#check"]'); await page.waitForSelector('#diag-body .step'); await snap(t, 'check');
  ok(/AccelerationVector/.test(await page.innerText('#diag-body')) && /شرط القبول/.test(await page.innerText('#diag-body')), 'شاشة التشخيص ناقصة');
  ok(gap < 250, `أطول توقفات الصفحة [المدة، البداية]: ${JSON.stringify(worst)}`);
  ok(!t.errors.length, t.errors.join('\n')); await t.close();
  return `الخطأ ${d.toFixed(1)} كم، والدائرة ${p.r95.toFixed(0)} كم، ${p.gov} بثقة ${Math.round(100 * p.p)}%، وأطول توقف للصفحة ${gap} ملّي ثانية`;
});

test('السماء التجريبية دون أي اتصال بعد أول فتح', async () => {
  const t = await open(), { page } = t;
  await page.waitForSelector('#offline[data-state="ok"]', { timeout: 60000 });
  const saved = await page.evaluate(async () => (await (await caches.open('samt-files')).keys()).length), listed = (fs.readFileSync(at('app', 'sw.js'), 'utf8').match(/^ {2}'/gm) || []).length;
  ok(saved === listed, `حُفظ ${saved} من ${listed}`);
  // يُغلق الخادم نفسه، لا الشبكة وحدها
  t.server.closeAllConnections(); await new Promise((r) => t.server.close(r)); if (name !== 'webkit') await t.ctx.setOffline(true);      // في WebKit يعطّل هذا الأمر إعادة الفتح نفسها، والخادم مغلق على كل حال
  await page.reload(); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  await page.click('nav a[href="#sky"]'); await page.fill('.search input', 'الموصل'); await page.click('.found button'); await snap(t, 'sky');
  await page.click('.demo-options .first'); await page.waitForFunction(() => samt.sky.photos.length === 4, null, { timeout: 60000 }); await settled(page, 'sky');
  const p = await placeOf(page, 'sky'); ok(p, 'لا موقع');
  const d = km(p, { lat: 36.34, lon: 43.13 }); ok(d < 60, `الخطأ ${d.toFixed(1)} كم`); ok(/اخترتَ الموصل/.test(await page.innerText('#demo-session')), 'مقارنة المكان غائبة'); await snap(t, 'demo');
  ok(!t.errors.filter((e) => !/ERR_INTERNET|ERR_CONNECTION|Failed to load|access control|update a ServiceWorker|fetching the script|NetworkError/i.test(e)).length, t.errors.join('\n')); await t.ctx.close();
  return `${saved} ملفاً محفوظاً، والخطأ ${d.toFixed(1)} كم`;
});

test('صورة بلا بيانات: إرشاد إلى «الملفات»، ثم وقت يدوي، ثم قياس الميل بالحساس وصوت', async () => {
  const t = await open({ clean: false }), { page } = t, [made] = await photos(page, { strip: true });
  // متصفح الاختبار بلا حساس، فيرفض الإذن دائماً
  await page.evaluate(() => { globalThis.DeviceMotionEvent ||= class extends Event {}; DeviceMotionEvent.requestPermission = async () => 'granted'; globalThis.played = 0; const p = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { if (!this.muted) played++; return p.call(this); }; });
  await upload(page, [made.file]); await settled(page);
  let body = await page.innerText('#my-session'); ok(/حفظ في الملفات/.test(body) && /لا تحمل الصورة وقت التقاطها/.test(body), 'الإرشاد غائب'); ok(!(await page.isVisible('.result')), 'ظهر موقع بلا بيانات'); await snap(t, 'nodata');
  await page.fill('form.time input', '2026-12-28T21:30:15'); await page.selectOption('form.time select', '180'); await page.click('form.time button[type=submit]'); await settled(page);
  body = await page.innerText('#my-session'); ok(/تعرّفت على \d+ نج/.test(body), 'لم تُعرف السماء'); ok(!(await page.isVisible('.result')), 'ظهر موقع بلا ميل'); await snap(t, 'notilt');
  await page.click('text=قِس الميل بالهاتف'); await snap(t, 'tilt');
  // يحاكي حساس هاتف ثابت بإشارة المواصفة: القراءة هي اتجاه الأعلى في محاور الهاتف. وإشارة iOS عكسها
  const u = made.up, sign = name === 'webkit' ? -9.81 : 9.81, a = { x: -u[1] * sign, y: -u[0] * sign, z: -u[2] * sign };
  await page.evaluate((v) => { setInterval(() => { const e = new Event('devicemotion'); const n = () => 0.03 * (Math.random() - 0.5); Object.defineProperty(e, 'accelerationIncludingGravity', { value: { x: v.x + n(), y: v.y + n(), z: v.z + n() } }); dispatchEvent(e); }, 16); }, a);
  await page.click('dialog .first'); await page.waitForTimeout(9000); await snap(t, 'measuring');
  await page.waitForSelector('text=انتهى القياس', { timeout: 20000 }); await page.click('dialog .first'); await settled(page);
  const p = await placeOf(page); ok(p, 'لا موقع بعد القياس'); const d = km(p, BAGHDAD); ok(d < 10, `الخطأ ${d.toFixed(1)} كم`); ok(await page.evaluate(() => played) > 0, 'لم يُشغّل الصوت'); await snap(t, 'single');
  ok(!t.errors.length, t.errors.join('\n')); await t.close();
  return `الخطأ ${d.toFixed(1)} كم`;
});

test('نقاط عشوائية: «لم أتعرّف على السماء» بلا أي موقع', async () => {
  const t = await open({ clean: false }), { page } = t, [made] = await photos(page, { dots: 40, seed: 91 });
  await upload(page, [made.file]); await settled(page);
  ok(/لم أتعرّف على السماء/.test(await page.innerText('#my-session')), 'النص غائب'); ok(!(await page.isVisible('.result')) && !(await placeOf(page)), 'ظهر موقع'); await snap(t, 'unknown');
  ok(!t.errors.length, t.errors.join('\n')); await t.close();
});

test('صورة HEIC ببنية صور الآيفون', async () => {
  const t = await open({ clean: false }), { page } = t;
  await upload(page, [at('tests', 'fixtures', 'sky-baghdad.heic')]); await settled(page);
  const p = await placeOf(page), how = await page.evaluate(() => samt.my.photos[0].res?.path || samt.my.photos[0].error); ok(p, `لا موقع (${how})`); const d = km(p, BAGHDAD); ok(d < 3, `الخطأ ${d.toFixed(1)} كم (${how})`); await snap(t, 'heic');
  ok(!t.errors.length, t.errors.join('\n')); await t.close();
  return `الخطأ ${d.toFixed(2)} كم، وطريقة الفك: ${how}`;
});

test('لا يخرج من التطبيق أي طلب أثناء معالجة الصور', async () => {
  const t = await open(), { page } = t; await page.waitForSelector('#offline[data-state="ok"]', { timeout: 60000 });
  const made = await photos(page, { count: 1, gps: { lat: 33.3, lon: 44.4 } }), from = t.requests.length;
  await upload(page, made.map((m) => m.file)); await settled(page); await page.waitForTimeout(500);
  const origin = new URL(t.url).origin, bad = t.requests.filter((r) => !/^(blob|data):/.test(r.url) && (!r.url.startsWith(origin) || r.method !== 'GET' || r.body)); ok(!bad.length, JSON.stringify(bad));
  const during = t.requests.slice(from).filter((r) => !/^(blob|data):/.test(r.url));
  // محاولة متعمدة للاتصال بخادم آخر يجب أن تُمنع
  const blocked = await page.evaluate(() => fetch('https://example.com/').then(() => false, () => true)); ok(blocked, 'لم يُمنع الاتصال الخارجي');
  await t.close();
  return `${during.length} طلب بعد اختيار الصورة`;
});

/* ───── التشغيل ───── */
let failed = 0;
const chosen = tests.filter(([t]) => !only || t.includes(only)), lines = chosen.map(() => null);
async function run(i) {
  const [title, fn] = chosen[i], t0 = Date.now();
  try { const note = await fn(); lines[i] = `✔ ${title} (${((Date.now() - t0) / 1000).toFixed(1)} ث)${note ? `\n    ${note}` : ''}`; } catch (e) { failed++; lines[i] = `✘ ${title}\n    ${String(e.stack || e).split('\n').slice(0, 12).join('\n    ')}`; }
}
// الأول يقيس توقف الصفحة، فيعمل وحده وبعد البقية: أول استعمال لمتصفح على جهاز جديد يتوقف ريثما تُقرأ مكتباته من القرص
const rest = chosen.map((_, i) => i).slice(1);
await Promise.all([0, 1, 2].map(async () => { while (rest.length) await run(rest.shift()); }));
if (chosen.length) await run(0);
console.log(lines.join('\n'));
console.log(`\n${name} ${browser.version()}: ${failed ? `فشل ${failed}` : 'نجحت كل الاختبارات'}`);
await browser.close();
process.exit(failed ? 1 : 0);

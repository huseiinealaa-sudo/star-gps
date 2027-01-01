import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { at, json, median, record } from './helpers.js';
import { scenario } from './sim.js';
import { makeRng, renderSky } from '../app/core/skygen.js';
import { detectStars } from '../app/core/detect.js';
import { prepareCatalog, solveSky } from '../app/core/solve.js';
import { focalCandidates, inputsOf, locate, overlay, solvePhoto, tiltAgrees } from '../app/core/pipeline.js';
import { accelFromUp, applyOrientation, orientedSize } from '../app/core/camera.js';
import { readMetadata, formatOffset } from '../app/core/meta.js';
import { buildTiff, insertExif } from '../app/core/exif-write.js';
import { distanceKm, loadMaps } from '../app/core/geo.js';
import { placeOf } from '../app/core/astro.js';
import { unit } from '../app/core/vec.js';

const cat = prepareCatalog(json('app/data/sky.json')), maps = loadMaps(json('app/data/world.json'), json('app/data/iraq.json'));
const BLANK = new Uint8Array(fs.readFileSync(at('tests/fixtures/pillow-be.jpg')));

// سماء بغداد مولّدة بالبكسل مرة واحدة، ثم تُلبس بيانات مختلفة
const base = scenario(4242, { lat: 33.3152, lon: 44.3661, alt: 78, az: 200, roll: 25, limit: 4.6, sigma: 2.5, falseShare: 0.1, missing: 0.08, utc: Date.UTC(2026, 11, 28, 19, 40, 0) });
const img = renderSky({ ...base, cat }), found = detectStars(img.rgba, base.W, base.H).points, accel = accelFromUp(img.truth.up);
const LOCAL = base.utc + 180 * 60000 - 1500;   // التوقيت المحلي عند بداية التعريض (+03:00، والتعريض 3 ثوانٍ)

/** ملف JPEG حقيقي البنية يحمل بيانات آيفون كاملة، مع تغييرات مطلوبة */
function file(over = {}) {
  const o = { orientation: 6, localMs: LOCAL, offset: '+03:00', exposure: 3, focal: 5.7, f35: base.f35, width: base.W, height: base.H, accel, ...over };
  return insertExif(BLANK, buildTiff(o));
}
/** يقرأ الملف كما يقرؤه التطبيق، ثم يضع أبعاد الصورة المولّدة (الملف الفارغ صغير) */
function metaOf(bytes, size = [base.W, base.H]) { const { meta, gps } = readMetadata(bytes); [meta.width, meta.height] = size; return { meta, gps }; }
/** نقاط الصورة كما يراها التطبيق بعد أن يطبق فاك الضغط الدوران رقم o */
const seenAs = (o, pts = found) => { const [w, h] = orientedSize(o, base.W, base.H); return { points: pts.map((p) => { const [x, y] = applyOrientation(o, p.x, p.y, base.W, base.H); return { ...p, x, y }; }), view: { w, h, applied: o } }; };
function run(bytes, o = 6, manual = {}) { const { meta, gps } = metaOf(bytes), inputs = inputsOf(meta, manual, () => 180); const s = solvePhoto({ ...seenAs(o), inputs, cat }); return { s, inputs, gps, place: s.ok ? locate([{ ...s, id: 1 }], maps) : null }; }

const good = run(file());

test('المسار الكامل: صورة بغداد تعطي بغداد', () => {
  assert.ok(good.s.ok); assert.deepEqual(good.inputs.missing, []);
  assert.ok(distanceKm(base.lat, base.lon, good.place.lat, good.place.lon) < 3, `${good.place.lat} ${good.place.lon}`);
  assert.deepEqual([good.place.centre.gov, good.place.centre.country, good.place.city.ar], ['بغداد', 'العراق', 'بغداد']);
  assert.ok(good.place.gov.slice(0, 3).some((g) => g.ar === 'بغداد') && good.place.gov[0].p < 0.6, 'صورة واحدة لا تكفي للجزم بالمحافظة');
  assert.ok(good.place.sunAlt < -30);
  // الاتجاهات الأربعة تصغّر الدائرة فتصير بغداد هي الأرجح
  const four = [0, 90, 180, 270].map((turn, k) => {
    const o = { ...base, alt: 89, roll: base.roll + turn, seed: base.seed + k, utc: base.utc + k * 30000 }, jd = o.utc / 86400000 + 2440587.5, im = renderSky({ ...o, jd, cat }), bytes = file({ accel: accelFromUp(im.truth.up), localMs: LOCAL + k * 30000 });
    return { ...solvePhoto({ points: detectStars(im.rgba, o.W, o.H).points, view: { w: o.W, h: o.H, applied: 1 }, inputs: inputsOf(metaOf(bytes).meta, {}, () => 180), cat }), id: k + 1 };
  });
  const p = locate(four, maps);
  assert.equal(p.photos.length, 4); assert.equal(p.gov[0].ar, 'بغداد'); assert.ok(p.gov[0].p > 0.75 && p.r95 < 25, `${p.gov[0].p} ${p.r95}`);
});

test('وسم Orientation لا يغيّر الموقع، سواء طبّقه المتصفح على البكسلات أم لم يطبقه', () => {
  for (const o of [1, 3, 6, 8]) for (const applied of new Set([1, o])) {
    const r = run(file({ orientation: o }), applied);
    assert.ok(r.s.ok, `${o}/${applied}`);
    assert.ok(distanceKm(good.place.lat, good.place.lon, r.place.lat, r.place.lon) < 0.05, `${o}/${applied}`);
  }
  // صورة أعاد برنامج تحرير حفظها طولية بلا وسم: يُستنتج دورانها من المتجه
  const { meta } = metaOf(file({ orientation: 1 }), [base.H, base.W]), turned = seenAs(6), inputs = inputsOf(meta, {}, () => 180), want = Math.abs(accel[1]) > 0.2 ? (accel[1] > 0.2 ? 8 : 6) : 6;
  assert.equal(inputs.rot.code, want); assert.equal(inputs.rot.edited, true);
  const pts = want === 6 ? turned : seenAs(8), s = solvePhoto({ points: pts.points, view: { ...pts.view, applied: 1 }, inputs, cat }), p = locate([{ ...s, id: 1 }], maps);
  assert.ok(distanceKm(good.place.lat, good.place.lon, p.lat, p.lon) < 0.05);
});

test('انعكاس إشارة المتجه يُكشف من شرط أن تكون كل النجوم فوق الأفق', () => {
  assert.equal(good.s.flipped, false);
  const r = run(file({ accel: accel.map((v) => -v) }));
  assert.equal(r.s.flipped, true); assert.ok(tiltAgrees(r.s));
  assert.ok(distanceKm(good.place.lat, good.place.lon, r.place.lat, r.place.lon) < 0.05);
  // متجه لا يخص الصورة: يقع نصف النجوم تحت الأفق في الحالتين، فلا يُعرض موقع
  const [a, b, c] = accel, odd = run(file({ accel: unit([a + 5 * b, b - 5 * a, 0.02 * c]) }));
  assert.ok(odd.s.ok); assert.equal(tiltAgrees(odd.s), false); assert.equal(odd.place, null);
});

test('إحداثيات GPS في الصورة لا تؤثر في الحساب بأي شكل', () => {
  const strip = (r) => JSON.stringify([r.s, r.place, r.inputs], (k, v) => (k === 'ms' || k === 'log' ? undefined : v)), clean = strip(run(file()));
  for (const gps of [{ lat: 33.3152, lon: 44.3661, alt: 40 }, { lat: -33.86, lon: 151.21, alt: 10 }, { lat: 78, lon: -40, alt: 0 }]) {
    const bytes = file({ gps }), { meta, gps: read } = metaOf(bytes), r = run(bytes);
    assert.ok(Math.abs(read.lat - gps.lat) < 1e-4 && Math.abs(read.lon - gps.lon) < 1e-4, 'الإحداثيات مقروءة فعلاً');
    assert.ok(!/gps|latitude|longitude/i.test(JSON.stringify(meta)), 'ولا أثر لها في بيانات الحساب');
    assert.equal(strip(r), clean);
  }
  for (const f of ['pipeline', 'solve', 'locate', 'detect', 'astro', 'camera']) {
    const code = fs.readFileSync(at('app/core', `${f}.js`), 'utf8').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/gps/i.test(code), `${f}.js`);
  }
});

test('غياب متجه الجاذبية: تُعرف السماء ولا يُعرض موقع، ثم يكتمل بقياس الميل بالحساس', () => {
  const r = run(file({ accel: null }));
  assert.deepEqual(r.inputs.missing, ['tilt']); assert.ok(r.s.ok); assert.equal(r.place, null);
  const deviceUp = accel.map((v) => -v), m = run(file({ accel: null }), 6, { deviceUp });   // محاور الهاتف: الأعلى = عكس متجه Apple
  assert.deepEqual(m.inputs.missing, []); assert.equal(m.inputs.upFrom, 'sensor');
  assert.ok(distanceKm(good.place.lat, good.place.lon, m.place.lat, m.place.lon) < 0.05); assert.ok(m.place.r95 > good.place.r95, 'إعادة وضع الهاتف تزيد دائرة الخطأ');
});

test('غياب الوقت أو البعد البؤري أو فرق التوقيت', () => {
  const none = inputsOf(metaOf(file({ localMs: undefined, offset: undefined })).meta, {}, () => 180);
  assert.ok(none.missing.includes('time')); assert.equal(none.time, null);
  const typed = inputsOf(metaOf(file({ localMs: undefined, offset: undefined })).meta, { local: LOCAL, offsetMin: 180 }, () => 0);
  assert.deepEqual(typed.missing, []); assert.equal(typed.time.offsetFrom, 'manual');
  const noFocal = run(file({ f35: undefined }));
  assert.deepEqual(noFocal.inputs.missing, ['focal']); assert.ok(noFocal.s.ok); assert.ok(distanceKm(good.place.lat, good.place.lon, noFocal.place.lat, noFocal.place.lon) < 2);
  // فرق توقيت خاطئ بساعة: يزيح خط الطول 15 درجة، ويبقى خط العرض
  const shifted = run(file({ offset: formatOffset(240) }));
  assert.ok(Math.abs(shifted.place.lon - good.place.lon - 15.04) < 0.1 && Math.abs(shifted.place.lat - good.place.lat) < 0.02);
  // فرق توقيت مفقود: يؤخذ من الجهاز ويُعلن ذلك
  const guess = run(file({ offset: undefined }));
  assert.equal(guess.inputs.time.offsetFrom, 'device'); assert.ok(distanceKm(good.place.lat, good.place.lon, guess.place.lat, guess.place.lon) < 0.05);
  // وقت نهاري: الشمس فوق الأفق في المكان المحسوب، وهو تنبيه يظهر للمستخدم
  assert.ok(run(file({ localMs: LOCAL - 12 * 3600000 })).place.sunAlt > -6 || run(file({ localMs: LOCAL + 3600000 * 24 * 183 })).place.sunAlt > -6);
});

test('صورة مقصوصة بنسبة 16:9 أو مربعة من إطار 4:3', () => {
  assert.deepEqual(focalCandidates([26], 4032, 3024), [26]); assert.equal(focalCandidates([26], 4032, 2268).length, 3);
  for (const [w, h] of [[4032, 2268], [3024, 3024]]) {
    const dx = (base.W - w) / 2, dy = (base.H - h) / 2, pts = found.map((p) => ({ ...p, x: p.x - dx, y: p.y - dy })).filter((p) => p.x > 0 && p.y > 0 && p.x < w && p.y < h);
    const inputs = inputsOf(metaOf(file(), [w, h]).meta, {}, () => 180), s = solvePhoto({ points: pts, view: { w, h, applied: 1 }, inputs, cat }), p = locate([{ ...s, id: 1 }], maps);
    assert.ok(s.ok && distanceKm(base.lat, base.lon, p.lat, p.lon) < 5, `${w}×${h}`);
  }
});

test('ما يُرسم فوق الصورة يقع على النجوم نفسها', () => {
  const o = overlay(good.s, cat, 6), truth = new Map(img.truth.stars.map((s) => [s.i, applyOrientation(6, s.x, s.y, base.W, base.H)]));
  assert.ok(o.lines.length > 20 && o.names.length > 10 && o.figures.length > 3);
  let n = 0;
  for (const s of o.names) {
    const i = Object.keys(cat.names).find((k) => cat.names[k] === s.ar), t = truth.get(Number(i));
    if (!t) continue;
    n++; assert.ok(Math.hypot(s.x * base.H - t[0], s.y * base.W - t[1]) < 6, `${s.ar}`);
  }
  assert.ok(n > 8);
  for (const s of o.names) assert.ok(s.x >= 0 && s.x <= 1 && s.y >= 0 && s.y <= 1);
});

test('صورة لا تُعرف: لا موقع ولا اتجاه', () => {
  const g = makeRng(8), pts = Array.from({ length: 60 }, () => ({ x: g.range(0, 4032), y: g.range(0, 3024), flux: g.range(100, 9000), peak: 50, snr: 20 }));
  const s = solvePhoto({ points: pts, view: { w: 4032, h: 3024, applied: 1 }, inputs: inputsOf(metaOf(file()).meta, {}, () => 180), cat });
  assert.equal(s.ok, false); assert.equal(s.reason, 'unknown'); assert.equal(s.zen, undefined); assert.equal(locate([s], maps), null);
  assert.equal(solvePhoto({ points: pts.slice(0, 4), view: { w: 4032, h: 3024, applied: 1 }, inputs: inputsOf(metaOf(file()).meta, {}, () => 180), cat }).reason, 'few');
});

test('تحقق مستقل: حقول نجوم أسقطتها astropy بحسابها هي، والموقع من مسارنا كاملاً', () => {
  const km = [];
  for (const c of json('tests/fixtures/astropy.json').cases) {
    const f = c.field, points = f.pts.map(([i, x, y]) => ({ x, y, flux: 10 ** (-0.4 * cat.mag[i]), snr: 60 })).sort((a, b) => b.flux - a.flux);
    const s = solveSky({ points, W: f.w, H: f.h, f35: [f.f35], jd: c.utc / 86400000 + 2440587.5, cat, up: f.up });
    assert.ok(s.ok, `${c.utc}`);
    const p = placeOf(s.zen, c.utc / 86400000 + 2440587.5);
    km.push(distanceKm(c.lat, c.lon, p.lat, p.lon));
  }
  record(11, 'إضافي: 50 صورة نجوم حسبت astropy مواضعها، والموقع من مسارنا كاملاً', 'كل الأخطاء أقل من 2 كم', `الوسيط ${median(km).toFixed(2)} كم، والأكبر ${Math.max(...km).toFixed(2)} كم`, Math.max(...km) < 2);
  assert.ok(km.length === 50 && Math.max(...km) < 2, `${Math.max(...km)}`);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { json, median, quantile, record } from './helpers.js';
import { runPool } from './pool.js';
import { biasedAccel, randomBias } from './sim.js';
import { attitude, makeRng } from '../app/core/skygen.js';
import { SENSOR, combine, describe as describePlace, placePhoto, radiusFor, spread } from '../app/core/locate.js';
import { skyToENU, zenithOf } from '../app/core/astro.js';
import { distanceKm, loadMaps, govIndexAt } from '../app/core/geo.js';
import { mulMM, mulMV, rotVec } from '../app/core/vec.js';
import { upFromAccel } from '../app/core/camera.js';

const JOB = new URL('./place-job.js', import.meta.url);
const maps = loadMaps(json('app/data/world.json'), json('app/data/iraq.json'));

/** لقطة هندسية دون بكسلات: اتجاه الكاميرا معلوم، والجاذبية مقيسة بحساس منحاز */
function shot(g, { lat, lon, jd, alt, az, roll, bias, misalign = [0, 0, 0], noise = 0.15 }) {
  const R = mulMM(attitude(alt, az, roll), skyToENU(lat, lon, jd)), up = mulMV(rotVec(misalign), mulMV(R, zenithOf(lat, lon, jd)));
  return { R, up: upFromAccel(biasedAccel(up, bias, noise, g)), jd, exposure: 3 };
}

test('الميل الصحيح يعطي المكان نفسه', () => {
  const g = makeRng(5);
  for (let i = 0; i < 200; i++) {
    const c = { lat: g.range(-70, 70), lon: g.range(-180, 180), jd: 2460000 + g.range(0, 3000), alt: g.range(20, 90), az: g.range(0, 360), roll: g.range(0, 360), bias: [0, 0, 0], noise: 0 }, s = shot(g, c), p = placePhoto(s, s.up, s.jd);
    assert.ok(distanceKm(c.lat, c.lon, p.lat, p.lon) < 0.8, 'لا يبقى إلا تقريب خانات المتجه');
  }
});

test('أربع صور مدوّرة بالبكسل، بانحياز 0.3 إلى 1 درجة وضوضاء 0.15 درجة', async () => {
  const r = await runPool(JOB, Array.from({ length: 40 }, (_, i) => ({ seed: 70001 + i, tilt: (i % 8) * 0.8 })));
  const ok = r.filter((x) => x.n === 4), km = ok.map((x) => x.km), single = median(ok.map((x) => x.single)), m = median(km), in95 = ok.filter((x) => x.km <= x.r95).length;
  record(5, 'أربع صور مدوّرة: انحياز حساس 0.3 إلى 1 درجة وضوضاء 0.15 درجة', 'الخطأ الوسيط أقل من 20 كم',
    `الوسيط ${m.toFixed(1)} كم، و90% تحت ${quantile(km, 0.9).toFixed(1)} كم. والصورة الواحدة وحدها ${single.toFixed(0)} كم. وداخل دائرة 95%: ${in95} من ${ok.length}`, m < 20);
  assert.ok(ok.length >= 38, `اكتملت ${ok.length} من ${r.length}`);
  assert.ok(m < 20, `الوسيط ${m}`);
  assert.ok(median(ok.map((x) => x.simple)) < 20, 'والمتوسط البسيط كذلك');
  assert.ok(single > 2 * m, 'التدوير هو سبب التحسن');
  assert.ok(in95 >= ok.length - 5, `${in95} من ${ok.length}`);
});

test('المتوسط الموزون يساوي المتوسط البسيط في حالة الأرباع الأربعة', () => {
  const g = makeRng(9);
  for (let i = 0; i < 50; i++) {
    const c = { lat: g.range(-60, 60), lon: g.range(-180, 180), jd: 2461000 + g.range(0, 300), bias: randomBias(g) }, r = combine([0, 90, 180, 270].map((roll) => shot(g, { ...c, alt: 89.9, az: 0, roll })));
    assert.ok(distanceKm(r.lat, r.lon, r.simple.lat, r.simple.lon) < 1.5);
  }
});

test('دائرة الخطأ صادقة: الموقع الحقيقي داخل دائرة 50% ودائرة 95% بالنسبتين المعلنتين', () => {
  const g = makeRng(11), n = 1500, rows = {}, gauss3 = (s) => [0, 1, 2].map(() => s * g.gauss());
  const plans = { 'صورة واحدة': (alt, az, roll) => [[alt, az, roll]], 'أربع مدوّرة': (alt, az, roll) => [0, 90, 180, 270].map((q) => [alt, az, roll + q + g.range(-8, 8)]), 'أربع دون تدوير': (alt, az, roll) => [0, 1, 2, 3].map(() => [alt, az, roll + g.range(-3, 3)]), 'صورتان متعاكستان': (alt, az, roll) => [[alt, az, roll], [alt, az, roll + 180]] };
  // model: انحياز وميل بين الكاميرا والحساس كما يفترضهما النموذج في الاتجاهات الثلاثة، والكاميرا مائلة حتى 40 درجة عن السمت: يجب أن تصدق النسبتان بدقة
  // stated: المدى المطلوب (0.3 إلى 1 درجة) كله في مستوى الشاشة، والهاتف على سطح يميل حتى 5 درجات
  const worlds = { model: { tilt: 40, draw: () => ({ bias: gauss3(SENSOR.bias), misalign: gauss3(SENSOR.misalign) }) }, stated: { tilt: 5, draw: () => ({ bias: randomBias(g) }) } };
  for (const [w, { tilt, draw }] of Object.entries(worlds)) for (const [name, plan] of Object.entries(plans)) {
    let in50 = 0, in95 = 0; const km = [], r95 = [];
    for (let i = 0; i < n; i++) {
      const c = { lat: g.range(-60, 60), lon: g.range(-180, 180), jd: 2461000 + g.range(0, 300), ...draw() };
      const r = combine(plan(90 - tilt * Math.sqrt(g.u()), g.range(0, 360), g.range(0, 360)).map(([alt, az, roll]) => shot(g, { ...c, alt, az, roll }))), d = distanceKm(c.lat, c.lon, r.lat, r.lon);
      if (d <= r.r50) in50++; if (d <= r.r95) in95++; km.push(d); r95.push(r.r95);
    }
    rows[`${w} ${name}`] = { in50: in50 / n, in95: in95 / n, km: median(km), r95: median(r95) };
  }
  const show = JSON.stringify(rows, null, 1), good = Object.entries(rows).every(([k, v]) => (k.startsWith('model') ? Math.abs(v.in50 - 0.5) < 0.06 && Math.abs(v.in95 - 0.95) < 0.025 : v.in50 > 0.42 && v.in50 < 0.66 && v.in95 > 0.93));
  const p = (v) => `${(100 * v).toFixed(0)}%`;
  record(9, 'صدق دائرة الخطأ (12 ألف حالة)', 'داخل دائرة 95% ما لا يقل عن 93%', Object.keys(plans).map((k) => `${k}: ${p(Math.min(rows[`model ${k}`].in95, rows[`stated ${k}`].in95))}، والخطأ الوسيط ${rows[`stated ${k}`].km.toFixed(0)} كم`).join('. '), good && Object.values(rows).every((v) => v.in95 > 0.93));
  assert.ok(good, show);
  assert.ok(rows['stated أربع مدوّرة'].r95 < 0.3 * rows['stated أربع دون تدوير'].r95, `الصور غير المدوّرة لا تنال دائرة صغيرة: ${show}`);
});

test('نسبة الثقة بالمحافظة صادقة: ما أُعلن بثقة 70% يصح في 70% من الحالات تقريباً', () => {
  // الأماكن موزعة على العراق وما حوله بالتساوي، فاحتمال أن يكون المكان خلف الحدود جزء من الحساب
  const g = makeRng(21), bins = [[0, 0.35], [0.35, 0.55], [0.55, 0.75], [0.75, 0.92], [0.92, 1.01]].map(([a, b]) => ({ a, b, n: 0, hit: 0, sum: 0 }));
  for (let k = 0; k < 1800; k++) {
    const lat = g.range(27.6, 38.8), lon = g.range(37.2, 50.2), truth = govIndexAt(maps, lat, lon), bias = randomBias(g), jd = 2461000 + g.range(0, 300), alt = 90 - 10 * g.u(), az = g.range(0, 360), roll = g.range(0, 360), rolls = k % 3 ? [0, 90, 180, 270] : [0];
    const top = describePlace(combine(rolls.map((q) => shot(g, { lat, lon, jd, alt, az, roll: roll + q + g.range(-8, 8), bias }))), maps, 500).gov[0];
    if (!top || top.p < 0.05) continue;                       // خارج العراق: لا تُعرض محافظة
    const b = bins.find((x) => top.p >= x.a && top.p < x.b);
    b.n++; b.sum += top.p; if (top.i === truth) b.hit++;
  }
  const used = bins.filter((b) => b.n >= 40), gap = Math.max(...used.map((b) => Math.abs(b.hit - b.sum) / b.n));
  record(10, 'صدق نسبة الثقة بالمحافظة الأرجح (1800 مكان في العراق وحوله)', 'الفرق بين الثقة المعلنة ونسبة الصواب أقل من 12 نقطة', used.map((b) => `ثقة ${(100 * b.sum / b.n).toFixed(0)}% وصواب ${(100 * b.hit / b.n).toFixed(0)}%`).join('، '), gap < 0.12);
  assert.ok(used.length >= 4); assert.ok(gap < 0.12, JSON.stringify(used));
});

test('وصف المكان: المحافظة والقضاء والمدن داخل الدائرة، والدول المجاورة خارج العراق', () => {
  const at2 = (lat, lon, km) => { const s = km / 2.448; return describePlace({ lat, lon, cov: [[s * s, 0], [0, s * s]], r50: 1.177 * s, r95: km }, maps); };
  const b = at2(33.31, 44.37, 45), inside = maps.cities.filter((c) => distanceKm(33.31, 44.37, c.lat, c.lon) <= 45);
  assert.equal(b.gov[0].ar, 'بغداد'); assert.ok(b.gov[0].p > 0.6);
  assert.equal(b.cities[0].ar, 'بغداد');
  assert.ok(inside.length >= 5 && b.cities.length === inside.length && b.cities.every((c, i) => c.km <= 45 && (!i || c.km >= b.cities[i - 1].km)));
  for (const name of ['أبو غريب', 'المحمودية']) assert.ok(b.cities.some((c) => c.ar === name), name);
  assert.ok(Math.abs(b.gov.reduce((s, x) => s + x.p, 0) - b.inIraq) < 1e-9);
  const basra = at2(30.51, 47.78, 60);
  assert.equal(basra.gov[0].ar, 'البصرة');
  assert.deepEqual(new Set(basra.countries.slice(0, 3).map((c) => c.ar)), new Set(['العراق', 'إيران', 'الكويت']));
  const paris = at2(48.85, 2.35, 40);
  assert.equal(paris.gov.length, 0); assert.equal(paris.countries[0].ar, 'فرنسا'); assert.equal(paris.inIraq, 0); assert.equal(paris.city.ar, 'باريس');
  const sea = at2(0, -30, 30);
  assert.equal(sea.countries[0].ar, 'البحر'); assert.equal(sea.cities.length, 0);
});

test('صورة شاذة بين أربع تُستبعد، والتعارض العام يوسّع الدائرة', () => {
  const g = makeRng(31), c = { lat: 33, lon: 44, jd: 2461000.3, bias: randomBias(g) };
  const four = [0, 90, 180, 270].map((roll) => shot(g, { ...c, alt: 88, az: 0, roll })), odd = shot(g, { ...c, lat: 36, lon: 40, alt: 88, az: 0, roll: 90 });
  const r = combine([four[0], odd, four[2], four[3]]);
  assert.deepEqual(r.dropped, [1]); assert.ok(distanceKm(33, 44, r.lat, r.lon) < 60);
  const two = combine([four[0], odd]);
  assert.equal(two.consistent, false); assert.ok(two.photos.every((p) => p.fromMean < two.r95), 'الدائرة تشمل الموقعين المتعارضين');
});

test('نصف قطر الدائرة وتوزيع النقاط يوافقان التوزيع الطبيعي', () => {
  assert.ok(Math.abs(radiusFor([[1, 0], [0, 1]], 0.95) - 2.4477) < 0.002 && Math.abs(radiusFor([[1, 0], [0, 1]], 0.5) - 1.1774) < 0.002);
  assert.ok(Math.abs(radiusFor([[1, 0], [0, 1e-8]], 0.95) - 1.96) < 0.02, 'توزيع على خط واحد');
  const cov = [[400, 150], [150, 225]], res = { lat: 33, lon: 44, cov }, r = radiusFor(cov, 0.5), pts = [...spread(res, 4000)], inside = pts.filter((p) => distanceKm(33, 44, p.lat, p.lon) <= r).length / 4000;
  assert.ok(Math.abs(inside - 0.5) < 0.02, `${inside}`);
});

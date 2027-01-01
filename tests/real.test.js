// صور ليلية حقيقية من آيفون: ما كشفه التطبيق فيها من نقاط، لا الصور نفسها.
import test from 'node:test';
import assert from 'node:assert/strict';
import { json, record } from './helpers.js';
import { prepareCatalog, solveSky } from '../app/core/solve.js';

test('أربع صور ليلية حقيقية: تُعرف كلها، ومنها المشتري والمريخ', () => {
  const real = json('tests', 'fixtures', 'real-night.json'), cat = prepareCatalog(json('app', 'data', 'sky.json')), jd = Date.parse(real.utc) / 86400000 + 2440587.5, got = [];
  for (const [k, list] of Object.entries(real.photos)) {
    const points = list.map(([x, y, snr, peak, flux]) => ({ x, y, snr, peak, flux })), r = solveSky({ points, W: 2016, H: 1512, f35: [26], jd, cat });
    assert.ok(r.ok, `الصورة ${k}`);
    const names = r.matches.map((m) => m.planet || cat.names[m.star]);
    for (const n of ['الشعرى الشامية', 'قلب الأسد', 'الجبهة', 'الفرد']) assert.ok(names.includes(n), `${k}: ${n}`);
    // المشتري في الصورة A بقعة واسعة من طول التعريض، فيستبعدها الكاشف
    for (const n of k === 'A' ? ['المريخ'] : ['المشتري', 'المريخ']) {
      const q = r.planets.find((p) => p.ar === n);
      assert.ok(q && points.slice(0, 12).some((p) => Math.hypot(p.x - q.x, p.y - q.y) < 6), `${k}: ${n}`);
    }
    got.push(`${k}: ${r.matched} من ${r.total}`);
  }
  record(13, 'أربع صور ليلية حقيقية من آيفون', 'التعرّف على الأربع', got.join('، '), got.length === 4);
});

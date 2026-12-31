import test from 'node:test';
import assert from 'node:assert/strict';
import { json } from './helpers.js';
import { loadMaps, countryAt, govIndexAt, distIndexAt, nearestBigCity, distanceKm, inRings } from '../app/core/geo.js';

const sky = json('app/data/sky.json');
const maps = loadMaps(json('app/data/world.json'), json('app/data/iraq.json'));

test('فهرس النجوم كامل حتى القدر 5.5 ومرتب بالسطوع', () => {
  const n = sky.hip.length;
  assert.ok(n > 2700 && n < 3000, `عدد النجوم ${n}`);
  for (const k of ['ra', 'de', 'pmra', 'pmde', 'mag', 'bv', 'con']) assert.equal(sky[k].length, n, k);
  for (let i = 1; i < n; i++) assert.ok(sky.mag[i] >= sky.mag[i - 1]);
  assert.ok(sky.mag[n - 1] <= 5.5);
  assert.equal(sky.cons.length, 88);
  const named = (hip) => sky.names[sky.hip.indexOf(hip)];
  assert.equal(named(21421), 'الدبران');
  assert.equal(named(91262), 'النسر الواقع');
  assert.equal(named(97649), 'النسر الطائر');
  assert.equal(named(69673), 'السماك الرامح');
});

test('أسماء الكوكبات والنجوم عربية خالصة', () => {
  for (const c of sky.cons) assert.match(c.ar, /^[\u0621-\u0652 ]+$/, c.id);
  for (const n of Object.values(sky.names)) assert.match(n, /^[\u0621-\u0652 ()]+$/, n);
});

test('العراق: 19 محافظة و139 قضاءً، ولا فراغ ولا تداخل بينها', () => {
  assert.equal(maps.gov.length, 19);
  assert.equal(maps.dist.length, 139);
  let seen = 0;
  for (let lat = 29.1; lat < 37.4; lat += 0.0937) for (let lon = 38.8; lon < 48.6; lon += 0.0911) {
    if (!inRings(maps.outline, lon, lat)) continue;
    seen++;
    const g = maps.gov.filter((x) => inRings(x, lon, lat)), d = maps.dist.filter((x) => inRings(x, lon, lat));
    assert.equal(g.length, 1, `محافظات عند ${lat},${lon}`);
    assert.equal(d.length, 1, `أقضية عند ${lat},${lon}`);
    assert.equal(maps.gov[d[0].g], g[0], `تبعية القضاء ${d[0].ar}`);
  }
  assert.ok(seen > 3000);
});

test('مدن معروفة تقع في محافظاتها وأقضيتها', () => {
  const cases = [
    ['بغداد', 33.3152, 44.3661, 'بغداد', null], ['البصرة', 30.5085, 47.7804, 'البصرة', 'البصرة'], ['الموصل', 36.3489, 43.1577, 'نينوى', 'الموصل'],
    ['بعقوبة', 33.7446, 44.6436, 'ديالى', 'بعقوبة'], ['النجف', 32.0003, 44.3354, 'النجف', 'النجف'], ['الرطبة', 33.0377, 40.2847, 'الأنبار', 'الرطبة'],
    ['كلار', 34.6290, 45.3190, 'السليمانية', 'كلار'], ['خانقين', 34.3460, 45.3880, 'ديالى', 'خانقين'], ['السماوة', 31.3130, 45.2800, 'المثنى', 'السماوة'],
    ['مخمور', 35.7750, 43.5800, 'نينوى', 'مخمور'], ['الفاو', 29.9750, 48.4720, 'البصرة', 'الفاو'], ['حلبجة', 35.1778, 45.9861, 'حلبجة', 'حلبجة'],
    ['الديوانية', 31.9929, 44.9255, 'القادسية (الديوانية)', 'الديوانية'], ['زاخو', 37.1436, 42.6819, 'دهوك', 'زاخو'],
  ];
  for (const [name, lat, lon, gov, dist] of cases) {
    assert.equal(maps.gov[govIndexAt(maps, lat, lon)]?.ar, gov, name);
    if (dist) assert.equal(maps.dist[distIndexAt(maps, lat, lon)]?.ar, dist, name);
    assert.equal(countryAt(maps, lat, lon)?.a3, 'IRQ', name);
    const c = maps.cities.find((x) => x.ar === name);
    assert.ok(c && distanceKm(lat, lon, c.lat, c.lon) < 8, `${name}: ${c && distanceKm(lat, lon, c.lat, c.lon)}`);
  }
  for (const g of maps.gov) assert.equal(maps.cities[g.cap].g, maps.gov.indexOf(g), g.ar);
});

test('خريطة العالم: دول ومدن كبيرة بأسماء عربية', () => {
  const cases = [['السعودية', 24.7, 46.7], ['مصر', 30.05, 31.25], ['إيران', 35.7, 51.4], ['الكويت', 29.3, 47.7], ['سوريا', 34.7, 38.6], ['تركيا', 38.4, 43.4],
    ['الأردن', 31.9, 36.6], ['البرازيل', -15.8, -47.9], ['أستراليا', -25, 134], ['اليابان', 36, 138.5]];
  for (const [ar, lat, lon] of cases) assert.equal(countryAt(maps, lat, lon)?.ar, ar);
  assert.equal(countryAt(maps, 0, -30), null, 'المحيط الأطلسي');
  assert.equal(nearestBigCity(maps, 33.4, 44.3).ar, 'بغداد');
  assert.equal(nearestBigCity(maps, 21.5, 39.9).ar, 'مكة المكرمة');
  assert.ok(maps.countries.every((c) => c.rings.length), 'دولة بلا حلقات');
});

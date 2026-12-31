import test from 'node:test';
import assert from 'node:assert/strict';
import { json, record } from './helpers.js';
import * as A from '../app/core/astro.js';
import { angle, sph, DEG, wrap180 } from '../app/core/vec.js';
import { distanceKm } from '../app/core/geo.js';

const sky = json('app/data/sky.json');
sky.n = sky.hip.length;
const ref = json('tests/fixtures/astropy.json');
const dir = (lon, lat) => sph(lon * DEG, lat * DEG);

test('الحسابات الفلكية تطابق astropy في 50 زماناً ومكاناً بفارق أقل من 0.02 درجة', () => {
  assert.equal(ref.cases.length, 50);
  const mx = { 'زمن غرينتش النجمي': 0, 'السمت': 0, 'موقع النجم دون انكسار': 0, 'موقع النجم مع الانكسار': 0, 'المكان من السمت': 0 };
  const up = (k, v) => { mx[k] = Math.max(mx[k], v); };
  for (const c of ref.cases) {
    const jd = A.julian(c.utc), zen = dir(...c.zen), st = A.apparentStars(sky, jd);
    up('زمن غرينتش النجمي', Math.abs(wrap180(A.gast(jd) / DEG - c.gast)));
    up('السمت', angle(A.zenithOf(c.lat, c.lon, jd), zen) / DEG);
    const p = A.placeOf(zen, jd);
    up('المكان من السمت', angle(dir(p.lon, p.lat), dir(c.lon, c.lat)) / DEG);
    for (const [i, az, alt, altAir] of c.stars) {
      const u = [st[3 * i], st[3 * i + 1], st[3 * i + 2]];
      const a = A.altaz(u, c.lat, c.lon, jd), b = A.altaz(u, c.lat, c.lon, jd, { refracted: true });
      up('موقع النجم دون انكسار', angle(dir(a.az, a.alt), dir(az, alt)) / DEG);
      up('موقع النجم مع الانكسار', angle(dir(b.az, b.alt), dir(az, altAir)) / DEG);
    }
  }
  const worst = Math.max(...Object.values(mx));
  record(1, 'الحسابات الفلكية مقارنة بمكتبة astropy (50 زماناً ومكاناً، 600 نجم)', 'أكبر فرق أقل من 0.02 درجة', `أكبر فرق ${worst.toFixed(4)} درجة`, worst < 0.02);
  for (const [k, v] of Object.entries(mx)) assert.ok(v < 0.02, `${k}: ${v}`);
});

test('الكواكب والشمس والقمر قريبة من astropy بما يكفي لتسميتها', () => {
  const key = { 'عطارد': 'mercury', 'الزهرة': 'venus', 'المريخ': 'mars', 'المشتري': 'jupiter', 'زحل': 'saturn', 'الشمس': 'sun', 'القمر': 'moon' };
  for (const c of ref.cases) {
    const jd = A.julian(c.utc);
    for (const b of A.solarSystem(jd, A.zenithOf(c.lat, c.lon, jd))) {
      const d = angle(b.u, dir(...c.bodies[key[b.ar]])) / DEG;
      assert.ok(d < (b.kind === 'moon' ? 0.3 : 0.06), `${b.ar}: ${d}`);
    }
  }
});

test('إهمال المبادرة وحدها يزيح الموقع نحو 42 كيلومتراً، فتطبيقها ضروري', () => {
  const jd = A.julian(Date.UTC(2026, 11, 28, 20)), zen = A.zenithOf(33.3, 44.4, jd), P = A.precessionMatrix(jd);
  const z0 = [0, 1, 2].map((k) => P[k] * zen[0] + P[3 + k] * zen[1] + P[6 + k] * zen[2]);   // السمت كما يُقرأ من فهرس J2000 دون تصحيح
  const p = A.placeOf(z0, jd), km = distanceKm(33.3, 44.4, p.lat, p.lon);
  assert.ok(km > 30 && km < 50, `${km} كم`);
});

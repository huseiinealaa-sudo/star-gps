// السماء التجريبية: يولّد صور سماء مكان معين كما يراها الهاتف، بملفات JPEG فيها بيانات آيفون،
// ثم تدخل هذه الملفات المسار نفسه الذي تدخله صور المستخدم، دون أي معلومة إضافية عن المكان.
import { DEG, dot, unit } from './vec.js';
import { solarSystem, zenithOf } from './astro.js';
import { accelFromUp, focalPx } from './camera.js';
import { countryAt } from './geo.js';
import { makeRng, renderSky } from './skygen.js';
import { buildTiff, insertExif } from './exif-write.js';

const jdOf = (ms) => ms / 86400000 + 2440587.5;
export function sunAltitude(lat, lon, utc) { const jd = jdOf(utc), z = zenithOf(lat, lon, jd); return Math.asin(dot(solarSystem(jd, z).find((b) => b.kind === 'sun').u, z)) / DEG; }

/** أقرب لحظة مضت كانت فيها السماء مظلمة هناك (الشمس تحت الأفق بأكثر من 12 درجة)، أو أظلم لحظة في آخر يوم */
export function lastDark(lat, lon, now) {
  let best = now, low = 99;
  for (let i = 0; i <= 144; i++) {
    const t = now - i * 600000, a = sunAltitude(lat, lon, t);
    if (a < -12) return { utc: t, sun: a };
    if (a < low) { low = a; best = t; }
  }
  return { utc: best, sun: low };
}

/** فرق توقيت المكان: العراق +03:00، وغيره بحسب خط الطول */
export const zoneOf = (maps, lat, lon) => (countryAt(maps, lat, lon)?.a3 === 'IRQ' ? 180 : Math.round(lon / 15) * 60);

/** متجه Apple كما يكتبه حساس فيه انحياز ثابت (بين 0.3 و1 درجة) وضوضاء 0.15 درجة، أو حساس مثالي */
function sensorReading(up, bias, g) {
  const a = accelFromUp(up).map((v, i) => (bias ? v + bias[i] + 0.15 * DEG * g.gauss() : v));
  return unit(a).map((v) => Math.round(v * 1.002 * 1e6) / 1e6);
}

/** options: { lat, lon, shots: 1 | 4, sensor: 'real' | 'ideal', now, seed } */
export async function* demoPhotos({ lat, lon, shots = 4, sensor = 'real', now = Date.now(), seed = Math.floor(Math.random() * 1e9) }, cat, maps, encode = jpeg) {
  const g = makeRng(seed), { utc } = lastDark(lat, lon, now), W = 4032, H = 3024, f35 = 26, f = focalPx(f35, W, H) * (1 + g.range(-0.012, 0.012));
  const size = g.range(0.3, 1) * DEG, dir = g.range(0, 2 * Math.PI), bias = sensor === 'real' ? [size * Math.cos(dir), size * Math.sin(dir), 0] : null, offset = zoneOf(maps, lat, lon), base = { az: g.range(0, 360), roll: g.range(0, 360) };
  const cam = { f, cx: W / 2 + g.range(-6, 6), cy: H / 2 + g.range(-6, 6), k1: g.range(-0.015, 0.015), k2: g.range(-0.006, 0.006) }, glows = [{ x: g.range(0, W), y: g.range(0, H), s: 900, a: g.range(4, 14) }];
  for (let i = 0; i < shots; i++) {
    yield { step: 'render', index: i, of: shots };
    // الهاتف على سطح شبه أفقي وشاشته إلى أسفل، ويدور ربع دورة بين الصور
    const start = utc + i * 25000, exposure = 3, o = { W, H, cat, jd: jdOf(start + exposure * 500), lat, lon, alt: 88, az: base.az, roll: base.roll + i * 90 + (i ? g.range(-6, 6) : 0), cam, limit: 4.9, sigma: 2.2, level: 17, fwhm: 3, exposure, missing: 0.06, falseShare: 0.06, gradient: [g.range(-0.4, 0.4), g.range(-0.4, 0.4)], vignette: 0.2, glows, hot: 8, seed: seed + i };
    const img = renderSky(o), jpg = await encode(img.rgba, W, H);
    const tiff = buildTiff({ make: 'SAMT', model: 'Simulated sky', software: 'SAMT demo', orientation: 6, localMs: start + offset * 60000, offset: `${offset < 0 ? '-' : '+'}${String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')}:${String(Math.abs(offset) % 60).padStart(2, '0')}`, exposure, iso: 1600, fnumber: 1.6, focal: 5.1, f35, lens: 'Simulated 1x camera', width: W, height: H, accel: sensorReading(img.truth.up, bias, g) });
    yield { index: i, of: shots, file: new File([insertExif(jpg, tiff)], `سماء-${i + 1}.jpg`, { type: 'image/jpeg' }), truth: { lat, lon }, utc: start };
  }
}

async function jpeg(rgba, W, H) {
  if (typeof OffscreenCanvas === 'undefined') throw new Error('no-canvas');
  const c = new OffscreenCanvas(W, H);
  c.getContext('2d').putImageData(new ImageData(rgba, W, H), 0, 0);
  const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.93 });
  c.width = c.height = 0;
  return new Uint8Array(await blob.arrayBuffer());
}

// مهمة تحديد مكان كاملة بالبكسل: أربع صور للمكان نفسه يدور فيها الهاتف ربع دورة، بحساس منحاز وفيه ضوضاء.
// المدخل إلى الحساب هو متجه Apple كما يُكتب في الصورة، لا الميل الصحيح.
import { renderSky, makeRng } from '../app/core/skygen.js';
import { detectStars } from '../app/core/detect.js';
import { prepareCatalog, solveSky } from '../app/core/solve.js';
import { combine, placePhoto } from '../app/core/locate.js';
import { distanceKm } from '../app/core/geo.js';
import { upFromAccel } from '../app/core/camera.js';
import { json } from './helpers.js';
import { biasedAccel, randomBias, scenario } from './sim.js';

const cat = prepareCatalog(json('app/data/sky.json'));

export default function work({ seed, tilt = 4, photos = 4, turn = 90, over = {} }) {
  const g = makeRng(seed * 65537 + 3), base = scenario(seed, { limit: g.range(3.6, 5.5), ...over }), bias = randomBias(g);
  // الهاتف على سطح شبه أفقي وشاشته إلى أسفل: ميل السطح ثابت، والهاتف يدور فوقه بدقة اليد (±8 درجات)
  const shots = [];
  let failed = 0;
  for (let i = 0; i < photos; i++) {
    const utc = base.utc + i * 40000, turned = i * turn + g.range(-8, 8), o = { ...base, utc, jd: utc / 86400000 + 2440587.5, alt: 90 - Math.min(tilt, 60), az: base.az, roll: base.roll + turned, seed: base.seed + i * 17, cat };
    const img = renderSky(o), det = detectStars(img.rgba, o.W, o.H), accel = biasedAccel(img.truth.up, bias, 0.15, g), up = upFromAccel(accel);
    const s = solveSky({ points: det.points, W: o.W, H: o.H, f35: [o.f35], jd: o.jd, cat, up });
    if (!s.ok) { failed++; continue; }
    shots.push({ R: s.R, up: s.up, jd: o.jd, cov: s.cov, exposure: o.exposure });
  }
  if (!shots.length) return { seed, failed };
  const r = combine(shots), one = placePhoto(shots[0], shots[0].up, shots[0].jd);
  return { seed, failed, n: shots.length, km: distanceKm(base.lat, base.lon, r.lat, r.lon), single: distanceKm(base.lat, base.lon, one.lat, one.lon), simple: distanceKm(base.lat, base.lon, r.simple.lat, r.simple.lon), r50: r.r50, r95: r.r95, dropped: r.dropped.length, consistent: r.consistent };
}

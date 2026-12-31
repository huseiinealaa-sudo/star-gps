// مهمة واحدة من مهام المحاكاة: توليد صورة بالبكسل، ثم كشف نقاطها والتعرّف عليها وحساب المكان
import { renderSky, makeRng, skyline } from '../app/core/skygen.js';
import { detectStars } from '../app/core/detect.js';
import { prepareCatalog, solveSky } from '../app/core/solve.js';
import { placeOf } from '../app/core/astro.js';
import { distanceKm } from '../app/core/geo.js';
import { json } from './helpers.js';
import { scenario } from './sim.js';

const cat = prepareCatalog(json('app/data/sky.json'));

export default function work({ kind, seed, over = {} }) {
  const o = scenario(seed, over), g = makeRng(seed * 104729 + 7);
  if (kind === 'random') Object.assign(o, { randomPoints: true, falseShare: undefined, falsePoints: 8 + g.int(53) });
  if (kind === 'ground') {          // أصعب من المطلوب: أرض ومبانٍ ومصابيح تغطي حتى 45% من الصورة
    Object.assign(o, { alt: g.range(30, 48), roll: g.range(-12, 12) });
    o.ground = { line: skyline(g, o.W, o.H, g.range(0.1, 0.35)), tone: g.range(3, 60), lamps: g.int(40) };
  }
  if (kind === 'offcentre') o.cam = { ...o.cam, cx: o.W / 2 + 8 * g.gauss() * o.W / 4032, cy: o.H / 2 + 8 * g.gauss() * o.W / 4032 };
  const img = renderSky({ ...o, cat }), t0 = performance.now(), det = detectStars(img.rgba, o.W, o.H), t1 = performance.now();
  // متجه الجاذبية معلوم هنا تماماً: هذا الاختبار يقيس التعرّف والضبط وحدهما
  const s = solveSky({ points: det.points, W: o.W, H: o.H, f35: [o.f35], jd: o.jd, cat, up: img.truth.up }), t2 = performance.now();
  const res = { kind, seed, visible: img.truth.visible, fakes: img.truth.fakes.length, points: det.points.length, ok: s.ok, reason: s.reason, detectMs: t1 - t0, solveMs: t2 - t1, evidence: s.evidence ?? s.best?.evidence ?? null, matched: s.matched ?? s.best?.matched ?? 0, share: s.share ?? s.best?.share ?? 0, part: s.part };
  if (s.ok) { const p = placeOf(s.zen, o.jd); res.km = distanceKm(o.lat, o.lon, p.lat, p.lon); }
  return res;
}

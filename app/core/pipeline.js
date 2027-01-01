// المسار الكامل لصورة واحدة: من بياناتها ونقاطها المكتشفة إلى اتجاه الكاميرا ثم الموقع، وما يُرسم فوقها.
// يستعمله التطبيق والسماء التجريبية والاختبارات على السواء. لا تصل إلى هذا الملف إحداثيات GPS إطلاقاً.
import { DEG, dot, mulMV, mulTV, unit } from './vec.js';
import { apparentStars, refract, solarSystem } from './astro.js';
import { applyOrientation, orientedSize, project, storedRotation, undoOrientation, upFromAccel, upFromDevice } from './camera.js';
import { captureTime } from './meta.js';
import { solveSky } from './solve.js';
import { combine, describe, isHeld } from './locate.js';

/** البعد البؤري المكافئ لكاميرا الآيفون الأساسية في الأجيال المختلفة، ويُجرّب كله حين لا يُكتب في الصورة */
export const MAIN_CAMERA = [26, 24, 28];

/**
 * مدخلات الحساب من بيانات الصورة وما أدخله المستخدم.
 * manual: { local, offsetMin, f35, deviceUp (اتجاه الأعلى في محاور الهاتف كما قاسه حساس الحركة) }
 */
export function inputsOf(meta, manual = {}, fallbackOffset) {
  const time = captureTime(meta, manual, fallbackOffset), rot = storedRotation(meta), missing = [];
  let f35 = manual.f35 || meta.tags.FocalLengthIn35mmFormat, f35From = manual.f35 ? 'manual' : 'exif';
  if (!(f35 >= 10 && f35 <= 400)) { f35 = null; f35From = 'assumed'; }
  let up = null, upFrom = null;
  if (manual.deviceUp) { up = upFromDevice(manual.deviceUp); upFrom = 'sensor'; } else if (meta.accel) { up = upFromAccel(meta.accel); upFrom = 'apple'; }
  if (!time) missing.push('time');
  if (!up) missing.push('tilt');
  if (!f35) missing.push('focal');
  return { time, rot, up, upFrom, f35: f35 ? [f35] : [...MAIN_CAMERA], f35From, missing };
}

/**
 * الأبعاد البؤرية المرشحة لإطار أبعاده W×H. القيمة المكتوبة تخص إطار 4:3 الكامل، فإن كانت نسبة الصورة غير ذلك
 * فقد تكون مقصوصة من طرف واحد، وتُجرّب القيمة الموافقة لكل احتمال.
 */
export function focalCandidates(f35, W, H) {
  const long = Math.max(W, H), short = Math.min(W, H), diag = Math.hypot(W, H), out = [];
  for (const f of f35) {
    const list = Math.abs(long / short - 4 / 3) < 0.03 ? [f] : [f, f * 1.25 * long / diag, f * (5 / 3) * short / diag];
    for (const v of list) if (!out.some((x) => Math.abs(x / v - 1) < 0.01)) out.push(v);
  }
  return out;
}

/** يحوّل نقاط الصورة المفكوكة إلى إطار الكاميرا الخام C. applied: رمز Orientation الذي طبّقه فاك الضغط (1: لا شيء) */
export function toCamera(points, view, rot) {
  const [sw, sh] = orientedSize(view.applied, view.w, view.h), swap = rot.code >= 5, W = swap ? sh : sw, H = swap ? sw : sh;
  const map = (p) => { const [x, y] = undoOrientation(view.applied, p.x, p.y, sw, sh), [cx, cy] = undoOrientation(rot.code, x, y, W, H); return { ...p, x: cx, y: cy }; };
  return { points: points.map(map), W, H, sw, sh };
}

/** من إطار الكاميرا إلى الصورة المعروضة، بإحداثيات من 0 إلى 1. shown: رمز Orientation الذي تُعرض به البكسلات المخزنة */
export function toDisplay(frame, rot, shown) {
  const { W, H, sw, sh } = frame, [dw, dh] = orientedSize(shown, sw, sh);
  return (x, y) => { const [a, b] = applyOrientation(rot.code, x, y, W, H), [c, d] = applyOrientation(shown, a, b, sw, sh); return [c / dw, d / dh]; };
}

/** يتعرّف على صورة واحدة. points: ناتج detectStars، وview: { w, h, applied } أبعاد البكسلات المفكوكة وما طُبّق عليها */
export function solvePhoto({ points, view, inputs, cat, budgetMs }) {
  const frame = toCamera(points, view, inputs.rot), jd = inputs.time.utc / 86400000 + 2440587.5;
  const f35 = focalCandidates(inputs.f35, frame.W, frame.H);
  const sol = solveSky({ points: frame.points, W: frame.W, H: frame.H, f35, jd, cat, up: inputs.up, budgetMs });
  return { ...sol, jd, frame, rot: inputs.rot, f35tried: f35, exposure: inputs.time.exposure, measured: inputs.upFrom === 'sensor', upFrom: inputs.upFrom };
}

/** هل يصلح متجه الجاذبية لهذه الصورة؟ كل النجوم المتطابقة يجب أن تكون فوق الأفق */
export const tiltAgrees = (sol) => !!sol.up && sol.conflict <= 0.1;

/** الموقع من كل الصور المحلولة التي لها ميل صالح. يعيد null إن لم توجد */
export function locate(sols, maps) {
  const good = sols.filter((s) => s.ok && tiltAgrees(s));
  if (!good.length) return null;
  const res = combine(good.map((s) => ({ R: s.R, up: s.up, jd: s.jd, cov: s.cov, exposure: s.exposure, measured: s.measured, held: !s.measured && isHeld(s.up) })));
  // النجوم لا تظهر إلا ليلاً: إن كانت الشمس فوق الأفق في المكان المحسوب فالوقت أو فرق التوقيت خطأ في الغالب
  const zen = unit(mulTV(good[0].R, good[0].up)), sun = solarSystem(good[0].jd, zen).find((b) => b.kind === 'sun');
  res.photos.forEach((p, i) => { p.id = good[i].id; });
  return { ...res, sunAlt: Math.asin(dot(sun.u, zen)) / DEG, ...describe(res, maps) };
}

/** ما يُرسم فوق الصورة: خطوط الكوكبات وأسماء النجوم والكواكب، بإحداثيات الصورة المعروضة من 0 إلى 1 */
export function overlay(sol, cat, shown) {
  const { W, H } = sol.frame, disp = toDisplay(sol.frame, sol.rot, shown), all = apparentStars(cat, sol.jd), zen = sol.zen, pos = new Array(cat.n);
  const place = (u) => { const v = mulMV(sol.R, zen && dot(u, zen) > -0.05 ? refract(u, zen) : u); return v[2] > 0.15 ? project(sol.cam, v) : null; };
  const starAt = (i) => (pos[i] === undefined ? (pos[i] = place([all[3 * i], all[3 * i + 1], all[3 * i + 2]])) : pos[i]);
  const inside = (p, m = 0) => p && p[0] > -m * W && p[1] > -m * H && p[0] < (1 + m) * W && p[1] < (1 + m) * H;
  const round = (p) => p.map((v) => Math.round(v * 1e5) / 1e5), out = { lines: [], names: [], stars: [], planets: [], figures: [] };
  cat.cons.forEach((c, k) => {
    let sx = 0, sy = 0, n = 0;
    const seen = new Set();
    for (const l of c.lines) for (let i = 1; i < l.length; i++) {
      const a = starAt(l[i - 1]), b = starAt(l[i]);
      if (!a || !b || !(inside(a) || inside(b)) || !inside(a, 0.6) || !inside(b, 0.6)) continue;
      out.lines.push([...round(disp(...a)), ...round(disp(...b)), k]);
      for (const [j, p] of [[l[i - 1], a], [l[i], b]]) if (!seen.has(j) && inside(p)) { seen.add(j); sx += p[0]; sy += p[1]; n++; }
    }
    if (n >= 2) { const [x, y] = round(disp(sx / n, sy / n)); out.figures.push({ ar: c.ar, x, y, n }); }
  });
  const matched = new Set(sol.matches.map((m) => m.star));
  for (let i = 0; i < cat.n; i++) {
    if (cat.mag[i] > 5.5 && !cat.names[i]) continue;
    const p = starAt(i);
    if (!inside(p)) continue;
    const [x, y] = round(disp(...p));
    if (cat.names[i]) out.names.push({ ar: cat.names[i], x, y, mag: cat.mag[i], seen: matched.has(i) });
  }
  out.stars = sol.matches.map((m) => { const [x, y] = round(disp(m.x, m.y)); return { x, y, mag: Math.round(m.mag * 10) / 10 }; });
  const known = new Set(sol.matches.map((m) => m.point));
  out.extra = sol.frame.points.slice(0, 40).flatMap((p, i) => (known.has(i) ? [] : [round(disp(p.x, p.y))]));
  // الكواكب والقمر ضمن الإطار، بقدرها ليُعرف أيها يظهر
  for (const b of solarSystem(sol.jd, zen)) {
    if (b.kind === 'sun' || (b.kind === 'planet' && b.mag > 5.5)) continue;
    const p = place(b.u);
    if (inside(p)) { const [x, y] = round(disp(...p)); out.planets.push({ ar: b.ar, x, y, mag: Math.round(b.mag * 10) / 10 }); }
  }
  out.names.sort((a, b) => a.mag - b.mag);
  return out;
}

/** الدبران والنسر الواقع وأمثالهما: أسماء أسطع النجوم المتطابقة، لجملة النتيجة */
export const brightNames = (sol, cat, n = 6) => sol.matches.filter((m) => cat.names[m.star]).sort((a, b) => a.mag - b.mag).slice(0, n).map((m) => cat.names[m.star]);


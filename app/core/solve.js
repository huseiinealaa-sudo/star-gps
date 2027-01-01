// التعرّف على السماء: مثلثات من ألمع النقاط، ثم تحقق، ثم ضبط الاتجاه والبعد البؤري وتشوه العدسة بالمربعات الصغرى.
//
// 1) كل ثلاث نقاط لامعة تُقارن بكل مثلثات النجوم. الضلع الأطول يحدد البعد البؤري ضمن المجال المسموح،
//    ثم يجب أن يوافقه الضلعان الآخران واتجاه الدوران.
// 2) كل مثلث موافق يعطي اتجاهاً مفترضاً للكاميرا، فتُختبر عليه ألمع النقاط.
// 3) الفرضية الناجية تُضبط بالمربعات الصغرى مع تضييق سماحية المطابقة تدريجياً.
// 4) تُقبل إن تطابقت 5 أجرام على الأقل (نجوم وكواكب) و60% من النقاط، وكان الدليل الإحصائي على أنها ليست مصادفة قوياً.
import { DEG, cross, dot, norm, unit, mulMM, mulMV, mulTV, rotVec, solveSym, sph, transpose } from './vec.js';
import { apparentStars, precessionNutation, refract, solarSystem } from './astro.js';
import { focalPx, project, unproject, halfFieldDeg } from './camera.js';

export const RULES = {
  minStars: 5, minShare: 0.6, // أجرام: نجوم وكواكب
  sureFew: 20,                // ما دون 7 أجرام يلزمه دليل إحصائي أقوى
  topPoints: 40,              // النسبة تُحسب على ألمع 40 نقطة، وكلها ضمن حدود الفهرس
  minEvidence: 12,            // شرط إضافي: لوغاريتم رجحان التطابق على المصادفة بعد احتساب كل الاتجاهات الممكنة
  sure: 40,                   // دليل قاطع: يستحق إعادة الحكم على رقعة السماء وحدها
  focalRange: 0.035,          // البعد البؤري: ±2.5% بحسب المطلوب، وزيادة 1% احتياطاً لتقريب القيمة المكتوبة وتشوه العدسة
};

// تشوه العدسة الابتدائي: بلا تشوه، ثم ما قيس من صور آيفون ليلية حقيقية
const LENSES = [{ k1: 0, k2: 0 }, { k1: 0.075, k2: -0.075 }];

const STAGES = [            // عدد ألمع النقاط، وحد قدر نجوم المثلثات، وحد قدر نجوم التحقق
  { points: 9, mag: 3.0, check: 4.5 },
  { points: 12, mag: 3.7, check: 5.0 },
  { points: 14, mag: 4.5, check: 5.5 },
];

/** يجهز الفهرس: يدمج النجوم المتلاصقة (أقل من 4.5 دقيقة قوسية) لأن الكاميرا تراها نقطة واحدة */
export function prepareCatalog(sky) {
  const cat = { ...sky, n: sky.hip.length }, n = cat.n, u = [], used = new Uint8Array(n), groups = [], lim = Math.cos(4.5 / 60 * DEG);
  for (let i = 0; i < n; i++) u.push(sph(cat.ra[i] * DEG, cat.de[i] * DEG));
  for (let i = 0; i < n; i++) {
    if (used[i]) continue;
    const g = [i];
    for (let j = i + 1; j < n; j++) if (!used[j] && Math.abs(cat.de[j] - cat.de[i]) < 0.1 && dot(u[i], u[j]) > lim) { g.push(j); used[j] = 1; }
    const w = g.map((k) => 10 ** (-0.4 * cat.mag[k])), sum = w.reduce((a, b) => a + b, 0);
    groups.push({ lead: i, members: g, w: w.map((x) => x / sum), mag: -2.5 * Math.log10(sum) });
  }
  groups.sort((a, b) => a.mag - b.mag);
  cat.groups = groups;
  cat.indexes = new Map();
  cat.countTo = (m) => { let k = 0; while (k < groups.length && groups[k].mag <= m) k++; return k; };
  cat.j2000 = groups.map((g) => unit(g.members.reduce((s, k, q) => [s[0] + g.w[q] * u[k][0], s[1] + g.w[q] * u[k][1], s[2] + g.w[q] * u[k][2]], [0, 0, 0])));
  return cat;
}

/** الفهرس مع كواكب لحظة الصورة: الكوكب جرم كغيره في المثلثات والمطابقة. lead السالب يميزه */
function withPlanets(cat, jd, planets) {
  if (!planets.length) return cat;
  const T = transpose(precessionNutation(jd));
  const extra = planets.map((b, k) => ({ g: { lead: -1 - k, members: [], w: [], mag: b.mag, planet: b }, u: unit(mulMV(T, b.u)) }));
  const all = [...cat.groups.map((g, i) => ({ g, u: cat.j2000[i] })), ...extra].sort((a, b) => a.g.mag - b.g.mag);
  const groups = all.map((x) => x.g), out = { ...cat, groups, j2000: all.map((x) => x.u), indexes: new Map() };
  out.countTo = (m) => { let k = 0; while (k < groups.length && groups[k].mag <= m) k++; return k; };
  return out;
}

const UNIT = 1e-4, BIN = 200;   // الأبعاد الزاوية أعداد صحيحة بوحدة 0.0001 راديان (0.006 درجة)، والفهرس كل 0.02 راديان
/** جيران كل نجم مرتبون بالبعد الزاوي، وجدول كل الأبعاد. لا تغيّرها المبادرة، فتُبنى مرة واحدة لكل حد قدر */
function neighbours(cat, n, maxSep) {
  const max = Math.ceil(maxSep / 5) * 5, key = `${n}:${max}`;
  if (cat.indexes.has(key)) return cat.indexes.get(key);
  const U = cat.j2000, table = new Uint16Array(n * n), top = Math.min(65000, Math.round(max * DEG / UNIT)), bins = Math.floor(top / BIN) + 2;
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) table[i * n + j] = table[j * n + i] = Math.round(Math.acos(Math.max(-1, Math.min(1, dot(U[i], U[j])))) / UNIT);
  const first = new Int32Array(n * bins), end = new Int32Array(n), sep = [], idx = [];
  for (let i = 0; i < n; i++) {
    const row = [];
    for (let j = 0; j < n; j++) if (j !== i && table[i * n + j] <= top) row.push(table[i * n + j] * 4096 + j);
    const r = Float64Array.from(row).sort();
    let k = 0;
    for (let b = 0; b < bins; b++) { while (k < r.length && Math.floor(r[k] / 4096) < b * BIN) k++; first[i * bins + b] = idx.length + k; }
    for (const v of r) { idx.push(v % 4096); sep.push(Math.floor(v / 4096)); }
    end[i] = idx.length;
  }
  const res = { n, top, bins, first, end, sep: Uint16Array.from(sep), idx: Uint16Array.from(idx), table };
  cat.indexes.set(key, res);
  return res;
}

const CELL = 0.02, SIDE = 102, REACH = 0.55 * DEG;
/** شبكة مكعبة على كرة السماء: كل نجم مسجل في كل خلية تبعد عنه أقل من REACH، فيكفي البحث في خلية واحدة */
function skyGrid(U, n) {
  const head = new Int32Array(SIDE ** 3).fill(-1), next = [], item = [], c = (v) => Math.floor((v + 1.01) / CELL);
  for (let i = n - 1; i >= 0; i--) {
    const x = U[3 * i], y = U[3 * i + 1], z = U[3 * i + 2];
    for (let a = c(x - REACH); a <= c(x + REACH); a++) for (let b = c(y - REACH); b <= c(y + REACH); b++) for (let d = c(z - REACH); d <= c(z + REACH); d++) {
      const k = (a * SIDE + b) * SIDE + d;
      if (k < 0 || k >= head.length) continue;
      next.push(head[k]); item.push(i); head[k] = item.length - 1;
    }
  }
  return { head, next: Int32Array.from(next), item: Int32Array.from(item) };
}

/** أقرب نجم إلى اتجاه معين بين النجوم التي ترتيبها أقل من limit، ضمن سماحية cosTol. يعيد رقمه أو -1 */
function nearest(ctx, x, y, z, limit, cosTol) {
  const { head, next, item } = ctx.grid, U = ctx.U;
  let best = -1, bc = cosTol;
  for (let e = head[(Math.floor((x + 1.01) / CELL) * SIDE + Math.floor((y + 1.01) / CELL)) * SIDE + Math.floor((z + 1.01) / CELL)]; e >= 0; e = next[e]) {
    const i = item[e];
    if (i >= limit) break;                                // القائمة مرتبة من الألمع
    const d = x * U[3 * i] + y * U[3 * i + 1] + z * U[3 * i + 2];
    if (d > bc) { bc = d; best = i; }
  }
  return best;
}

/** الانحراف المعياري المفترض لمركز النقطة بالبكسل: حد أدنى لأخطاء النموذج، ويزيد كلما خفتت */
const centroidSigma = (p, px) => px * Math.sqrt(0.5 * 0.5 + (2.2 / Math.max(3, p.snr)) ** 2);

/**
 * مربعات صغرى على: دوران الكاميرا (3)، والبعد البؤري، ومعاملي التشوه، ومركز الصورة.
 * لكل معامل قيمة متوقعة وانحراف معياري، فلا ينفلت حين تقل النجوم.
 */
function fit(ctx, pairs, state, { free, rounds = 2, dirs = null }) {
  let { R, cam } = state;
  const { W, H, f0, px } = ctx, n = 8, on = free === 'basic' ? 4 : free === 'k1' ? 5 : 8;
  const prior = [0, 0, 0, 0.02, 0.02, 0.025, 10 * px, 10 * px], L = ctx.lens || LENSES[0];
  let inv = null, rms = 0;
  for (let it = 0; it < rounds; it++) {
    const A = new Float64Array(n * n), b = new Float64Array(n);
    const cur = [0, 0, 0, Math.log(cam.f / f0), cam.k1 - L.k1, cam.k2 - L.k2, cam.cx - W / 2, cam.cy - H / 2];
    for (let k = 3; k < n; k++) { const w = 1 / prior[k] ** 2; A[k * n + k] += k < on ? w : 1e30; b[k] -= k < on ? w * cur[k] : 0; }
    let ss = 0, sw = 0;
    for (const [i, j] of pairs) {
      const p = ctx.points[i], u = dirs ? dirs(j) : [ctx.U[3 * j], ctx.U[3 * j + 1], ctx.U[3 * j + 2]], v = mulMV(R, u);
      if (v[2] < 0.05) continue;
      const iz = 1 / v[2], a = v[0] * iz, c = v[1] * iz, r2 = a * a + c * c, D = 1 + r2 * (cam.k1 + r2 * cam.k2), Dp = cam.k1 + 2 * r2 * cam.k2, f = cam.f;
      const ex = p.x - (cam.cx + f * a * D), ey = p.y - (cam.cy + f * c * D), s = centroidSigma(p, px), e2 = (ex * ex + ey * ey) / (s * s);
      const w = 1 / (s * s * (1 + e2 / 18));             // وزن متين: النقطة الشاردة يضعف أثرها
      const xa = f * (D + 2 * a * a * Dp), xc = f * 2 * a * c * Dp, yc = f * (D + 2 * c * c * Dp);
      // مشتقة (a, c) بالنسبة إلى دوران صغير ω: v' = v + ω×v
      const da = [-a * c, 1 + a * a, -c], dc = [-(1 + c * c), a * c, a];
      const jx = [xa * da[0] + xc * dc[0], xa * da[1] + xc * dc[1], xa * da[2] + xc * dc[2], f * a * D, f * a * r2, f * a * r2 * r2, 1, 0];
      const jy = [xc * da[0] + yc * dc[0], xc * da[1] + yc * dc[1], xc * da[2] + yc * dc[2], f * c * D, f * c * r2, f * c * r2 * r2, 0, 1];
      for (let q = 0; q < on; q++) { b[q] += w * (jx[q] * ex + jy[q] * ey); for (let m = 0; m <= q; m++) A[q * n + m] += w * (jx[q] * jx[m] + jy[q] * jy[m]); }
      ss += (ex * ex + ey * ey) * w * s * s; sw += w * s * s;
    }
    for (let q = 0; q < n; q++) for (let m = 0; m < q; m++) A[m * n + q] = A[q * n + m];
    const sol = solveSym(A, b, n);
    if (!sol) return null;
    const x = sol.x;
    inv = sol.inv; rms = Math.sqrt(ss / Math.max(sw, 1e-9) / 2);
    R = mulMM(rotVec([x[0], x[1], x[2]]), R);
    const lf = Math.max(-0.08, Math.min(0.08, cur[3] + x[3]));
    cam = { f: f0 * Math.exp(lf), k1: L.k1 + cur[4] + (on > 4 ? x[4] : 0), k2: L.k2 + cur[5] + (on > 5 ? x[5] : 0), cx: W / 2 + cur[6] + (on > 6 ? x[6] : 0), cy: H / 2 + cur[7] + (on > 6 ? x[7] : 0) };
  }
  return { R: orthonormal(R), cam, inv, rms };
}

/** يزيل تراكم أخطاء التقريب من مصفوفة الدوران */
function orthonormal(R) {
  const x = unit([R[0], R[1], R[2]]), y0 = [R[3], R[4], R[5]], d = dot(x, y0), y = unit([y0[0] - d * x[0], y0[1] - d * x[1], y0[2] - d * x[2]]), z = cross(x, y);
  return [...x, ...y, ...z];
}

/** يطابق كل نقطة بأقرب نجم، ولكل نجم نقطة واحدة. tol بالراديان */
function match(ctx, state, tol, count, limit) {
  const { R, cam } = state, own = new Map(), cosTol = Math.cos(tol);
  for (let i = 0; i < count; i++) {
    const p = ctx.points[i], s = mulTV(R, unproject(cam, p.x, p.y)), j = nearest(ctx, s[0], s[1], s[2], limit, cosTol);
    if (j < 0) continue;
    const c = s[0] * ctx.U[3 * j] + s[1] * ctx.U[3 * j + 1] + s[2] * ctx.U[3 * j + 2], old = own.get(j);
    if (!old || c > old[1]) own.set(j, [i, c]);
  }
  return [...own].map(([j, [i]]) => [i, j]);
}

/** عدد نجوم الفهرس التي ينبغي أن تظهر داخل إطار الصورة حتى ترتيب معين */
function starsInFrame(ctx, state, limit) {
  let n = 0;
  for (let j = 0; j < limit; j++) {
    const p = project(state.cam, mulMV(state.R, [ctx.U[3 * j], ctx.U[3 * j + 1], ctx.U[3 * j + 2]]));
    if (p && p[0] > 0 && p[1] > 0 && p[0] < ctx.W && p[1] < ctx.H) n++;
  }
  return n;
}

/**
 * الدليل: لوغاريتم (احتمال النقاط إن صحت الفرضية ÷ احتمالها إن كانت عشوائية)، مطروحاً منه لوغاريتم عدد
 * الاتجاهات المتمايزة الممكنة للكاميرا. قيمة 12 تعني أن المصادفة أقل من واحد في مئة ألف.
 */
function evidence(ctx, state, pairs, used, sigma) {
  const F = 0.35, area = ctx.W * ctx.H, last = Math.max(...pairs.map(([, j]) => j)) + 1, M = Math.max(pairs.length, starsInFrame(ctx, state, last));
  let e = 0, hit = 0;
  for (const [i, j] of pairs) {
    if (i >= used) continue;
    const q = project(state.cam, mulMV(state.R, [ctx.U[3 * j], ctx.U[3 * j + 1], ctx.U[3 * j + 2]])), p = ctx.points[i];
    if (!q) continue;
    const d2 = (q[0] - p.x) ** 2 + (q[1] - p.y) ** 2;
    e += Math.log(F + (1 - F) * area / (M * 2 * Math.PI * sigma * sigma) * Math.exp(-d2 / (2 * sigma * sigma)));
    hit++;
  }
  e += (used - hit) * Math.log(F);
  const s = sigma / ctx.f0, trials = Math.log(8 * Math.PI ** 2 / (2 * s ** 3)) + Math.log(1 + 0.07 / s / 2) + Math.log(8);
  return e - trials;
}

/** يضبط فرضية أولية ويحكم عليها. يعيد null إن سقطت */
function refine(ctx, R, lnf, limit) {
  let best = null;
  for (const lens of LENSES) { const r = refineWith({ ...ctx, lens }, R, lnf, limit); if (r && (!best || r.evidence > best.evidence)) best = { ...r, lens }; }
  return best;
}

function refineWith(ctx, R, lnf, limit) {
  const count = Math.min(ctx.points.length, 60), used = ctx.used, need = Math.max(RULES.minStars, 5);
  let st = { R, cam: { f: ctx.f0 * Math.exp(lnf), cx: ctx.W / 2, cy: ctx.H / 2, k1: ctx.lens.k1, k2: ctx.lens.k2 } }, pairs = null;
  for (const [tol, free, min] of [[0.5, 'basic', 5], [0.35, 'basic', 5], [0.25, 'k1', need], [0.16, 'k1', need], [0.12, 'all', need], [0.1, 'all', need]]) {
    pairs = match(ctx, st, tol * DEG, count, limit);
    if (pairs.length < min) return null;
    st = fit(ctx, pairs, st, { free: pairs.length < 7 ? 'basic' : pairs.length < 9 && free === 'all' ? 'k1' : free, rounds: 2 });
    if (!st) return null;
  }
  pairs = match(ctx, st, (pairs.length < 9 ? 0.12 : Math.max(0.045, Math.min(0.1, 4 * st.rms / ctx.f0 / DEG))) * DEG, count, limit);
  return judge(ctx, st, pairs);
}

function judge(ctx, st, pairs) {
  const used = ctx.used, stars = pairs.filter(([i]) => i < used);
  if (stars.length < 5) return null;
  let ss = 0;
  for (const [i, j] of stars) { const q = project(st.cam, mulMV(st.R, [ctx.U[3 * j], ctx.U[3 * j + 1], ctx.U[3 * j + 2]])), p = ctx.points[i]; ss += q ? (q[0] - p.x) ** 2 + (q[1] - p.y) ** 2 : 1e6; }
  const sigma = Math.sqrt((ss + 4 * ctx.px ** 2) / Math.max(2, 2 * stars.length - 6)), ev = evidence(ctx, st, stars, used, Math.max(sigma, 0.7 * ctx.px)), total = used;
  const share = stars.length / total, ok = stars.length >= RULES.minStars && share >= RULES.minShare && ev >= (stars.length < 7 ? RULES.sureFew : RULES.minEvidence);
  return { ...st, pairs, matched: stars.length, total, share, sigma, evidence: ev, ok };
}

/**
 * يتعرّف على السماء.
 * input: { points (مرتبة من الألمع، بإحداثيات إطار الكاميرا الخام)، W، H، f35: [قيم مرشحة]، jd، cat، up (اختياري) }
 * يعيد { ok, reason, ... } مع تفاصيل كل مرحلة للتشخيص.
 */
export function solveSky({ points, W, H, f35, jd, cat, up = null, budgetMs = 20000, stages = STAGES.length }) {
  const t0 = now(), log = { stages: [], triangles: 0, hypotheses: 0, refined: 0 }, px = Math.max(W, H) / 4032;
  if (points.length < RULES.minStars) return { ok: false, reason: 'few', points: points.length, log };
  // اتجاهات النجوم في إطار تاريخ الصورة
  const all = apparentStars(cat, jd), planets = solarSystem(jd).filter((b) => b.kind === 'planet' && b.mag < 3);
  cat = withPlanets(cat, jd, planets);
  const nStars = cat.groups.length;
  const U = new Float64Array(3 * nStars);
  cat.groups.forEach((g, i) => { if (g.planet) { U.set(g.planet.u, 3 * i); return; } let s = [0, 0, 0]; g.members.forEach((k, q) => { s = [s[0] + g.w[q] * all[3 * k], s[1] + g.w[q] * all[3 * k + 1], s[2] + g.w[q] * all[3 * k + 2]]; }); U.set(unit(s), 3 * i); });
  const base = { points, W, H, px: Math.max(px, 0.35), U, nStars, planets, used: Math.min(points.length, RULES.topPoints), grid: skyGrid(U, nStars) };
  let best = null;
  const expired = () => now() - t0 > budgetMs;
  for (const part of partsOf(points, W, H, focalPx(f35[0], W, H), up)) {
    for (const f of f35) {
      const ctx = { ...base, points: part.points, used: Math.min(part.points.length, RULES.topPoints), f0: focalPx(f, W, H), f35: f };
      const half = halfFieldDeg(ctx.f0 * 0.96, W, H);
      for (const stage of STAGES.slice(0, stages)) {
        const s0 = now(), before = log.hypotheses, r = search(ctx, cat, stage, Math.min(150, 2 * half + 1), log, expired);
        log.stages.push({ part: part.name, f35: f, mag: stage.mag, points: Math.min(stage.points, ctx.points.length), of: ctx.points.length, hypotheses: log.hypotheses - before, ms: Math.round(now() - s0) });
        if (r && (!best || r.evidence > best.evidence)) best = { ...r, ctx, f35: f, part: part.name };
        // فرضية قاطعة لم تبلغ 60% لأن في الصورة أشجاراً أو مصابيح: يُطبّق الشرط نفسه على رقعة السماء التي تقع فيها نجومها
        if (r && !r.ok && r.evidence >= RULES.sure) {
          const sky = { ...ctx, points: insideHull(points, r.pairs.map(([i]) => ctx.points[i])) };
          sky.used = Math.min(sky.points.length, RULES.topPoints);
          const again = refine(sky, r.R, Math.log(r.cam.f / ctx.f0), nStars);
          if (again?.ok) best = { ...again, ctx: sky, f35: f, part: 'stars' };
        }
        if (best?.ok || expired()) break;
      }
      if (best?.ok || expired()) break;
    }
    if (best?.ok || expired()) break;
  }
  if (!best?.ok) return { ok: false, reason: 'unknown', best: best && { matched: best.matched, total: best.total, share: best.share, evidence: best.evidence }, points: points.length, log, ms: now() - t0 };
  // كل نجم في الصورة لا بد أن يكون فوق الأفق. فإن وقع أكثرها تحته بحسب متجه الجاذبية فإشارة المتجه معكوسة
  let flipped = false, conflict = 0;
  if (up) {
    const alt = best.pairs.map(([, j]) => dot(mulMV(best.R, [U[3 * j], U[3 * j + 1], U[3 * j + 2]]), up)), below = alt.filter((a) => a < -0.02).length, above = alt.filter((a) => a > 0.02).length;
    if (below > above) { up = [-up[0], -up[1], -up[2]]; flipped = true; }
    conflict = Math.min(below, above) / alt.length;        // نسبة النجوم التي تبقى تحت الأفق في الحالتين: دليل متجه لا يخص الصورة
  }
  return { up, flipped, conflict, ...finish({ ...best.ctx, points, used: base.used }, cat, { ...best, pairs: best.pairs.map(([i, j]) => [points.indexOf(best.ctx.points[i]), j]) }, up), log, ms: now() - t0 };
}

/**
 * أجزاء الصورة التي تُجرّب بالترتيب. الأول كل النقاط. فإن فشل فقد تكون في الصورة أرض أو مبانٍ أو مصابيح أسطع من النجوم،
 * فتُستبعد النقاط المنخفضة بحسب متجه الجاذبية، ثم تُجرّب أجزاء من الصورة لا تعتمد على المتجه.
 */
function* partsOf(points, W, H, f, up) {
  yield { name: 'all', points };
  // تعريض قصير: تكثر نقاط الضوضاء الخافتة، فتُجرّب النقاط الواضحة وحدها. الدليل الإحصائي يمنع المصادفة
  const clear = new Set([points.length]);
  for (const snr of [25, 11]) { const p = points.filter((q) => q.snr >= snr); if (p.length >= RULES.minStars && !clear.has(p.length)) { clear.add(p.length); yield { name: `snr>${snr}`, points: p }; } }
  const cam = { f, cx: W / 2, cy: H / 2, k1: 0, k2: 0 }, tried = new Set([points.length]);
  const part = (name, keep) => { const p = points.filter(keep); if (p.length < RULES.minStars || p.length > points.length - 2 || tried.has(name[0] + p.length)) return null; tried.add(name[0] + p.length); return { name, points: p }; };
  const list = [];
  const alt = (p, sign) => sign * dot(unproject(cam, p.x, p.y), up);
  if (up) for (const h of [12, 24, 36]) list.push(part(`altitude>${h}`, (p) => alt(p, 1) > Math.sin(h * DEG)));
  list.push(part('center', (p) => Math.abs(p.x / W - 0.5) < 0.32 && Math.abs(p.y / H - 0.5) < 0.32));
  list.push(part('x-low', (p) => p.x < 0.6 * W), part('x-high', (p) => p.x > 0.4 * W), part('y-low', (p) => p.y < 0.6 * H), part('y-high', (p) => p.y > 0.4 * H));
  // إن كان أكثر النقاط تحت الأفق فقد تكون إشارة المتجه معكوسة: تُجرّب الإشارة الأخرى أيضاً
  if (up && points.filter((p) => alt(p, 1) < 0).length > points.length / 2) for (const h of [12, 24]) list.push(part(`flipped>${h}`, (p) => alt(p, -1) > Math.sin(h * DEG)));
  yield* list.filter(Boolean);
}

/** النقاط الواقعة داخل المضلع المحدب المحيط بنقاط معينة */
function insideHull(points, around) {
  const s = [...around].sort((p, q) => p.x - q.x || p.y - q.y), turn = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const chain = (l) => l.reduce((h, p) => { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); return h; }, []).slice(0, -1);
  const hull = [...chain(s), ...chain(s.reverse())];
  return points.filter((p) => hull.every((a, i) => turn(a, hull[(i + 1) % hull.length], p) >= -1e-6));
}

const now = () => (globalThis.performance ? performance.now() : Date.now());

function search(ctx, cat, stage, maxSep, log, expired) {
  const P = Math.min(stage.points, ctx.points.length), n = cat.countTo(stage.mag), limit = cat.countTo(stage.check), nb = neighbours(cat, n, maxSep), J = cat.j2000, U = ctx.U;
  const { W, H, f0 } = ctx, HF = 0.035, FR = RULES.focalRange, STEP = 0.005, Q = Math.min(14, ctx.points.length), tol = 0.22 * DEG, cosQuick = Math.cos(0.45 * DEG);
  const camAt = (l) => ({ f: f0 * Math.exp(l), cx: W / 2, cy: H / 2, k1: 0, k2: 0 });
  const vec = (l, m) => ctx.points.slice(0, m).map((p) => unproject(camAt(l), p.x, p.y));
  const V0 = vec(0, P), Vp = vec(HF, P), Vm = vec(-HF, P), ang = (a, b) => Math.atan2(norm(cross(a, b)), dot(a, b));
  const nf = Math.round(2 * FR / STEP) + 1, VF = [];
  for (let i = 0; i < nf; i++) VF.push(Float64Array.from(vec(-FR + i * STEP, Q).flat()));
  const th = [], dth = [];
  for (let i = 0; i < P; i++) { th.push([]); dth.push([]); for (let j = 0; j < P; j++) { th[i][j] = ang(V0[i], V0[j]); dth[i][j] = (ang(Vp[i], Vp[j]) - ang(Vm[i], Vm[j])) / (2 * HF); } }
  const triples = [];
  for (let i = 0; i < P; i++) for (let j = i + 1; j < P; j++) for (let k = j + 1; k < P; k++) triples.push([i, j, k]);
  triples.sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]));
  const { first, end, bins, top, sep, idx, table } = nb, seen = new Set(), needQuick = Q >= 12 ? 6 : Math.min(5, Q), T = new Float64Array(9);
  let best = null, tick = 0;
  for (const tr of triples) {
    if ((++tick & 7) === 0 && expired()) break;
    // ab الضلع الأقصر لأن مرشحيه أقل، وac الأطول لأنه يعيّن البعد البؤري بأدق ما يمكن
    const sides = [[th[tr[0]][tr[1]], 0, 1, 2], [th[tr[0]][tr[2]], 0, 2, 1], [th[tr[1]][tr[2]], 1, 2, 0]].sort((x, y) => x[0] - y[0]);
    if (sides[0][0] < 2.5 * DEG) continue;
    const far = sides[2], a = tr[sides[0][3] === far[1] ? far[2] : far[1]], c = tr[sides[0][3]], b = tr[3 - tr.indexOf(a) - tr.indexOf(c)];
    const hand = dot(cross(V0[a], V0[b]), V0[c]);
    if (Math.abs(hand) < 0.004) continue;
    log.triangles++;
    // أطوال الأضلاع وسماحياتها بوحدة الجدول، ومشتقاتها بالنسبة إلى لوغاريتم البعد البؤري
    const tab = th[a][b] / UNIT, tac = th[a][c] / UNIT, tbc = th[b][c] / UNIT, dab = dth[a][b] / UNIT, dac = dth[a][c] / UNIT, dbc = dth[b][c] / UNIT, t = tol / UNIT;
    const wide = Math.abs(dab) * FR + t, from = Math.max(0, tab - wide), to = Math.min(top, tab + wide), bin0 = Math.floor(from / BIN), slack = Math.min(2 * FR, t / Math.abs(dab));
    if (from > top) continue;
    const e1 = unit([V0[a][0] + V0[c][0], V0[a][1] + V0[c][1], V0[a][2] + V0[c][2]]), e2 = unit([V0[a][0] - V0[c][0], V0[a][1] - V0[c][1], V0[a][2] - V0[c][2]]), e3 = cross(e1, e2);
    for (let A = 0; A < n; A++) {
      const fA = A * bins, s1 = end[A];
      let p = first[fA + bin0];
      while (p < s1 && sep[p] < from) p++;
      for (; p < s1 && sep[p] <= to; p++) {
        const B = idx[p], sab = sep[p], row = B * n, l0 = (sab - tab) / dab;
        // مجال الضلع الأطول الموافق لهذا الضلع الأقصر (المشتقات سالبة: البعد البؤري الأكبر يصغّر الزوايا)
        const lmin = Math.max(-FR, l0 - slack), lmax = Math.min(FR, l0 + slack), lo = tac + dac * lmax - t, hi = tac + dac * lmin + t;
        if (lo > top) continue;
        let q = first[fA + Math.max(0, Math.floor(lo / BIN))];
        while (q < s1 && sep[q] < lo) q++;
        for (; q < s1 && sep[q] <= hi; q++) {
          let l = (sep[q] - tac) / dac;
          l = l > FR ? FR : l < -FR ? -FR : l;
          const C = idx[q], e = table[row + C] - tbc - dbc * l, g = sab - tab - dab * l;
          if (e > t || e < -t || g > t || g < -t) continue;
          const X = J[A], Y = J[B], Z = J[C], h = (X[1] * Y[2] - X[2] * Y[1]) * Z[0] + (X[2] * Y[0] - X[0] * Y[2]) * Z[1] + (X[0] * Y[1] - X[1] * Y[0]) * Z[2];
          if (h * hand < 0) continue;
          log.hypotheses++;
          if (quick(ctx, A, C, e1, e2, e3, VF[Math.round((l + FR) / STEP)], Q, needQuick, limit, cosQuick, T) < needQuick) continue;
          // الفرضية نفسها تتكرر من مثلثات كثيرة، فتُضبط مرة واحدة. T من الكاميرا إلى السماء، ومنقولها R
          const key = [T[2], T[5], T[8], T[0], T[3], T[6]].map((t) => Math.round(t * 60)).join();
          if (seen.has(key)) continue;
          seen.add(key); log.refined++;
          const r = refine(ctx, transpose(T), l, limit);
          if (r && (!best || r.evidence > best.evidence)) best = r;
          if (r?.ok) return r;
        }
      }
    }
  }
  return best;
}

/** يبني الدوران الذي يطابق الضلع الأطول بالنجمين A وB في T، ويعدّ كم نقطة من ألمع Q نقطة يقع عندها نجم */
function quick(ctx, A, B, e1, e2, e3, v, Q, need, limit, cosTol, T) {
  const U = ctx.U, ax = U[3 * A], ay = U[3 * A + 1], az = U[3 * A + 2], bx = U[3 * B], by = U[3 * B + 1], bz = U[3 * B + 2], d = ax * bx + ay * by + az * bz;
  const p = 1 / Math.sqrt(2 + 2 * d), m = 1 / Math.sqrt(2 - 2 * d);
  const x1 = (ax + bx) * p, y1 = (ay + by) * p, z1 = (az + bz) * p, x2 = (ax - bx) * m, y2 = (ay - by) * m, z2 = (az - bz) * m;
  const x3 = y1 * z2 - z1 * y2, y3 = z1 * x2 - x1 * z2, z3 = x1 * y2 - y1 * x2;
  for (let k = 0; k < 3; k++) { T[k] = x1 * e1[k] + x2 * e2[k] + x3 * e3[k]; T[3 + k] = y1 * e1[k] + y2 * e2[k] + y3 * e3[k]; T[6 + k] = z1 * e1[k] + z2 * e2[k] + z3 * e3[k]; }
  let hit = 0;
  for (let i = 0; i < Q && hit + Q - i >= need; i++) {
    const x = v[3 * i], y = v[3 * i + 1], z = v[3 * i + 2];
    if (nearest(ctx, T[0] * x + T[1] * y + T[2] * z, T[3] * x + T[4] * y + T[5] * z, T[6] * x + T[7] * y + T[8] * z, limit, cosTol) >= 0) hit++;
  }
  return hit;
}

/** الضبط النهائي بكل النقاط ونجوم الفهرس كلها، مع الانكسار الجوي حول السمت إن عُرف اتجاه «أعلى» */
function finish(ctx, cat, st, up) {
  const { U } = ctx, count = ctx.points.length, limit = ctx.nStars;
  let zen = null, s = { R: st.R, cam: st.cam, rms: st.rms }, pairs = st.pairs, moved = U;
  for (let it = 0; it < 5; it++) {
    if (up) {
      zen = unit(mulTV(s.R, up));
      moved = new Float64Array(U.length);
      for (let j = 0; j < U.length / 3; j++) { const u = [U[3 * j], U[3 * j + 1], U[3 * j + 2]]; moved.set(dot(u, zen) > -0.05 ? refract(u, zen) : u, 3 * j); }
    }
    const c2 = { ...ctx, U: moved, grid: ctx.grid, lens: st.lens };
    const r = fit(c2, pairs, s, { free: pairs.length < 9 ? 'k1' : 'all', rounds: 3 });
    if (!r) break;
    s = r;
    // إزاحة الانكسار أصغر من مدى خلايا الشبكة، فتبقى الشبكة صالحة للبحث
    pairs = match(c2, s, (pairs.length < 9 ? 0.12 : Math.max(0.035, Math.min(0.1, 4 * s.rms / ctx.f0 / DEG))) * DEG, count, limit);
  }
  const verdict = judge({ ...ctx, U: moved }, s, pairs);
  const list = pairs.map(([i, j]) => { const v = mulMV(s.R, [moved[3 * j], moved[3 * j + 1], moved[3 * j + 2]]), p = ctx.points[i], q = project(s.cam, v); return { point: i, star: cat.groups[j].lead, planet: cat.groups[j].planet?.ar || null, mag: cat.groups[j].mag, x: p.x, y: p.y, dx: p.x - q[0], dy: p.y - q[1], v }; });
  // الكواكب داخل الإطار: لا تدخل في الضبط، بل تُسمى على الصورة
  const planets = ctx.planets.map((b) => { const v = mulMV(s.R, up ? refract(b.u, zen) : b.u), q = project(s.cam, v); return q && q[0] > 0 && q[1] > 0 && q[0] < ctx.W && q[1] < ctx.H ? { ar: b.ar, mag: b.mag, x: q[0], y: q[1], v } : null; }).filter(Boolean);
  const cov = [0, 1, 2].map((a) => [0, 1, 2].map((b) => s.inv[a * 8 + b]));
  return {
    ok: true, part: st.part, R: s.R, cam: s.cam, f35: st.f35, f35fit: s.cam.f / focalPx(1, ctx.W, ctx.H), matches: list, planets, cov, rms: s.rms, zen,
    matched: st.matched, total: st.total, share: st.share, evidence: st.evidence, allMatched: list.filter((m) => !m.planet).length, points: ctx.points.length, verdict: verdict && { matched: verdict.matched, share: verdict.share, evidence: verdict.evidence },
  };
}

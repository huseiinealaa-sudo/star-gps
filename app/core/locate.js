// من اتجاه الكاميرا في السماء واتجاه الجاذبية إلى مكان على الأرض، ثم دمج عدة صور، ودائرة الخطأ، والمحافظة الأرجح.
//
// نموذج الخطأ: قراءة الجاذبية في الهاتف = الاتجاه الصحيح + انحياز ثابت في محاور الهاتف (b) + ميل ثابت بين الكاميرا والحساس (m) + ضوضاء.
// الثابتان يدوران مع الهاتف، فإذا دار ربع دورة بين صورة وأخرى انقلب أثرهما على الموقع، وزال من المتوسط.
// الحل مربعات صغرى موزونة: يساوي المتوسط البسيط تماماً في حالة الأرباع الأربعة، ويبقى صحيحاً إن كان التدوير ناقصاً أو غائباً،
// فتكبر حينها دائرة الخطأ بدل أن تدّعي دقة غير موجودة.
import { DEG, lonOf, latOf, mulTV, solveSym, unit } from './vec.js';
import { placeOf, zenithOf } from './astro.js';
import { EARTH_KM, bearing, compassAr, countryAt, distanceKm, govIndexAt, distIndexAt, nearestBigCity, offset, inRings } from './geo.js';

export const SENSOR = {
  bias: 0.5 * DEG,        // انحياز كل محور. مع misalign يعطي وسيطاً قدره 0.66 درجة، وهو وسيط المدى المتوقع (0.3 إلى 1 درجة)
  misalign: 0.25 * DEG,
  noise: 0.15 * DEG,      // ضوضاء كل صورة في كل محور
  measured: 0.25 * DEG,   // ميل مقيس لاحقاً بحساس الحركة: يضاف خطأ إعادة وضع الهاتف
  clock: 1,               // خطأ الساعة بالثواني
};

/**
 * التصوير باليد: ضوضاء الميل غير معلومة، لأن اليد تهتز بين لحظة قراءة الحساس وبقية التعريض.
 * فلا يُفترض لها رقم، بل تُجرّب كل القيم الآتية، وتُرجَّح بما يقوله تباعد الصور نفسها وبتوقع مبدئي واسع (وسيطه center، وspread انحرافه اللوغاريتمي).
 * صورة واحدة لا تقول شيئاً عن الاهتزاز، فيبقى التوقع المبدئي وحده.
 */
export const HAND = {
  tilt: 15 * DEG,         // هاتف يميل عن الأفقي أكثر من هذا ليس موضوعاً على سطح
  noise: [0.15, 0.22, 0.32, 0.46, 0.68, 1, 1.45, 2.1].map((v) => v * DEG),
  center: 0.5 * DEG, spread: 0.9,
};
/** هل التُقطت الصورة والهاتف مرفوع لا موضوع على سطح؟ up في إطار الكاميرا، ومحورها الثالث نحو المشهد */
export const isHeld = (up) => Math.acos(Math.min(1, Math.abs(up[2]))) > HAND.tilt;

/** مكان صورة واحدة. sol: ناتج solveSky، وup في إطار الكاميرا بعد تصحيح إشارته */
export function placePhoto(sol, up, jd) {
  const zen = unit(mulTV(sol.R, up)), p = placeOf(zen, jd);
  return { ...p, zen };
}

/** أثر خطأ صغير δ في اتجاه «أعلى» (بإطار الكاميرا) على الموقع: كم شرقاً وكم شمالاً */
function shiftRows(R, zen) {
  const a = lonOf(zen), d = latOf(zen), east = [-Math.sin(a), Math.cos(a), 0], north = [-Math.sin(d) * Math.cos(a), -Math.sin(d) * Math.sin(a), Math.cos(d)];
  const toCam = (v) => [0, 1, 2].map((i) => EARTH_KM * (R[3 * i] * v[0] + R[3 * i + 1] * v[1] + R[3 * i + 2] * v[2]));
  return [toCam(east), toCam(north)];
}

/**
 * يدمج صور المكان نفسه. shots: [{ R, up, jd, cov, exposure, measured, held }]. held: صُوّرت باليد.
 * يعيد الموقع ومصفوفة خطئه بالكيلومترات، وأنصاف أقطار الدوائر، وتفاصيل كل صورة.
 */
export function combine(shots, sensor = SENSOR) {
  const each = shots.map((s) => placePhoto(s, s.up, s.jd));
  let ref = each[0];
  // نقطة مرجعية قريبة من الجميع: متوسط متجهات الأماكن
  const mean = each.reduce((v, p) => { const c = Math.cos(p.lat * DEG); return [v[0] + c * Math.cos(p.lon * DEG), v[1] + c * Math.sin(p.lon * DEG), v[2] + Math.sin(p.lat * DEG)]; }, [0, 0, 0]);
  if (Math.hypot(...mean) > 0.01) ref = { lat: latOf(mean) / DEG, lon: lonOf(mean) / DEG };
  const obs = shots.map((s, i) => {
    const km = distanceKm(ref.lat, ref.lon, each[i].lat, each[i].lon), b = bearing(ref.lat, ref.lon, each[i].lat, each[i].lon) * DEG, d = [km * Math.sin(b), km * Math.cos(b)];
    // محورا الشرق والشمال عند النقطة المرجعية نفسها لكل الصور، وإلا دخل تقارب خطوط الطول في المتوسط
    const rows = shiftRows(s.R, zenithOf(ref.lat, ref.lon, s.jd)), u = s.up;
    // m×up = [0 u3 -u2; -u3 0 u1; u2 -u1 0] · m
    const K = rows.map((r) => [...r, r[2] * u[1] - r[1] * u[2], r[0] * u[2] - r[2] * u[0], r[1] * u[0] - r[0] * u[1]]);
    // خطأ ضبط النجوم ω يزيح «أعلى» كما يزيحه الميل بين الكاميرا والحساس
    const held = !!s.held && !s.measured, n = held ? 0 : s.measured ? sensor.measured : sensor.noise, S = [[(n * EARTH_KM) ** 2, 0], [0, (n * EARTH_KM) ** 2]];
    if (s.cov) for (let a = 0; a < 2; a++) for (let c = 0; c < 2; c++) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[a][c] += K[a][3 + i] * s.cov[i][j] * K[c][3 + j];
    return { d, K, S, held };
  });
  const anyHeld = obs.some((o) => o.held);
  const withNoise = (list, hand) => list.map((o) => (o.held ? { ...o, S: [[o.S[0][0] + (hand * EARTH_KM) ** 2, o.S[0][1]], [o.S[1][0], o.S[1][1] + (hand * EARTH_KM) ** 2]] } : o));
  const solveWith = (list) => {
    const n = 8, A = new Float64Array(64), y = new Float64Array(8);
    for (let k = 0; k < 3; k++) { A[(2 + k) * 9] += 1 / sensor.bias ** 2; A[(5 + k) * 9] += 1 / sensor.misalign ** 2; }
    for (const { d, K, S } of list) {
      const det = S[0][0] * S[1][1] - S[0][1] * S[1][0], I = [[S[1][1] / det, -S[0][1] / det], [-S[1][0] / det, S[0][0] / det]];
      const J = [[1, 0, ...K[0]], [0, 1, ...K[1]]];
      for (let a = 0; a < n; a++) for (let p = 0; p < 2; p++) for (let q = 0; q < 2; q++) { y[a] += J[p][a] * I[p][q] * d[q]; for (let b = 0; b < n; b++) A[a * n + b] += J[p][a] * I[p][q] * J[q][b]; }
    }
    const { x, inv, logDet } = solveSym(A, y, n);
    let chi2 = 0, logS = 0;
    const res = list.map(({ d, K, S }) => {
      const r = [0, 1].map((p) => d[p] - x[p] - K[p].reduce((s, k, i) => s + k * x[2 + i], 0)), det = S[0][0] * S[1][1] - S[0][1] * S[1][0];
      const c = (S[1][1] * r[0] * r[0] - 2 * S[0][1] * r[0] * r[1] + S[0][0] * r[1] * r[1]) / det;
      chi2 += c; logS += Math.log(det);
      return { r, c };
    });
    for (let k = 0; k < 3; k++) chi2 += (x[2 + k] / sensor.bias) ** 2 + (x[5 + k] / sensor.misalign) ** 2;
    return { x, cov: [[inv[0], inv[1]], [inv[n], inv[n + 1]]], res, chi2, dof: 2 * list.length - 2, fit: -(chi2 + logS + logDet) / 2 };
  };
  // مع التصوير باليد: حل لكل مقدار اهتزاز ممكن، ثم خليط الحلول بأوزانها. تباين الخليط يضم تباعد الحلول عن متوسطها
  const solve = (list) => {
    if (!list.some((o) => o.held)) return solveWith(list);
    const all = HAND.noise.map((hand) => { const r = solveWith(withNoise(list, hand)); return { ...r, hand, w: r.fit - (Math.log(hand / HAND.center) / HAND.spread) ** 2 / 2 }; });
    const top = Math.max(...all.map((r) => r.w)), sum = all.reduce((s, r) => s + (r.w = Math.exp(r.w - top)), 0), x = all[0].x.map((_, i) => all.reduce((s, r) => s + r.w * r.x[i], 0) / sum);
    const cov = [0, 1].map((a) => [0, 1].map((b) => all.reduce((s, r) => s + r.w * (r.cov[a][b] + (r.x[a] - x[a]) * (r.x[b] - x[b])), 0) / sum)), hand = Math.sqrt(all.reduce((s, r) => s + r.w * r.hand ** 2, 0) / sum);
    // التوافق يُقاس بأوسع اهتزاز ممكن: ما لا يفسره هو وحده صورة شاذة، لا يد مهتزة
    const wide = all[all.length - 1];
    return { x, cov, chi2: wide.chi2, dof: wide.dof, hand };
  };

  // صورة شاذة وحيدة بين ثلاث فأكثر تُستبعد، ويُذكر ذلك للمستخدم
  let used = obs.map((_, i) => i), out = solve(obs), dropped = [];
  if (obs.length >= 3 && tooFar(out)) {
    let best = null;
    for (const k of used) { const l = used.filter((i) => i !== k), r = solve(l.map((i) => obs[i])); if (!best || r.chi2 < best.r.chi2) best = { k, l, r }; }
    if (!tooFar(best.r) && out.chi2 - best.r.chi2 > 20) { dropped = [best.k]; used = best.l; out = best.r; }
  }
  const consistent = !tooFar(out);
  const place = offset(ref.lat, ref.lon, out.x[0], out.x[1]), cosLat = Math.cos(place.lat * DEG);
  // خطأ الوقت مشترك بين الصور فلا يصغّره المتوسط: كل ثانية تزيح خط الطول 15 ثانية قوسية
  const exposure = Math.max(0, ...used.map((i) => shots[i].exposure || 0)), sigT = Math.hypot(sensor.clock, exposure / Math.sqrt(12)), east = sigT * 15.041 / 3600 * DEG * EARTH_KM * cosLat;
  let cov = [[out.cov[0][0] + east * east, out.cov[0][1]], [out.cov[1][0], out.cov[1][1]]];
  const fromMean = each.map((p) => distanceKm(place.lat, place.lon, p.lat, p.lon));
  // صور لا تتفق على مكان واحد: أيها الصحيح غير معلوم، فتتسع الدائرة حتى تشمل مواقعها كلها
  if (!consistent) { const k = Math.max(1, 1.2 * Math.max(...used.map((i) => fromMean[i])) / radiusFor(cov, 0.95)) ** 2; cov = cov.map((r) => r.map((v) => v * k)); }
  // نصيب الانحياز من الخطأ: ما يزول لو دُوّر الهاتف
  const K0 = obs[used[0]].K, alone = [0, 1].reduce((s, a) => s + K0[a].reduce((q, k, i) => q + (k * (i < 3 ? sensor.bias : sensor.misalign)) ** 2, 0), 0);
  const noiseOnly = withNoise(used.map((i) => obs[i]), out.hand || 0).reduce((s, o) => s + (o.S[0][0] + o.S[1][1]), 0) / used.length ** 2, biasLeft = Math.sqrt(Math.max(0, out.cov[0][0] + out.cov[1][1] - noiseOnly) / alone);
  const simple = used.reduce((s, i) => [s[0] + obs[i].d[0] / used.length, s[1] + obs[i].d[1] / used.length], [0, 0]);
  return {
    ...place, cov, r50: radiusFor(cov, 0.5), r95: radiusFor(cov, 0.95), consistent, dropped, biasLeft: Math.min(1, biasLeft), chi2: out.chi2, dof: out.dof,
    held: anyHeld, hand: anyHeld ? out.hand / DEG : null,
    simple: offset(ref.lat, ref.lon, simple[0], simple[1]),
    bias: { b: [out.x[2], out.x[3], out.x[4]].map((v) => v / DEG), m: [out.x[5], out.x[6], out.x[7]].map((v) => v / DEG) },
    photos: each.map((p, i) => ({ lat: p.lat, lon: p.lon, fromMean: fromMean[i], dropped: dropped.includes(i) })),
  };
}

/** هل تتباعد الصور أكثر مما يفسره الانحياز والضوضاء؟ (احتمال أقل من واحد في الألف تقريباً) */
const tooFar = ({ chi2, dof }) => dof > 0 && chi2 > dof + 3.3 * Math.sqrt(2 * dof) + 5;

/** نصف قطر الدائرة التي تحوي الموقع باحتمال p، لتوزيع طبيعي مركزه الدائرة وقد يكون بيضوياً */
export function radiusFor(cov, p) {
  const t = (cov[0][0] + cov[1][1]) / 2, d = Math.hypot((cov[0][0] - cov[1][1]) / 2, cov[0][1]), a = t + d, b = Math.max(t - d, 1e-3 * a);
  const inside = (r) => { let s = 0; const N = a > 50 * b ? 400 : 90; for (let i = 0; i < N; i++) { const q = (i + 0.5) * Math.PI / N, k = Math.cos(q) ** 2 / a + Math.sin(q) ** 2 / b; s += (1 - Math.exp(-r * r * k / 2)) / k; } return s / N / Math.sqrt(a * b); };
  let lo = 0, hi = 6 * Math.sqrt(a);
  for (let i = 0; i < 32; i++) { const m = (lo + hi) / 2; if (inside(m) < p) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

/** نقاط موزعة بانتظام على التوزيع الطبيعي للموقع (تسلسل ثابت، فالنتيجة لا تتغير من مرة إلى أخرى) */
export function* spread(res, n) {
  const a = Math.sqrt(res.cov[0][0]), b = res.cov[0][1] / a, c = Math.sqrt(Math.max(0, res.cov[1][1] - b * b)), G = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) { const r = Math.sqrt(-2 * Math.log(1 - (i + 0.5) / n)), x = r * Math.cos(i * G), y = r * Math.sin(i * G); yield offset(res.lat, res.lon, a * x, b * x + c * y); }
}

/**
 * وصف الموقع: الدولة، والمحافظة الأرجح ونسبة الثقة بها، والقضاء، وأقرب مدينة كبيرة، والمدن داخل دائرة الخطأ.
 * نسبة الثقة هي احتمال وقوع المكان الحقيقي داخل المحافظة، محسوباً على توزيع الخطأ كله لا على النقطة وحدها.
 */
export function describe(res, maps, n = 3000) {
  const gov = new Map(), dist = new Map(), land = new Map();
  const add = (m, k) => m.set(k, (m.get(k) || 0) + 1 / n);
  const near = maps.countries.filter((c) => c.a3 !== 'IRQ' && c.bounds[0] - 1 < res.lon + 40 && c.bounds[2] + 1 > res.lon - 40);
  for (const p of spread(res, n)) {
    if (inRings(maps.outline, p.lon, p.lat)) { add(land, maps.iraqIndex); const g = govIndexAt(maps, p.lat, p.lon), d = distIndexAt(maps, p.lat, p.lon); if (g >= 0) add(gov, g); if (d >= 0) add(dist, d); } else {
      const c = near.find((x) => inRings(x, p.lon, p.lat)) || countryAt(maps, p.lat, p.lon);
      add(land, c ? maps.countries.indexOf(c) : -1);
    }
  }
  const sorted = (m, f) => [...m].sort((a, b) => b[1] - a[1]).map(([i, p]) => ({ i, p, ...f(i) }));
  const reach = (list, all) => list.map((c) => ({ ...c, km: distanceKm(res.lat, res.lon, c.lat, c.lon) })).filter((c) => c.km <= res.r95 && (all || c.c !== maps.iraqIndex)).sort((a, b) => a.km - b.km);
  const govs = sorted(gov, (i) => ({ ar: maps.gov[i].ar })), lands = sorted(land, (i) => ({ ar: i < 0 ? 'البحر' : maps.countries[i].ar, a3: i < 0 ? null : maps.countries[i].a3 }));
  const g0 = govIndexAt(maps, res.lat, res.lon), d0 = distIndexAt(maps, res.lat, res.lon), c0 = countryAt(maps, res.lat, res.lon);
  return {
    // مركز الدائرة نفسه: قد يقع في محافظة صغيرة، والأرجح جارتها الواسعة، حين تكون الدائرة كبيرة
    centre: { gov: g0 < 0 ? null : maps.gov[g0].ar, dist: d0 < 0 ? null : maps.dist[d0].ar, country: c0 ? c0.ar : null },
    gov: govs, dist: sorted(dist, (i) => ({ ar: maps.dist[i].ar, gov: maps.gov[maps.dist[i].g].ar })), countries: lands,
    inIraq: land.get(maps.iraqIndex) || 0,
    city: nearestBigCity(maps, res.lat, res.lon),
    cities: [...reach(maps.cities, true), ...reach(maps.worldCities, false)].sort((a, b) => a.km - b.km).map((c) => ({ ar: c.ar, lat: c.lat, lon: c.lon, km: c.km, rank: c.rank ?? (c.cap ? 1 : 3), gov: c.g === undefined ? null : maps.gov[c.g].ar, country: maps.countries[c.c]?.ar || '', near: c.km <= res.r50, dir: compassAr(bearing(res.lat, res.lon, c.lat, c.lon)) })),
  };
}

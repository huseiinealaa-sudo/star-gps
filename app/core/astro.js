// الحسابات الفلكية: الزمن النجمي، المبادرة، الترنح، الزيغ، الانكسار، ومواقع الكواكب.
// كل الزوايا بالراديان ما لم يُذكر غير ذلك. الإطار «إطار التاريخ» هو خط الاستواء والاعتدال الحقيقيان لتاريخ الصورة.
import { DEG, R1, R2, R3, mulMM, mulMV, unit, add, dot, sph, lonOf, latOf, wrap180, wrap360, norm } from './vec.js';

const AS = DEG / 3600;                 // ثانية قوسية
const TAU = 2 * Math.PI;
export const J2000 = 2451545.0;
const TT_MINUS_UTC = 69.184;           // ثابت منذ 2017، وأثر تغيره على المبادرة مهمل

/** اليوم اليولياني من الزمن العالمي بالميلي ثانية */
export const julian = (utcMs) => utcMs / 86400000 + 2440587.5;
const centuriesTT = (jd) => (jd + TT_MINUS_UTC / 86400 - J2000) / 36525;

/** ميل دائرة البروج المتوسط */
const obliquity = (t) => (84381.406 - 46.836769 * t - 0.0001831 * t * t) * AS;

/** الترنح: الحدود الرئيسة، بدقة نصف ثانية قوسية تقريباً */
export function nutation(t) {
  const om = (125.04452 - 1934.136261 * t) * DEG;
  const L = (280.4665 + 36000.7698 * t) * DEG, Lm = (218.3165 + 481267.8813 * t) * DEG;
  return {
    dpsi: (-17.2 * Math.sin(om) - 1.32 * Math.sin(2 * L) - 0.23 * Math.sin(2 * Lm) + 0.21 * Math.sin(2 * om)) * AS,
    deps: (9.2 * Math.cos(om) + 0.57 * Math.cos(2 * L) + 0.1 * Math.cos(2 * Lm) - 0.09 * Math.cos(2 * om)) * AS,
  };
}

/** المبادرة وحدها من J2000 إلى التاريخ (IAU 2006) */
export function precessionMatrix(jd) {
  const t = centuriesTT(jd);
  const zeta = (2.650545 + t * (2306.083227 + t * (0.2988499 + t * 0.01801828))) * AS;
  const z = (-2.650545 + t * (2306.077181 + t * (1.0927348 + t * 0.01826837))) * AS;
  const th = t * (2004.191903 + t * (-0.4294934 - t * 0.04182264)) * AS;
  return mulMM(R3(-z), mulMM(R2(th), R3(-zeta)));
}

/** من J2000 إلى إطار التاريخ الحقيقي: مبادرة ثم ترنح */
export function precessionNutation(jd) {
  const t = centuriesTT(jd), { dpsi, deps } = nutation(t), eps = obliquity(t);
  const N = mulMM(R1(-(eps + deps)), mulMM(R3(-dpsi), R1(eps)));
  return mulMM(N, precessionMatrix(jd));
}

/** زمن غرينتش النجمي الظاهري بالراديان */
export function gast(jd) {
  const t = centuriesTT(jd), du = jd - J2000;
  const era = TAU * (0.7790572732640 + 0.00273781191135448 * du + (du % 1));
  const gmst = era + (0.014506 + t * (4612.156534 + t * 1.3915817)) * AS;
  const { dpsi, deps } = nutation(t);
  return ((gmst + dpsi * Math.cos(obliquity(t) + deps)) % TAU + TAU) % TAU;
}

/** عناصر مدار الشمس الظاهري: الطول الحقيقي والبعد */
function sun(t) {
  const M = (357.52911 + 35999.05029 * t) * DEG, e = 0.016708634 - 0.000042037 * t;
  const C = (1.914602 - 0.004817 * t) * Math.sin(M) + 0.019993 * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M);
  const lon = (280.46646 + 36000.76983 * t + C) * DEG;
  return { lon, e, peri: (282.93735 + 1.71946 * t) * DEG, r: 1.000001018 * (1 - e * e) / (1 + e * Math.cos(M + C * DEG)) };
}

/** سرعة الأرض منسوبة إلى سرعة الضوء، في إطار التاريخ. تُجمع مع اتجاه النجم فينتج الزيغ السنوي */
export function earthVelocity(jd) {
  const t = centuriesTT(jd), s = sun(t), k = 20.49552 * AS, eps = obliquity(t);
  const p = s.peri + Math.PI;          // حضيض الأرض
  const x = k * (Math.sin(s.lon) - s.e * Math.sin(p)), y = k * (-Math.cos(s.lon) + s.e * Math.cos(p));
  return [x, y * Math.cos(eps), y * Math.sin(eps)];
}

/**
 * الاتجاهات الظاهرية لنجوم الفهرس في إطار التاريخ: حركة ذاتية، ثم مبادرة وترنح، ثم زيغ.
 * options تسمح بإيقاف خطوة لأغراض الاختبار والتشخيص فقط.
 */
export function apparentStars(cat, jd, { precession = true, properMotion = true, aberration = true } = {}) {
  const n = cat.n, out = new Float64Array(3 * n), P = precession ? precessionNutation(jd) : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const v = aberration ? earthVelocity(jd) : [0, 0, 0], yr = properMotion ? (jd - J2000) / 365.25 : 0, mas = AS / 1000;
  for (let i = 0; i < n; i++) {
    const de = cat.de[i] * DEG, ra = cat.ra[i] * DEG;
    const d2 = de + cat.pmde[i] * mas * yr, r2 = ra + cat.pmra[i] * mas * yr / Math.cos(de);
    const u = unit(add(mulMV(P, sph(r2, d2)), v));
    out[3 * i] = u[0]; out[3 * i + 1] = u[1]; out[3 * i + 2] = u[2];
  }
  return out;
}

/** مقدار الانكسار الجوي بالراديان عند ارتفاع حقيقي h (صيغة Saemundsson) لضغط 1010 وحرارة 10 مئوية */
export function refraction(h) {
  const d = Math.max(h / DEG, -1.9);
  return Math.max(0, 1.02 / Math.tan((d + 10.3 / (d + 5.11)) * DEG)) / 60 * DEG;
}

/** يرفع اتجاهاً نحو السمت بمقدار الانكسار. كلا المتجهين في الإطار نفسه */
export function refract(u, zen) {
  const c = Math.max(-1, Math.min(1, dot(u, zen))), h = Math.asin(c), s = Math.sqrt(1 - c * c);
  if (s < 1e-9) return u;
  const r = refraction(h), z2 = Math.PI / 2 - h - r;
  const t = [(u[0] - c * zen[0]) / s, (u[1] - c * zen[1]) / s, (u[2] - c * zen[2]) / s];
  const a = Math.cos(z2), b = Math.sin(z2);
  return [a * zen[0] + b * t[0], a * zen[1] + b * t[1], a * zen[2] + b * t[2]];
}

/** السمت في إطار التاريخ لمكان وزمن معلومين (بالدرجات) */
export const zenithOf = (latDeg, lonDeg, jd) => sph(lonDeg * DEG + gast(jd), latDeg * DEG);

/** المعادلة الأساس: ميل السمت هو خط العرض، ومطلعه ناقص زمن غرينتش النجمي هو خط الطول */
export const placeOf = (zen, jd) => ({ lat: latOf(zen) / DEG, lon: wrap180((lonOf(zen) - gast(jd)) / DEG) });

/** مصفوفة من إطار التاريخ إلى محاور الشرق والشمال والأعلى لمكان معلوم */
export function skyToENU(latDeg, lonDeg, jd) {
  const a = lonDeg * DEG + gast(jd), p = latDeg * DEG, ca = Math.cos(a), sa = Math.sin(a), cp = Math.cos(p), sp = Math.sin(p);
  return [-sa, ca, 0, -sp * ca, -sp * sa, cp, cp * ca, cp * sa, sp];
}

/** ارتفاع وسمت (من الشمال نحو الشرق) بالدرجات */
export function altaz(u, latDeg, lonDeg, jd, { refracted = false } = {}) {
  const zen = zenithOf(latDeg, lonDeg, jd), e = mulMV(skyToENU(latDeg, lonDeg, jd), refracted ? refract(u, zen) : u);
  return { alt: Math.atan2(e[2], Math.hypot(e[0], e[1])) / DEG, az: wrap360(Math.atan2(e[0], e[1]) / DEG) };
}

// عناصر مدارات الكواكب (Paul Schlyter)، بدقة دقيقتين قوسيتين تقريباً. الزوايا بالدرجات وd أيام من 2000 يناير 0
const PLANETS = [
  ['عطارد', 48.3313, 3.24587e-5, 7.0047, 5e-8, 29.1241, 1.01444e-5, 0.387098, 0.205635, 5.59e-10, 168.6562, 4.0923344368, -0.36],
  ['الزهرة', 76.6799, 2.4659e-5, 3.3946, 2.75e-8, 54.891, 1.38374e-5, 0.72333, 0.006773, -1.302e-9, 48.0052, 1.6021302244, -4.34],
  ['المريخ', 49.5574, 2.11081e-5, 1.8497, -1.78e-8, 286.5016, 2.92961e-5, 1.523688, 0.093405, 2.516e-9, 18.6021, 0.5240207766, -1.51],
  ['المشتري', 100.4542, 2.76854e-5, 1.303, -1.557e-7, 273.8777, 1.64505e-5, 5.20256, 0.048498, 4.469e-9, 19.895, 0.0830853001, -9.25],
  ['زحل', 113.6634, 2.3898e-5, 2.4886, -1.081e-7, 339.3939, 2.97661e-5, 9.55475, 0.055546, -9.499e-9, 316.967, 0.0334442282, -9.0],
];

function orbit(N, i, w, a, e, M) {
  let E = M + e * Math.sin(M) * (1 + e * Math.cos(M));
  for (let k = 0; k < 8; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const r = Math.hypot(x, y), u = Math.atan2(y, x) + w;
  return { lon: Math.atan2(Math.sin(u) * Math.cos(i), Math.cos(u)) + N, lat: Math.asin(Math.sin(u) * Math.sin(i)), r };
}

/**
 * الكواكب المرئية بالعين والشمس والقمر: اتجاه في إطار التاريخ وقدر تقريبي.
 * إن عُرف السمت (zen) صُحح اختلاف منظر القمر، ومقداره درجة كاملة عند الأفق.
 */
export function solarSystem(jd, zen = null) {
  const t = centuriesTT(jd), d = jd + TT_MINUS_UTC / 86400 - 2451543.5, s = sun(t), eps = obliquity(t) + nutation(t).deps;
  const toEq = (v) => [v[0], v[1] * Math.cos(eps) - v[2] * Math.sin(eps), v[1] * Math.sin(eps) + v[2] * Math.cos(eps)];
  const S = [s.r * Math.cos(s.lon), s.r * Math.sin(s.lon), 0], v = earthVelocity(jd), out = [];
  const Mj = (19.895 + 0.0830853001 * d) * DEG, Ms = (316.967 + 0.0334442282 * d) * DEG;
  for (const [ar, N, N1, i, i1, w, w1, a, e, e1, M, M1, H] of PLANETS) {
    const p = orbit((N + N1 * d) * DEG, (i + i1 * d) * DEG, (w + w1 * d) * DEG, a, e + e1 * d, wrap360(M + M1 * d) * DEG);
    if (ar === 'المشتري') {
      p.lon += (-0.332 * Math.sin(2 * Mj - 5 * Ms - 67.6 * DEG) - 0.056 * Math.sin(2 * Mj - 2 * Ms + 21 * DEG) + 0.042 * Math.sin(3 * Mj - 5 * Ms + 21 * DEG)
        - 0.036 * Math.sin(Mj - 2 * Ms) + 0.022 * Math.cos(Mj - Ms) + 0.023 * Math.sin(2 * Mj - 3 * Ms + 52 * DEG) - 0.016 * Math.sin(Mj - 5 * Ms - 69 * DEG)) * DEG;
    } else if (ar === 'زحل') {
      p.lon += (0.812 * Math.sin(2 * Mj - 5 * Ms - 67.6 * DEG) - 0.229 * Math.cos(2 * Mj - 4 * Ms - 2 * DEG) + 0.119 * Math.sin(Mj - 2 * Ms - 3 * DEG)
        + 0.046 * Math.sin(2 * Mj - 6 * Ms - 69 * DEG) + 0.014 * Math.sin(Mj - 3 * Ms + 32 * DEG)) * DEG;
      p.lat += (-0.02 * Math.cos(2 * Mj - 4 * Ms - 2 * DEG) + 0.018 * Math.sin(2 * Mj - 6 * Ms - 49 * DEG)) * DEG;
    }
    const h = sph(p.lon, p.lat), g = [h[0] * p.r + S[0], h[1] * p.r + S[1], h[2] * p.r + S[2]], D = norm(g);
    const phase = Math.acos(Math.max(-1, Math.min(1, (p.r * p.r + D * D - s.r * s.r) / (2 * p.r * D)))) / DEG;
    const ph = ar === 'عطارد' ? 0.027 * phase : ar === 'الزهرة' ? 0.013 * phase : ar === 'المريخ' ? 0.016 * phase : 0.014 * phase * (ar === 'زحل' ? 3 : 1);
    out.push({ ar, kind: 'planet', u: unit(add(unit(toEq(g)), v)), mag: H + 5 * Math.log10(p.r * D) + ph });
  }
  out.push({ ar: 'الشمس', kind: 'sun', u: unit(toEq(S)), mag: -26.7 });
  const mo = moon(d, s.lon), dir = toEq(sph(mo.lon, mo.lat));
  out.push({ ar: 'القمر', kind: 'moon', u: unit(zen ? add([dir[0] * mo.r, dir[1] * mo.r, dir[2] * mo.r], zen, -1) : dir), mag: -10 });
  return out;
}

function moon(d, sunLon) {
  const N = (125.1228 - 0.0529538083 * d) * DEG, w = (318.0634 + 0.1643573223 * d) * DEG, M = wrap360(115.3654 + 13.0649929509 * d) * DEG;
  const p = orbit(N, 5.1454 * DEG, w, 60.2666, 0.0549, M);
  const Msun = (356.047 + 0.9856002585 * d) * DEG, L = N + w + M, D = L - sunLon, F = L - N, k = DEG;
  p.lon += (-1.274 * Math.sin(M - 2 * D) + 0.658 * Math.sin(2 * D) - 0.186 * Math.sin(Msun) - 0.059 * Math.sin(2 * M - 2 * D) - 0.057 * Math.sin(M - 2 * D + Msun)
    + 0.053 * Math.sin(M + 2 * D) + 0.046 * Math.sin(2 * D - Msun) + 0.041 * Math.sin(M - Msun) - 0.035 * Math.sin(D) - 0.031 * Math.sin(M + Msun)) * k;
  p.lat += (-0.173 * Math.sin(F - 2 * D) - 0.055 * Math.sin(M - F - 2 * D) - 0.046 * Math.sin(M + F - 2 * D) + 0.033 * Math.sin(F + 2 * D) + 0.017 * Math.sin(2 * M + F)) * k;
  p.r += -0.58 * Math.cos(M - 2 * D) - 0.46 * Math.cos(2 * D);      // بأنصاف أقطار الأرض
  return p;
}

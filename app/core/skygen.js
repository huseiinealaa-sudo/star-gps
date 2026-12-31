// مولّد صور سماء بالبكسل: نجوم الفهرس في مواقعها الظاهرية، مع انكسار ودوران أثناء التعريض وتشوه عدسة
// وضوضاء ووهج خلفية ونجوم ناقصة ونقاط كاذبة. تستخدمه «السماء التجريبية» والاختبارات.
import { DEG, mulMM, mulMV, dot } from './vec.js';
import { apparentStars, refract, skyToENU, zenithOf, solarSystem } from './astro.js';
import { project } from './camera.js';

/** مولّد أعداد عشوائية ثابت التسلسل (mulberry32) */
export function makeRng(seed) {
  let s = seed >>> 0, spare = null;
  const u = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => {
    if (spare !== null) { const g = spare; spare = null; return g; }
    const r = Math.sqrt(-2 * Math.log(1 - u())), a = 2 * Math.PI * u();
    spare = r * Math.sin(a);
    return r * Math.cos(a);
  };
  return { u, gauss, range: (a, b) => a + (b - a) * u(), int: (n) => Math.floor(u() * n) };
}

/** مصفوفة من (شرق، شمال، أعلى) إلى إطار الكاميرا الخام: ارتفاع المحور واتجاهه ودوران الصورة حوله، بالدرجات */
export function attitude(alt, az, roll) {
  const a = alt * DEG, z = az * DEG, r = roll * DEG;
  const f = [Math.cos(a) * Math.sin(z), Math.cos(a) * Math.cos(z), Math.sin(a)], s = [Math.cos(z), -Math.sin(z), 0];
  const d = [f[1] * s[2] - f[2] * s[1], f[2] * s[0] - f[0] * s[2], f[0] * s[1] - f[1] * s[0]];
  const c = Math.cos(r), q = Math.sin(r);
  return [c * s[0] + q * d[0], c * s[1] + q * d[1], c * s[2] + q * d[2], c * d[0] - q * s[0], c * d[1] - q * s[1], c * d[2] - q * s[2], f[0], f[1], f[2]];
}

/** لون النجم من مؤشره اللوني، بسطوع كلي ثابت */
function starColor(bv) {
  const t = Math.max(-0.3, Math.min(1.8, Number.isFinite(bv) ? bv : 0.6));
  const r = t < 0.4 ? 0.8 + 0.28 * (t + 0.3) : 1, b = t < 0.2 ? 1 : 1 - 0.36 * (t - 0.2), g = 0.93 - 0.1 * Math.abs(t - 0.45);
  const l = (r + 2 * g + b) / 4;
  return [r / l, g / l, b / l];
}

const NOISE_N = 1 << 20;
let noiseTable = null;
/** جدول ضوضاء انحرافها المعياري 1، نصفها أبيض ونصفها مترابط بين البكسلات المتجاورة كما يخرج من منقّي الهاتف */
function noise() {
  if (noiseTable) return noiseTable;
  const r = makeRng(12345), w = new Float32Array(NOISE_N), t = new Float32Array(NOISE_N);
  for (let i = 0; i < NOISE_N; i++) w[i] = r.gauss();
  let v = 0;
  for (let i = 0; i < NOISE_N; i++) { t[i] = 0.8 * w[i] + 0.45 * (w[(i + 1) % NOISE_N] + w[(i + NOISE_N - 1) % NOISE_N]) * 0.94; v += t[i] * t[i]; }
  const k = 1 / Math.sqrt(v / NOISE_N);
  for (let i = 0; i < NOISE_N; i++) t[i] *= k;
  return (noiseTable = t);
}

const BETA = 2.8, MOFFAT = 2 * Math.sqrt(2 ** (1 / BETA) - 1);

/** يرسم نقطة ضوئية (Moffat) على امتداد مسارها. flux: مجموع السطوع بوحدة درجة رمادية × بكسل */
function stamp(rgba, W, H, path, flux, fwhm, color) {
  const al = fwhm / MOFFAT, i0 = flux * (BETA - 1) / (Math.PI * al * al) / path.length;
  const rad = Math.min(60, Math.ceil(al * Math.sqrt(Math.max(1, Math.max(1, i0 * path.length / 0.15) ** (1 / BETA) - 1))) + 2);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of path) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  x0 = Math.max(0, Math.floor(x0 - rad)); y0 = Math.max(0, Math.floor(y0 - rad)); x1 = Math.min(W - 1, Math.ceil(x1 + rad)); y1 = Math.min(H - 1, Math.ceil(y1 + rad));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    let v = 0;
    for (const [px, py] of path) {
      const dx = x + 0.5 - px, dy = y + 0.5 - py, q = 1 + (dx * dx + dy * dy) / (al * al);
      v += i0 / (q * q * Math.pow(q, BETA - 2));
    }
    const k = 4 * (y * W + x);
    rgba[k] += v * color[0]; rgba[k + 1] += v * color[1]; rgba[k + 2] += v * color[2];
  }
}

/**
 * يولّد الصورة. الحقول:
 *  W,H, cat, jd, lat, lon, alt, az, roll, cam:{f,cx,cy,k1,k2}
 *  limit: القدر الذي تبلغ عنده نسبة الإشارة إلى الضوضاء 8   sigma: ضوضاء البكسل   level: سطوع الخلفية
 *  fwhm: عرض النجم بالبكسل   exposure: التعريض بالثواني   missing: نسبة النجوم المحجوبة
 *  falsePoints: عدد النقاط الكاذبة، أو falseShare: نسبتها إلى النجوم المرئية (وتضاف نقطة واحدة دائماً)
 *  gradient, vignette, glows, hot, ground: مؤثرات إضافية     randomPoints: صورة نقاط عشوائية بلا نجوم
 * يعيد { rgba, W, H, truth }. الحقيقة لأغراض الاختبار والعرض فقط ولا تصل إلى الحساب.
 */
export function renderSky(o) {
  const { W, H, cat, jd, lat, lon, cam } = o, rng = makeRng(o.seed ?? 1), n = noise();
  const rgba = new Uint8ClampedArray(4 * W * H), M = attitude(o.alt, o.az, o.roll), tint = o.tint || [0.92, 0.98, 1.12];

  // الخلفية: تدرج خطي وتعتيم الأطراف وبقع وهج واسعة، ثم الضوضاء
  const { level = 20, sigma = 2.5, gradient = [0, 0], vignette = 0, glows = [] } = o, R2 = (W * W + H * H) / 4;
  const row = new Float32Array(W);
  for (let y = 0; y < H; y++) {
    const dy = y - H / 2;
    row.fill(0);
    for (const g of glows) {
      const ey = (y - g.y) / g.s, a = g.a * Math.exp(-0.5 * ey * ey);
      if (a > 0.05) for (let x = 0; x < W; x++) { const ex = (x - g.x) / g.s; row[x] += ex * ex < 16 ? a * Math.exp(-0.5 * ex * ex) : 0; }
    }
    const shift = rng.int(NOISE_N - W), by = level * (1 + gradient[1] * dy / H);
    for (let x = 0, k = 4 * y * W; x < W; x++, k += 4) {
      const dx = x - W / 2, b = (by + level * gradient[0] * dx / W + row[x]) * (1 - vignette * (dx * dx + dy * dy) / R2), e = sigma * n[shift + x];
      rgba[k] = b * tint[0] + e; rgba[k + 1] = b * tint[1] + e; rgba[k + 2] = b * tint[2] + e; rgba[k + 3] = 255;
    }
  }

  // موضع كل نجم خلال التعريض
  const steps = Math.max(1, Math.min(7, Math.ceil((o.exposure || 0) / 2))), times = [];
  for (let i = 0; i < steps; i++) times.push(jd + ((i + 0.5) / steps - 0.5) * (o.exposure || 0) / 86400);
  const T = times.map((t) => ({ R: mulMM(M, skyToENU(lat, lon, t)), zen: zenithOf(lat, lon, t) }));
  const pathOf = (u) => {
    const out = [];
    for (const t of T) { const p = dot(u, t.zen) > -0.02 && project(cam, mulMV(t.R, refract(u, t.zen))); if (!p) return null; out.push(p); }
    return out;
  };
  const fwhm = o.fwhm || 3, trail = 15 * (o.exposure || 0) / 206265 * cam.f, wide = Math.sqrt(fwhm * fwhm + 0.5 * trail * trail);
  // تدفق نجم قدره limit بحيث تكون نسبة إشارته إلى الضوضاء 8 بعد مرشح مطابق.
  // المعامل 2.2 معايَر بالقياس، وسببه ذيل Moffat العريض وترابط الضوضاء بين البكسلات.
  const f0 = 8 * sigma * Math.sqrt(4 * Math.PI) * (wide / 2.355) * 2.2;
  const stars = apparentStars(cat, jd), truth = { stars: [], planets: [], fakes: [], visible: 0, up: [M[2], M[5], M[8]], M };
  const place = (u, mag, bv, put) => {
    const path = pathOf(u);
    if (!path) return;
    const mid = path[path.length >> 1], [x, y] = path.length % 2 ? mid : [(mid[0] + path[path.length / 2 - 1][0]) / 2, (mid[1] + path[path.length / 2 - 1][1]) / 2];
    if (x < -40 || y < -40 || x > W + 40 || y > H + 40) return;
    const sinAlt = Math.max(0.05, dot(u, T[T.length >> 1].zen)), m = mag + 0.2 * (1 / sinAlt - 1);      // خفوت الضوء قرب الأفق
    const flux = f0 * 10 ** (-0.4 * (m - o.limit)), sky = !o.ground || y < o.ground.line(x) - 6;
    if (flux < f0 * 0.05 || !sky) return;
    put({ x, y, snr: 8 * flux / f0, path, flux, bv });
  };
  if (!o.randomPoints) {
    for (let i = 0; i < cat.n; i++) {
      const drop = rng.u() < (o.missing || 0), jitter = 0.12 * rng.gauss();
      place([stars[3 * i], stars[3 * i + 1], stars[3 * i + 2]], cat.mag[i] + jitter, cat.bv[i], (s) => { if (!drop) { stamp(rgba, W, H, s.path, s.flux, fwhm, starColor(s.bv)); } truth.stars.push({ i, x: s.x, y: s.y, snr: s.snr, drop }); });
    }
    if (o.planets !== false) for (const b of solarSystem(jd, T[T.length >> 1].zen)) {
      if (b.kind !== 'planet') continue;
      place(b.u, b.mag, 0.7, (s) => { stamp(rgba, W, H, s.path, s.flux, fwhm, starColor(0.7)); truth.planets.push({ ar: b.ar, x: s.x, y: s.y, snr: s.snr }); });
    }
  }
  // نقاط كاذبة سطوعها من توزيع سطوع النجوم المرئية نفسه، فقد تكون من ألمع النقاط
  const seen = truth.stars.filter((s) => !s.drop && s.snr >= 8 && s.x > 0 && s.y > 0 && s.x < W && s.y < H);
  const fakes = (o.falsePoints || 0) + (o.falseShare === undefined ? 0 : 1 + Math.round(o.falseShare * seen.length));
  truth.visible = seen.length;
  for (let k = 0; k < fakes; k++) {
    const snr = seen.length ? seen[rng.int(seen.length)].snr * 10 ** rng.range(-0.2, 0.2) : 8 * 10 ** (0.4 * 2.2 * rng.u() ** 2.2 * 2);
    const x = rng.range(0, W), y = rng.range(0, H);
    stamp(rgba, W, H, [[x, y]], f0 * snr / 8, fwhm, starColor(rng.range(-0.2, 1.6)));
    truth.fakes.push({ x, y, snr });
  }
  for (let k = 0; k < (o.hot || 0); k++) { const p = 4 * rng.int(W * H); rgba[p + rng.int(3)] = 255; if (rng.u() < 0.5) rgba[p + 1] = 230; }
  if (o.ground) paintGround(rgba, W, H, o.ground, rng);
  return { rgba, W, H, truth };
}

/** أرض في أسفل المشهد: مبانٍ داكنة ونوافذ ومصابيح. ground: { line(x) → أول صف من الأرض، tone، lamps } */
function paintGround(rgba, W, H, g, rng) {
  const lamps = [];
  for (let i = 0; i < (g.lamps || 0); i++) { const x = rng.range(0, W); lamps.push({ x, y: rng.range(g.line(x), H), r: rng.range(2, 26) }); }
  for (let x = 0; x < W; x++) {
    for (let y = Math.max(0, Math.floor(g.line(x))); y < H; y++) {
      const k = 4 * (y * W + x), tex = ((x >> 4) * 73856093 ^ (y >> 4) * 19349663) & 255, v = g.tone * (0.6 + 0.8 * tex / 255) + 3 * noiseTable[(k >> 2) % NOISE_N];
      rgba[k] = v * 1.1; rgba[k + 1] = v; rgba[k + 2] = v * 0.8;
    }
  }
  for (const l of lamps) stamp(rgba, W, H, [[l.x, l.y]], 400 * l.r * l.r, l.r, [1.15, 0.95, 0.7]);
}

/** خط أفق متعرج: مبانٍ بارتفاعات عشوائية. side: الجهة التي تقع فيها الأرض في الصورة الخام هي أسفلها دائماً */
export function skyline(rng, W, H, share) {
  const steps = [];
  for (let x = 0; x < W;) { const w = rng.range(W * 0.02, W * 0.1); steps.push([x, H * (1 - share * rng.range(0.4, 1.3))]); x += w; }
  return (x) => { let i = 0; while (i + 1 < steps.length && steps[i + 1][0] <= x) i++; return steps[i][1]; };
}

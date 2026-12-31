// كاشف النجوم: تصغير بالمتوسط، وطرح خلفية محلية، ومرشح مطابق، ثم تجزئة القمم وقياس مركز كل نقطة وشكلها.
// العتبات منسوبة إلى الضوضاء المحلية، فلا تعتمد على سطوع الصورة ولا على تعريضها.

const TILE = 32;
export const DETECT = {
  target: 2000,        // الضلع الطويل بعد التصغير
  low: 3.5, high: 5.5, // عتبتا امتداد النقطة وقمتها، بوحدة الانحراف المعياري
  floor: 0.22,         // أقل ضوضاء مفترضة بعد الترشيح (درجات رمادية)، تحمي من آثار الضغط
  maxArea: 110,        // مساحة نصف القمة القصوى: ما فوقها قمر أو مصباح
  maxElong: 2.6,       // الاستطالة القصوى: ما فوقها طائرة أو سلك
};

/** تصغير إلى رمادي بمتوسط مربعات s×s */
function shrink(rgba, W, H, s) {
  const w = Math.floor(W / s), h = Math.floor(H / s), out = new Float32Array(w * h), k = 1 / (4 * s * s);
  for (let y = 0; y < h; y++) for (let sy = 0; sy < s; sy++) {
    let p = 4 * (y * s + sy) * W;
    for (let x = 0, q = y * w; x < w; x++, q++) for (let sx = 0; sx < s; sx++, p += 4) out[q] += (rgba[p] + 2 * rgba[p + 1] + rgba[p + 2]) * k;
  }
  return { a: out, w, h };
}

/** وسيط كل مربع وانحرافه من النصف الأدنى للتوزيع، فلا تؤثر فيه النجوم */
function tileStats(a, w, h, unitOf) {
  const nx = Math.max(1, Math.round(w / TILE)), ny = Math.max(1, Math.round(h / TILE)), med = new Float32Array(nx * ny), dev = new Float32Array(nx * ny), hist = new Uint16Array(4096);
  for (let ty = 0; ty < ny; ty++) for (let tx = 0; tx < nx; tx++) {
    const x0 = Math.floor(tx * w / nx), x1 = Math.floor((tx + 1) * w / nx), y0 = Math.floor(ty * h / ny), y1 = Math.floor((ty + 1) * h / ny), t = ty * nx + tx, [zero, step] = unitOf(t);
    hist.fill(0);
    let n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0, p = y * w + x0; x < x1; x++, p++) { let b = ((a[p] - zero) / step) | 0; b = b < 0 ? 0 : b > 4095 ? 4095 : b; hist[b]++; n++; }
    let c = 0, q16 = -1, b = 0;
    for (; b < 4096; b++) { c += hist[b]; if (q16 < 0 && c >= 0.1587 * n) q16 = b + 1 - (c - 0.1587 * n) / hist[b]; if (c >= 0.5 * n) break; }
    const m = b + 1 - (c - 0.5 * n) / hist[b];
    med[t] = zero + m * step; dev[t] = (m - q16) * step;
  }
  return { nx, ny, med, dev };
}

/** وسيط 3×3 على خريطة المربعات: يزيل المربع الذي يملؤه جسم ساطع */
function median3(m, nx, ny) {
  const out = new Float32Array(m.length), v = [];
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    v.length = 0;
    for (let j = Math.max(0, y - 1); j <= Math.min(ny - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(nx - 1, x + 1); i++) v.push(m[j * nx + i]);
    v.sort((a, b) => a - b);
    out[y * nx + x] = v[v.length >> 1];
  }
  return out;
}

/** استيفاء خطي لخريطة المربعات على صف كامل */
function mapRow(m, nx, ny, w, h, y, out) {
  const fy = Math.max(0, Math.min(ny - 1, (y + 0.5) * ny / h - 0.5)), j = Math.min(ny - 2 < 0 ? 0 : ny - 2, Math.floor(fy)), ty = ny > 1 ? fy - j : 0, a = j * nx, b = (ny > 1 ? j + 1 : j) * nx;
  for (let x = 0; x < w; x++) {
    const fx = Math.max(0, Math.min(nx - 1, (x + 0.5) * nx / w - 0.5)), i = Math.min(nx - 2 < 0 ? 0 : nx - 2, Math.floor(fx)), tx = nx > 1 ? fx - i : 0, i2 = nx > 1 ? i + 1 : i;
    out[x] = (m[a + i] * (1 - tx) + m[a + i2] * tx) * (1 - ty) + (m[b + i] * (1 - tx) + m[b + i2] * tx) * ty;
  }
}

/** تنعيم بنواة [1 4 6 4 1]/16 في الاتجاهين */
function smooth(a, w, h) {
  const t = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 2, p = y * w + 2; x < w - 2; x++, p++) t[p] = (a[p - 2] + a[p + 2] + 4 * (a[p - 1] + a[p + 1]) + 6 * a[p]) / 16;
  for (let y = 2; y < h - 2; y++) for (let x = 2, p = y * w + 2; x < w - 2; x++, p++) out[p] = (t[p - 2 * w] + t[p + 2 * w] + 4 * (t[p - w] + t[p + w]) + 6 * t[p]) / 16;
  return out;
}

/**
 * يكشف النقاط النجمية. يعيد { points, stats }، والنقاط مرتبة من الألمع بإحداثيات الصورة الأصلية.
 * كل نقطة: { x, y, peak, flux, snr, width, elong }.
 */
export function detectStars(rgba, W, H, opt = {}) {
  const o = { ...DETECT, ...opt }, s = Math.max(1, Math.round(Math.max(W, H) / o.target));
  const { a: B, w, h } = shrink(rgba, W, H, s);
  const raw = tileStats(B, w, h, () => [0, 0.0625]), bg = median3(raw.med, raw.nx, raw.ny), dv = median3(raw.dev, raw.nx, raw.ny), { nx, ny } = raw;
  const line = new Float32Array(w);
  for (let y = 0; y < h; y++) { mapRow(bg, nx, ny, w, h, y, line); for (let x = 0, p = y * w; x < w; x++, p++) B[p] -= line[x]; }
  const F = smooth(B, w, h);
  const units = tileStats(F, w, h, (t) => { const u = Math.max(0.3, dv[t]) / 64; return [-2048 * u, u]; }), sig = median3(units.dev, nx, ny);
  for (let i = 0; i < sig.length; i++) sig[i] = Math.max(sig[i], o.floor);

  // البكسلات التي تعلو العتبة الدنيا، مرتبة من الألمع
  const pix = [], S = new Float32Array(w * h);
  for (let y = 3; y < h - 3; y++) { mapRow(sig, nx, ny, w, h, y, line); for (let x = 3, p = y * w + 3; x < w - 3; x++, p++) if (F[p] > o.low * line[x]) { S[p] = line[x]; pix.push(p); } }
  const stats = { scale: s, w, h, background: medianOf(bg), noise: medianOf(sig), pixels: pix.length, rejected: { large: 0, long: 0, hot: 0, crowded: 0 } };
  pix.sort((p, q) => F[q] - F[p]);

  // تجزئة: كل قمة محلية تبدأ مكوّناً، ويندمج مكوّنان إن لم يفصل بينهما انخفاض واضح
  const label = new Int32Array(w * h), comp = [null], parent = [0], find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const NB = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];
  for (const p of pix) {
    let best = 0;
    for (const d of NB) {
      const l0 = label[p + d];
      if (!l0) continue;
      const l = find(l0);
      if (!best) { best = l; continue; }
      if (l === best) continue;
      const [hi, lo] = comp[l].peak > comp[best].peak ? [l, best] : [best, l];
      if (comp[lo].peak - F[p] < Math.max(3 * S[p], 0.12 * comp[lo].peak)) { parent[lo] = hi; comp[hi].px = comp[hi].px.length > comp[lo].px.length ? push(comp[hi].px, comp[lo].px) : push(comp[lo].px, comp[hi].px); }
      best = hi;
    }
    if (!best) { best = comp.length; comp.push({ peak: F[p], at: p, px: [] }); parent.push(best); }
    label[p] = best; comp[best].px.push(p);
  }

  const points = [];
  for (let i = 1; i < comp.length; i++) {
    const c = comp[i];
    if (parent[i] !== i || c.peak < o.high * S[c.at]) continue;
    const m = measure(c, F, B, w);
    if (m.area > o.maxArea) { stats.rejected.large++; continue; }
    const snr = c.peak / S[c.at];
    if (m.elong > (snr > 12 ? o.maxElong : o.maxElong + 1)) { stats.rejected.long++; continue; }
    if (isHot(rgba, W, H, s, c.at % w, Math.floor(c.at / w))) { stats.rejected.hot++; continue; }
    points.push({ x: m.x * s, y: m.y * s, flux: m.flux, snr, peak: c.peak, width: m.width * s, elong: m.elong });
  }
  // الترتيب بقمة المرشح المطابق لا بالتدفق الكلي: في الصور الحقيقية تجمع أوراق الشجر والسحب تدفقاً كبيراً دون أن تكون نقاطاً لامعة
  points.sort((p, q) => q.peak - p.peak || q.flux - p.flux);
  stats.found = points.length;
  return { points, stats };
}

const push = (a, b) => { for (const x of b) a.push(x); return a; };
const medianOf = (a) => Array.from(a).sort((x, y) => x - y)[a.length >> 1];

/** المركز والشكل من البكسلات التي تعلو 30% من القمة، والتدفق من المكوّن كله */
function measure(c, F, B, w) {
  const cut = 0.3 * c.peak;
  let sw = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0, area = 0, flux = 0;
  const x0 = c.at % w, y0 = Math.floor(c.at / w);
  for (const p of c.px) {
    flux += B[p];
    const v = F[p] - cut;
    if (v <= 0) continue;
    if (F[p] > 0.5 * c.peak) area++;
    const dx = p % w - x0, dy = Math.floor(p / w) - y0;
    sw += v; sx += v * dx; sy += v * dy; xx += v * dx * dx; yy += v * dy * dy; xy += v * dx * dy;
  }
  const mx = sx / sw, my = sy / sw, a = xx / sw - mx * mx + 0.08, b = yy / sw - my * my + 0.08, d = xy / sw - mx * my, r = Math.hypot((a - b) / 2, d), t = (a + b) / 2;
  return { x: x0 + mx + 0.5, y: y0 + my + 0.5, flux: Math.max(flux, c.peak), area, width: 2.355 * Math.sqrt(t), elong: Math.sqrt((t + r) / Math.max(0.05, t - r)) };
}

/** بكسل تالف: قيمة شاذة في بكسل واحد من الصورة الأصلية لا يشاركه فيها جيرانه */
function isHot(rgba, W, H, s, bx, by) {
  const lum = (x, y) => { const k = 4 * (y * W + x); return (rgba[k] + 2 * rgba[k + 1] + rgba[k + 2]) / 4; };
  let px = -1, py = -1, m = -1;
  for (let y = Math.max(2, (by - 1) * s); y < Math.min(H - 2, (by + 2) * s); y++) for (let x = Math.max(2, (bx - 1) * s); x < Math.min(W - 2, (bx + 2) * s); x++) { const v = lum(x, y); if (v > m) { m = v; px = x; py = y; } }
  if (px < 0) return false;
  const near = (lum(px - 1, py) + lum(px + 1, py) + lum(px, py - 1) + lum(px, py + 1)) / 4;
  let ring = 0;
  for (let d = -2; d <= 2; d++) ring += lum(px + d, py - 2) + lum(px + d, py + 2);
  ring /= 10;
  return near - ring < 0.2 * (m - ring);
}

// متجهات ومصفوفات ثلاثية صغيرة. المصفوفة 3×3 مخزنة صفاً صفاً في مصفوفة من 9 أعداد.

export const DEG = Math.PI / 180;

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a) => { const n = norm(a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
export const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

/** الزاوية بين متجهين بالراديان، دقيقة للزوايا الصغيرة أيضاً */
export const angle = (a, b) => Math.atan2(norm(cross(a, b)), dot(a, b));

export const mulMV = (m, v) => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];

/** منقول المصفوفة × متجه */
export const mulTV = (m, v) => [
  m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
  m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
  m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];

export function mulMM(a, b) {
  const r = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    r[3 * i + j] = a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j];
  }
  return r;
}

export const transpose = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

// دوران الإطار حول المحاور (الاصطلاح الفلكي المعتاد R1 وR2 وR3)
export const R1 = (t) => { const c = Math.cos(t), s = Math.sin(t); return [1, 0, 0, 0, c, s, 0, -s, c]; };
export const R2 = (t) => { const c = Math.cos(t), s = Math.sin(t); return [c, 0, -s, 0, 1, 0, s, 0, c]; };
export const R3 = (t) => { const c = Math.cos(t), s = Math.sin(t); return [c, s, 0, -s, c, 0, 0, 0, 1]; };

/** مصفوفة دوران المتجهات حول متجه w بزاوية |w| (صيغة Rodrigues) */
export function rotVec(w) {
  const t = norm(w);
  if (t < 1e-14) return [1, -w[2], w[1], w[2], 1, -w[0], -w[1], w[0], 1];
  const [x, y, z] = scale(w, 1 / t), c = Math.cos(t), s = Math.sin(t), k = 1 - c;
  return [c + x * x * k, x * y * k - z * s, x * z * k + y * s,
    y * x * k + z * s, c + y * y * k, y * z * k - x * s,
    z * x * k - y * s, z * y * k + x * s, c + z * z * k];
}

/** متجه وحدة من المطلع المستقيم والميل، أو من خط الطول وخط العرض (بالراديان) */
export const sph = (lon, lat) => [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
export const lonOf = (v) => Math.atan2(v[1], v[0]);
export const latOf = (v) => Math.atan2(v[2], Math.hypot(v[0], v[1]));

/** زاوية إلى المجال (-180، 180] بالدرجات */
export const wrap180 = (d) => { const x = ((d + 180) % 360 + 360) % 360 - 180; return x === -180 ? 180 : x; };
export const wrap360 = (d) => ((d % 360) + 360) % 360;

/** حل نظام خطي متناظر موجب A x = b بالحجم n. يعيد { x, inv, logDet } أو null */
export function solveSym(A, b, n) {
  const M = new Float64Array(n * 2 * n);
  for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) M[i * 2 * n + j] = A[i * n + j]; M[i * 2 * n + n + i] = 1; }
  let logDet = 0;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r * 2 * n + c]) > Math.abs(M[p * 2 * n + c])) p = r;
    if (Math.abs(M[p * 2 * n + c]) < 1e-300) return null;
    if (p !== c) for (let k = 0; k < 2 * n; k++) { const t = M[c * 2 * n + k]; M[c * 2 * n + k] = M[p * 2 * n + k]; M[p * 2 * n + k] = t; }
    const d = M[c * 2 * n + c];
    logDet += Math.log(Math.abs(d));
    for (let k = 0; k < 2 * n; k++) M[c * 2 * n + k] /= d;
    for (let r = 0; r < n; r++) if (r !== c) {
      const f = M[r * 2 * n + c];
      if (f) for (let k = 0; k < 2 * n; k++) M[r * 2 * n + k] -= f * M[c * 2 * n + k];
    }
  }
  const inv = new Float64Array(n * n), x = new Float64Array(n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { inv[i * n + j] = M[i * 2 * n + n + j]; x[i] += inv[i * n + j] * b[j]; }
  return { x, inv, logDet };
}

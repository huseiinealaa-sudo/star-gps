// سيناريوهات المحاكاة المشتركة بين الاختبارات. كل رقم هنا اختير قبل ضبط الخوارزمية، ولا يُخفف كي تنجح.
import { renderSky, makeRng, skyline, attitude } from '../app/core/skygen.js';
import { focalPx, accelFromUp } from '../app/core/camera.js';
import { DEG, unit } from '../app/core/vec.js';

export const jdOf = (ms) => ms / 86400000 + 2440587.5;

/** صورة سماء عشوائية: مكان وزمان واتجاه وكاميرا وظروف مختلفة لكل رقم */
export function scenario(seed, over = {}) {
  const g = makeRng(seed * 7919 + 13), W = over.W || 4032, H = over.H || 3024;
  const nominal = [24, 26, 26, 28][g.int(4)], f = focalPx(nominal, W, H) * (1 + g.range(-0.02, 0.02)), px = W / 4032;
  const o = {
    W, H, seed: seed + 1000, f35: nominal,
    utc: Date.UTC(2019, 0, 1) + g.u() * 9 * 365.25 * 86400000,
    lat: Math.asin(g.range(Math.sin(-55 * DEG), Math.sin(68 * DEG))) / DEG, lon: g.range(-180, 180),
    alt: g.range(38, 90), az: g.range(0, 360), roll: g.range(0, 360),
    cam: { f, cx: W / 2, cy: H / 2, k1: g.range(-0.02, 0.02), k2: g.range(-0.01, 0.01) },
    limit: g.range(2.8, 5.5), sigma: g.range(1.5, 5), level: g.range(8, 60), fwhm: g.range(2.2, 4.5) * px, exposure: g.range(1, 10),
    gradient: [g.range(-1, 1), g.range(-1, 1)], vignette: g.range(0, 0.35), hot: g.int(30),
    glows: Array.from({ length: g.int(4) }, () => ({ x: g.range(0, W), y: g.range(0, H), s: g.range(300, 900) * px, a: g.range(5, 40) })),
    missing: g.range(0.05, 0.2), falseShare: g.range(0, 0.25), ...over,
  };
  o.jd = jdOf(o.utc);
  return o;
}

export const accelOf = (truth) => accelFromUp(truth.up);

/** انحياز ثابت في محاور الهاتف، مقداره بين 0.3 و1 درجة، ويقع كله في مستوى الشاشة: أسوأ حالة لهاتف موضوع على سطح */
export function randomBias(g) {
  const size = g.range(0.3, 1) * DEG, dir = g.range(0, 2 * Math.PI);
  return [size * Math.cos(dir), size * Math.sin(dir), 0];
}

/** ما يكتبه الهاتف في الصورة: الاتجاه الصحيح + الانحياز + ضوضاء في كل محور، بتقريب ثلاث خانات تقريباً كالصور الحقيقية */
export function biasedAccel(up, bias, noiseDeg, g) {
  const a = accelFromUp(up);
  return unit(a.map((v, i) => v + bias[i] + noiseDeg * DEG * g.gauss())).map((v) => Math.round(v * 1.003 * 1e4) / 1e4);
}
export { attitude, skyline, unit };

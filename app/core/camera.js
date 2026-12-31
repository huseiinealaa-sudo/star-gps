// هندسة الكاميرا: وسم Orientation، ومحاور الهاتف، والإسقاط مع تشوه العدسة.
//
// الأطر المستعملة:
//  D  إطار الهاتف كما في CoreMotion: x يمين الشاشة، y أعلاها، z خارج منها نحو الناظر.
//  C  إطار الكاميرا الخلفية على ترتيب بكسلات المستشعر الخام (أفقي دائماً): x مع الأعمدة، y مع الصفوف نزولاً، z إلى الأمام.
//  S  إطار البكسلات المخزنة في الملف. يساوي C في الصورة الأصلية، ويختلف عنه إن أعاد برنامج تحرير حفظها مدوّرة.
//  V  إطار البكسلات بعد فك الضغط، وقد يكون المتصفح طبّق عليه وسم Orientation.
//
// حين تُعرض الصورة الخام مدوّرة 90 درجة مع عقارب الساعة (Orientation = 6) تنطبق على الشاشة في الوضع الطولي، ومنه:
//   عمود الخام x_C = أسفل الشاشة = -y_D ،  صف الخام y_C = يسار الشاشة = -x_D ،  z_C = -z_D
//
// متجه AccelerationVector بحسب توثيق ExifTool: ينظر إلى الهاتف من أمامه، +X نحو اليسار، و+Y نحو الأسفل، و+Z داخلاً في الشاشة،
// والمتجه هو التسارع المقاس، أي أنه يشير إلى أعلى حين يكون الهاتف ساكناً. فمركباته في الإطار D هي: الأعلى = -a.
// ومن العلاقتين: الأعلى في إطار الكاميرا = (a_y, a_x, a_z). تحققنا من ذلك على صور iPhone حقيقية (انظر tests/meta.test.js).
import { unit, DEG } from './vec.js';

/** قطر الإطار الكامل 36×24 مم، وهو مرجع البعد البؤري المكافئ */
export const DIAG35 = Math.hypot(36, 24);

export const upFromAccel = (a) => unit([a[1], a[0], a[2]]);
/** عكس الدالة السابقة: متجه Apple الذي يقابل اتجاه «أعلى» معيناً في إطار الكاميرا */
export const accelFromUp = (u) => [u[1], u[0], u[2]];
/** من قراءة حساس الحركة في المتصفح (اتجاه الأعلى في الإطار D) إلى إطار الكاميرا */
export const upFromDevice = (d) => unit([-d[1], -d[0], -d[2]]);

/** أبعاد الصورة بعد تطبيق Orientation */
export const orientedSize = (o, W, H) => (o >= 5 ? [H, W] : [W, H]);

/** نقطة في الصورة قبل تطبيق Orientation إلى موضعها بعده. W وH بُعدا الصورة قبله */
export function applyOrientation(o, x, y, W, H) {
  switch (o) {
    case 2: return [W - x, y];
    case 3: return [W - x, H - y];
    case 4: return [x, H - y];
    case 5: return [y, x];
    case 6: return [H - y, x];
    case 7: return [H - y, W - x];
    case 8: return [y, W - x];
    default: return [x, y];
  }
}

/** العملية العكسية: من الصورة المعروضة إلى الأصل */
export function undoOrientation(o, x, y, W, H) {
  switch (o) {
    case 2: return [W - x, y];
    case 3: return [W - x, H - y];
    case 4: return [x, H - y];
    case 5: return [y, x];
    case 6: return [y, H - x];
    case 7: return [W - y, H - x];
    case 8: return [W - y, x];
    default: return [x, y];
  }
}

/**
 * الدوران الذي نقل بكسلات المستشعر C إلى البكسلات المخزنة S، بأرقام Orientation.
 * الصورة الأصلية من الآيفون أفقية دائماً، ودورانها 1. أما الصورة المخزنة طولياً فقد أعاد برنامج ما حفظها مدوّرة،
 * ويُستنتج دورانها من متجه الجاذبية: الطولي المعتاد 6، والمقلوب 8.
 */
export function storedRotation(meta) {
  const { width: w, height: h, accel: a } = meta, o = meta.orientation ?? 1;
  if (h > w * 1.02) {
    const sure = !!a && Math.abs(a[1]) > 0.2;
    return { code: a && a[1] > 0.2 ? 8 : 6, edited: true, sure };
  }
  // صورة أفقية بلا دوران في الوسم مع أن الهاتف كان مقلوباً أفقياً: حُفظت مدوّرة نصف دورة
  if (o === 1 && a && a[0] > 0.5 && Math.abs(a[1]) < a[0]) return { code: 3, edited: true, sure: true };
  return { code: 1, edited: false, sure: true };
}

/** البعد البؤري بالبكسل من المكافئ لـ 35 مم: المقارنة بقطر الإطار، وهي طريقة Apple */
export const focalPx = (f35, W, H) => f35 * Math.hypot(W, H) / DIAG35;

/**
 * إسقاط متجه في إطار الكاميرا إلى بكسل. cam: { f, cx, cy, k1, k2 }.
 * يعيد null خلف الكاميرا، وخارج المجال الذي يبقى فيه نموذج التشوه متزايداً (كي لا ينطوي نجم بعيد إلى داخل الإطار).
 */
export function project(cam, v) {
  if (v[2] <= 1e-6) return null;
  const u = v[0] / v[2], w = v[1] / v[2], r2 = u * u + w * w, d = cam.f * (1 + r2 * (cam.k1 + r2 * cam.k2));
  if (1 + r2 * (3 * cam.k1 + 5 * r2 * cam.k2) < 0.3) return null;
  return [cam.cx + u * d, cam.cy + w * d];
}

/** عكس الإسقاط: اتجاه البكسل في إطار الكاميرا */
export function unproject(cam, x, y) {
  const u = (x - cam.cx) / cam.f, w = (y - cam.cy) / cam.f, rd = Math.hypot(u, w);
  if (rd < 1e-12) return [0, 0, 1];
  let r = rd;
  for (let i = 0; i < 6; i++) {
    const r2 = r * r, g = r * (1 + r2 * (cam.k1 + r2 * cam.k2)) - rd, dg = 1 + r2 * (3 * cam.k1 + 5 * r2 * cam.k2);
    r -= g / (Math.abs(dg) > 0.2 ? dg : 0.2);
  }
  return unit([u * r / rd, w * r / rd, 1]);
}

/** نصف قطر مجال الرؤية (حتى زاوية الصورة) بالدرجات */
export const halfFieldDeg = (f, W, H) => Math.atan(Math.hypot(W, H) / 2 / f) / DEG;

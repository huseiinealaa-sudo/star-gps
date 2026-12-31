// فك ضغط الصورة إلى بكسلات. يعمل في العامل وفي الصفحة على السواء.
// المشكلة التي يعالجها: بعض المتصفحات يطبّق وسم Orientation على البكسلات عند الفك، وبعضها لا يطبقه،
// والحساب يحتاج إلى معرفة ذلك يقيناً. نعرفه من أبعاد الناتج، وإن لم تكفِ فمن صورة اختبار صغيرة.
import { orientedSize } from './camera.js';

const LONG = 4032;      // أكبر ضلع للتحليل: يكفي لكاميرا 12 ميغابكسل، ويقي من حد حجم اللوحة في iOS مع صور 24 و48 ميغابكسل
const VIEW = 2048;      // أكبر ضلع لنسخة العرض

/** صورة JPEG حجمها 2×1 بوسم Orientation = 6: يصير عرضها 1 إن طُبّق الوسم */
export const PROBE = 'data:image/jpeg;base64,/9j/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/wAALCAABAAIBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';

/** رمز الدوران الذي ينبغي أن تُعرض به البكسلات المخزنة. في HEIC المرجع هو دوران الحاوية، لا وسم EXIF */
export const shownCode = (meta) => (meta.format === 'heic' ? meta.containerOrientation ?? meta.orientation ?? 1 : meta.orientation ?? 1);

/** هل طبّق فاك الضغط الدوران؟ يقارن أبعاد الناتج بالأبعاد المخزنة */
export function appliedCode(meta, w, h, applies) {
  const code = shownCode(meta);
  if (code === 1) return 1;
  if (code >= 5 && meta.width && meta.height && Math.abs(meta.width / meta.height - 1) > 0.02) return (meta.width > meta.height) === (w > h) ? 1 : code;
  return applies ? code : 1;
}

export const hasCanvas = () => typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined';
const canvasOf = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));

const MATRIX = {
  1: () => [1, 0, 0, 1, 0, 0], 2: (W) => [-1, 0, 0, 1, W, 0], 3: (W, H) => [-1, 0, 0, -1, W, H], 4: (W, H) => [1, 0, 0, -1, 0, H],
  5: () => [0, 1, 1, 0, 0, 0], 6: (W, H) => [0, 1, -1, 0, H, 0], 7: (W, H) => [0, -1, -1, 0, H, W], 8: (W) => [0, -1, 1, 0, 0, W],
};

/**
 * من مصدر قابل للرسم إلى بكسلات التحليل ونسخة العرض القائمة.
 * applies: هل يطبق هذا الطريق الدوران؟ يُستعمل حين لا تكفي الأبعاد للحكم.
 */
export async function rasterize(source, sw, sh, meta, applies) {
  const k = Math.min(1, LONG / Math.max(sw, sh)), w = Math.round(sw * k), h = Math.round(sh * k), applied = appliedCode(meta, sw, sh, applies);
  const c = canvasOf(w, h), g = c.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('canvas');
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(source, 0, 0, w, h);
  const rgba = g.getImageData(0, 0, w, h).data;
  const code = applied === shownCode(meta) ? 1 : shownCode(meta), q = Math.min(1, VIEW / Math.max(w, h)), pw = Math.round(w * q), ph = Math.round(h * q), [ow, oh] = orientedSize(code, pw, ph);
  const v = canvasOf(ow, oh), d = v.getContext('2d');
  d.imageSmoothingQuality = 'high';
  d.setTransform(...MATRIX[code](pw, ph));
  d.drawImage(c, 0, 0, pw, ph);
  const preview = await createImageBitmap(v);
  c.width = c.height = v.width = v.height = 0;          // يحرر الذاكرة فوراً، وهي محدودة في الهاتف
  return { rgba, w, h, applied, source: [sw, sh], preview };
}

/** الطريق الأول: فاك الضغط المدمج في المتصفح */
export async function decodeNative(file, meta) {
  const bmp = await createImageBitmap(file);
  try { return { ...(await rasterize(bmp, bmp.width, bmp.height, meta, await probeBitmap())), path: 'native' }; } finally { bmp.close(); }
}
let bitmapApplies;
async function probeBitmap() {
  if (bitmapApplies === undefined) {
    try { const b = await createImageBitmap(new Blob([bytesOf(PROBE)], { type: 'image/jpeg' })); bitmapApplies = b.width === 1; b.close(); } catch { bitmapApplies = true; }
  }
  return bitmapApplies;
}
const bytesOf = (url) => Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0));

/** الطريق الثاني، في الصفحة وحدها: عنصر الصورة. يفك بعضُ إصدارات Safari به ما لا تفكه createImageBitmap */
export async function decodeImage(file, meta) {
  const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('image')); i.src = src; });
  const url = URL.createObjectURL(file);
  try {
    const [img, probe] = [await load(url), await load(PROBE).catch(() => null)];
    return { ...(await rasterize(img, img.naturalWidth, img.naturalHeight, meta, probe ? probe.naturalWidth === 1 : true)), path: 'image' };
  } finally { URL.revokeObjectURL(url); }
}

/** مكتبة libheif المضمّنة: بايتات HEIC إلى بكسلات RGBA. تطبّق دوران الحاوية دائماً. تعمل في Node أيضاً */
export async function heifPixels(bytes) {
  const { default: create } = await import('../vendor/libheif/libheif-bundle.mjs');
  const lib = await create(), list = new lib.HeifDecoder().decode(bytes);
  if (!list?.length) throw new Error('heif');
  const im = list[0], w = im.get_width(), h = im.get_height(), out = { data: new Uint8ClampedArray(4 * w * h), width: w, height: h };
  await new Promise((ok, no) => im.display(out, (r) => (r ? ok() : no(new Error('heif')))));
  for (const x of list) x.free?.();
  return out;
}

/** الطريق الثالث، لمتصفح لا يفك HEIC */
export async function decodeHeif(bytes, meta) {
  const p = await heifPixels(bytes), c = canvasOf(p.width, p.height);
  c.getContext('2d').putImageData(new ImageData(p.data, p.width, p.height), 0, 0);
  const r = await rasterize(c, p.width, p.height, meta, true);
  c.width = c.height = 0;
  return { ...r, path: 'libheif' };
}

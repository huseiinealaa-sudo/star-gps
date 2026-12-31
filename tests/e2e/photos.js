// دالة تعمل داخل الصفحة: تولّد صور سماء بوحدات التطبيق نفسه، في ملفات JPEG تحمل بيانات كبيانات الآيفون.
// يستعملها اختبار المتصفحات، وتعيد لكل صورة: data (الملف بترميز base64) وup (اتجاه الأعلى الصحيح في إطار الكاميرا).
export const BAGHDAD = { lat: 33.3152, lon: 44.3661 };
export const DEFAULTS = { count: 1, seed: 5, bias: [0, 0, 0], utc: Date.UTC(2026, 11, 28, 18, 30, 15), ...BAGHDAD };

export const makePhotos = async (o) => {
  const [{ prepareCatalog }, { renderSky, makeRng }, { accelFromUp, focalPx }, { buildTiff, insertExif }] = await Promise.all(['solve', 'skygen', 'camera', 'exif-write'].map((m) => import(`./core/${m}.js`)));
  const cat = prepareCatalog(await (await fetch('./data/sky.json')).json()), W = 4032, H = 3024, g = makeRng(o.seed), out = [], b = o.bias.map((d) => d * Math.PI / 180);
  for (let i = 0; i < o.count; i++) {
    const start = o.utc + i * 30000, c = new OffscreenCanvas(W, H);
    let up = [0, 0, 1], rgba;
    if (o.dots) { rgba = new Uint8ClampedArray(4 * W * H); for (let k = 0; k < rgba.length; k += 4) { rgba[k] = rgba[k + 1] = rgba[k + 2] = 18 + 5 * Math.random(); rgba[k + 3] = 255; } for (let n = 0; n < o.dots; n++) { const x = 20 + g.int(W - 40), y = 20 + g.int(H - 40), a = 60 + 190 * g.u(); for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const q = 4 * ((y + dy) * W + x + dx), v = a * Math.exp(-(dx * dx + dy * dy) / 4.5); rgba[q] += v; rgba[q + 1] += v; rgba[q + 2] += v; } } } else {
      const r = renderSky({ W, H, cat, jd: (start + 1500) / 86400000 + 2440587.5, lat: o.lat, lon: o.lon, alt: 87, az: 40, roll: 20 + 90 * i, cam: { f: focalPx(26, W, H) * 1.005, cx: W / 2, cy: H / 2, k1: 0.008, k2: -0.004 }, limit: 4.8, sigma: 2.2, level: 18, fwhm: 3, exposure: 3, missing: 0.05, falseShare: 0.05, seed: o.seed + i });
      rgba = r.rgba; up = r.truth.up;
    }
    c.getContext('2d').putImageData(new ImageData(rgba, W, H), 0, 0);
    let bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 })).arrayBuffer());
    const a = accelFromUp(up).map((v, k) => v + b[k] + 0.15 * Math.PI / 180 * g.gauss());
    if (!o.strip) bytes = insertExif(bytes, buildTiff({ make: 'Apple', model: 'iPhone 14', orientation: 6, localMs: start + 3 * 3600000, offset: o.offset === undefined ? '+03:00' : o.offset, exposure: 3, iso: 1600, fnumber: 1.5, focal: 5.7, f35: 26, width: W, height: H, accel: o.noAccel ? undefined : a, makerNote: o.noAccel ? null : undefined, gps: o.gps }));
    let s = ''; for (let k = 0; k < bytes.length; k += 32768) s += String.fromCharCode(...bytes.subarray(k, k + 32768));
    out.push({ data: btoa(s), up });
}
  return out;
};

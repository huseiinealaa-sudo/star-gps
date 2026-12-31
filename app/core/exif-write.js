// كتابة كتلة EXIF بأسلوب كاميرا الآيفون (مع Apple MakerNote). تستخدمها «السماء التجريبية» والاختبارات
// كي تمر الصورة المولدة بالطريق نفسه الذي تمر به الصورة الحقيقية.

const enc = (s) => { const a = new Uint8Array(s.length + 1); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 255; return a; };
const u16 = (...v) => { const a = new Uint8Array(2 * v.length), d = new DataView(a.buffer); v.forEach((x, i) => d.setUint16(2 * i, x)); return a; };
const u32 = (...v) => { const a = new Uint8Array(4 * v.length), d = new DataView(a.buffer); v.forEach((x, i) => d.setUint32(4 * i, x >>> 0)); return a; };

/** كسر بسط ومقام صحيحين (32 بت بإشارة) */
function ratio(x) {
  const den = Math.abs(x) > 2000 ? 1000 : 1000000;
  return [Math.round(x * den), den];
}
const A = (tag, s) => [tag, 2, s.length + 1, enc(s)];
const S = (tag, ...v) => [tag, 3, v.length, u16(...v)];
const L = (tag, ...v) => [tag, 4, v.length, u32(...v)];
const R = (tag, ...v) => [tag, 5, v.length, u32(...v.flatMap(ratio))];
const SR = (tag, ...v) => [tag, 10, v.length, u32(...v.flatMap(ratio))];
const U = (tag, bytes) => [tag, 7, bytes.length, bytes];

/** يبني جدول وسوم يبدأ عند start، والقيم الطويلة بعده. الإزاحات منسوبة إلى الصفر */
function ifd(entries, start) {
  const list = entries.filter(Boolean).sort((a, b) => a[0] - b[0]), head = 2 + 12 * list.length + 4;
  let size = head;
  const place = list.map(([, , , d]) => { if (d.length <= 4) return -1; const p = size; size += d.length + (d.length & 1); return p; });
  const out = new Uint8Array(size), dv = new DataView(out.buffer);
  dv.setUint16(0, list.length);
  list.forEach(([tag, type, count, data], i) => {
    const e = 2 + 12 * i;
    dv.setUint16(e, tag); dv.setUint16(e + 2, type); dv.setUint32(e + 4, count);
    if (place[i] < 0) out.set(data, e + 8);
    else { dv.setUint32(e + 8, start + place[i]); out.set(data, place[i]); }
  });
  return out;
}

/** MakerNote من Apple يحوي متجه التسارع، بالبنية نفسها التي يكتبها iOS */
export function appleMakerNote(accel) {
  const head = Uint8Array.from([...'Apple iOS'].map((c) => c.charCodeAt(0)).concat([0, 0, 1, 0x4d, 0x4d]));
  const body = ifd([[0x0001, 9, 1, u32(14)], accel && SR(0x0008, ...accel), [0x0014, 9, 1, u32(12)]], 14);
  const out = new Uint8Array(14 + body.length);
  out.set(head); out.set(body, 14);
  return out;
}

const stamp = (ms) => { const s = new Date(ms).toISOString(); return s.slice(0, 10).replace(/-/g, ':') + ' ' + s.slice(11, 19); };
const dms = (x) => { const a = Math.abs(x), d = Math.floor(a), m = Math.floor((a - d) * 60); return [d, m, (a - d - m / 60) * 3600]; };

/**
 * يبني كتلة TIFF (دون ترويسة Exif). localMs: الوقت المحلي بالميلي ثانية كأنه UTC.
 * أي حقل غائب لا يُكتب، فتُختبر حالات النقص.
 */
export function buildTiff({ make = 'Apple', model = 'iPhone', software, orientation = 6, localMs, offset, subsec, exposure, iso, fnumber, focal, f35, lens, width, height, accel, makerNote, gps } = {}) {
  const note = makerNote === undefined ? (accel ? appleMakerNote(accel) : null) : makerNote;
  const t = Number.isFinite(localMs) ? stamp(localMs) : null;
  const ex = [
    exposure && R(0x829a, exposure), fnumber && R(0x829d, fnumber), iso && S(0x8827, iso), U(0x9000, Uint8Array.from([48, 50, 51, 50])),
    t && A(0x9003, t), t && A(0x9004, t), offset && A(0x9010, offset), offset && A(0x9011, offset), offset && A(0x9012, offset),
    focal && R(0x920a, focal), note && U(0x927c, note), subsec && A(0x9291, subsec), subsec && A(0x9292, subsec),
    width && L(0xa002, width), height && L(0xa003, height), f35 && S(0xa405, Math.round(f35)), lens && A(0xa433, 'Apple'), lens && A(0xa434, lens)];
  const g = gps && [A(1, gps.lat < 0 ? 'S' : 'N'), R(2, ...dms(gps.lat)), A(3, gps.lon < 0 ? 'W' : 'E'), R(4, ...dms(gps.lon)), Number.isFinite(gps.acc) && R(31, gps.acc)];
  const main = (exifAt, gpsAt) => ifd([
    make && A(0x010f, make), model && A(0x0110, model), orientation && S(0x0112, orientation), R(0x011a, 72), R(0x011b, 72), S(0x0128, 2),
    software && A(0x0131, software), t && A(0x0132, t), L(0x8769, exifAt), g && L(0x8825, gpsAt)], 8);
  const n0 = main(0, 0).length, e = ifd(ex, 8 + n0), gb = g ? ifd(g, 8 + n0 + e.length) : new Uint8Array(0);
  const out = new Uint8Array(8 + n0 + e.length + gb.length);
  out.set([0x4d, 0x4d, 0, 42, 0, 0, 0, 8]);
  out.set(main(8 + n0, 8 + n0 + e.length), 8);
  out.set(e, 8 + n0); out.set(gb, 8 + n0 + e.length);
  return out;
}

/** يضع كتلة TIFF داخل ملف JPEG بعد علامة البداية مباشرة، ويزيل أي كتلة Exif سابقة */
export function insertExif(jpeg, tiff) {
  const keep = [];
  let p = 2;
  while (p + 4 <= jpeg.length && jpeg[p] === 0xff && jpeg[p + 1] >= 0xe0 && jpeg[p + 1] <= 0xef) {
    const n = 2 + jpeg[p + 2] * 256 + jpeg[p + 3];
    if (jpeg[p + 1] !== 0xe1) keep.push(jpeg.subarray(p, p + n));
    p += n;
  }
  const len = tiff.length + 8, head = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  if (len > 65535) throw new Error('كتلة Exif أكبر من الحد');
  const parts = [head, tiff, ...keep, jpeg.subarray(p)], out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
  let k = 0;
  for (const x of parts) { out.set(x, k); k += x.length; }
  return out;
}

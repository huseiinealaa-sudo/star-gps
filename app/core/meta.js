// قراءة بيانات الصورة من JPEG وHEIC دون مكتبات خارجية: EXIF، وApple MakerNote، وصناديق HEIF.
// إحداثيات GPS تُعاد في كائن منفصل (gps) كي لا تصل إلى الحساب إطلاقاً.

const TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];

const IFD0 = { 0x010f: 'Make', 0x0110: 'Model', 0x0112: 'Orientation', 0x0131: 'Software', 0x0132: 'DateTime', 0x013c: 'HostComputer' };
const EXIF = {
  0x829a: 'ExposureTime', 0x829d: 'FNumber', 0x8827: 'ISO', 0x9003: 'DateTimeOriginal', 0x9004: 'DateTimeDigitized', 0x9010: 'OffsetTime',
  0x9011: 'OffsetTimeOriginal', 0x9012: 'OffsetTimeDigitized', 0x9204: 'ExposureCompensation', 0x920a: 'FocalLength', 0x9290: 'SubSecTime',
  0x9291: 'SubSecTimeOriginal', 0x9292: 'SubSecTimeDigitized', 0xa002: 'PixelXDimension', 0xa003: 'PixelYDimension', 0xa404: 'DigitalZoomRatio',
  0xa405: 'FocalLengthIn35mmFormat', 0xa432: 'LensSpecification', 0xa433: 'LensMake', 0xa434: 'LensModel', 0xa460: 'CompositeImage',
};
const GPS = { 1: 'latRef', 2: 'lat', 3: 'lonRef', 4: 'lon', 5: 'altRef', 6: 'alt', 7: 'time', 29: 'date', 31: 'hAcc' };
const APPLE = { 0x0001: 'MakerNoteVersion', 0x0008: 'AccelerationVector', 0x000a: 'HDRImageType', 0x0014: 'ImageCaptureType' };

const ascii = (b, o, n) => { let s = ''; for (let i = o; i < o + n && i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
const viewOf = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** يقرأ جدول وسوم واحداً. الإزاحات منسوبة إلى base، والقيم الخارجة عن حدود الملف تُهمل */
function readIFD(b, dv, base, off, le, names) {
  const out = {}, raw = {};
  const p = base + off;
  if (off <= 0 || p + 2 > b.length) return { out, raw };
  const n = dv.getUint16(p, le);
  for (let i = 0; i < n; i++) {
    const e = p + 2 + 12 * i;
    if (e + 12 > b.length) break;
    const tag = dv.getUint16(e, le), type = dv.getUint16(e + 2, le), count = dv.getUint32(e + 4, le), size = TYPE_SIZE[type];
    if (!size || count > 1e7) continue;
    const at = size * count <= 4 ? e + 8 : base + dv.getUint32(e + 8, le);
    if (at < 0 || at + size * count > b.length) continue;
    raw[tag] = { type, count, at, size: size * count };
    if (!names[tag]) continue;
    if (type === 2) { out[names[tag]] = ascii(b, at, count).split('\0')[0].trim(); continue; }
    const v = [];
    for (let k = 0; k < Math.min(count, 64); k++) {
      const q = at + k * size;
      v.push(type === 3 ? dv.getUint16(q, le) : type === 4 || type === 13 ? dv.getUint32(q, le) : type === 8 ? dv.getInt16(q, le) : type === 9 ? dv.getInt32(q, le)
        : type === 5 ? dv.getUint32(q, le) / dv.getUint32(q + 4, le) : type === 10 ? dv.getInt32(q, le) / dv.getInt32(q + 4, le)
          : type === 6 ? dv.getInt8(q) : type === 11 ? dv.getFloat32(q, le) : type === 12 ? dv.getFloat64(q, le) : b[q]);
    }
    out[names[tag]] = count === 1 ? v[0] : v;
  }
  return { out, raw };
}

/** كتلة TIFF كاملة: الجدول الرئيس، وجدول EXIF، وMakerNote، وGPS */
export function readTiff(b) {
  const dv = viewOf(b), mark = ascii(b, 0, 2), le = mark === 'II';
  if (b.length < 8 || (!le && mark !== 'MM') || dv.getUint16(2, le) !== 42) return null;
  const names0 = { ...IFD0, 0x8769: 'exifPtr', 0x8825: 'gpsPtr' };
  const main = readIFD(b, dv, 0, dv.getUint32(4, le), le, names0);
  const { exifPtr, gpsPtr, ...tags } = main.out;
  const res = { tags, apple: null, makerNote: null, gps: null };
  if (exifPtr) {
    const ex = readIFD(b, dv, 0, exifPtr, le, EXIF);
    Object.assign(tags, ex.out);
    const mn = ex.raw[0x927c];
    if (mn) {
      const note = b.subarray(mn.at, mn.at + mn.size);
      res.makerNote = { size: mn.size, apple: ascii(note, 0, 9) === 'Apple iOS' };
      if (res.makerNote.apple && note.length > 16) {
        // الترويسة 14 بايتاً، منها رمز ترتيب البايتات، والإزاحات داخل الملاحظة منسوبة إلى أولها
        res.apple = readIFD(note, viewOf(note), 0, 14, ascii(note, 12, 2) === 'II', APPLE).out;
      }
    }
  }
  if (gpsPtr) res.gps = gpsFrom(readIFD(b, dv, 0, gpsPtr, le, GPS).out);
  return res;
}

function gpsFrom(g) {
  const deg = (v) => (Array.isArray(v) && v.length >= 3 ? v[0] + v[1] / 60 + v[2] / 3600 : NaN);
  let lat = deg(g.lat), lon = deg(g.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (/^S/i.test(g.latRef || '')) lat = -lat;
  if (/^W/i.test(g.lonRef || '')) lon = -lon;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon, alt: Number.isFinite(g.alt) ? (g.altRef === 1 ? -g.alt : g.alt) : null, acc: Number.isFinite(g.hAcc) ? g.hAcc : null };
}

function readJpeg(b) {
  const dv = viewOf(b), res = { width: 0, height: 0, tiff: null };
  let p = 2;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) { p++; continue; }
    const m = b[p + 1];
    if (m === 0xff) { p++; continue; }
    if (m === 0xd9 || m === 0xda) break;                      // نهاية الصورة أو بداية البكسلات
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { p += 2; continue; }
    const len = dv.getUint16(p + 2);
    if (len < 2) break;
    if (m === 0xe1 && !res.tiff && ascii(b, p + 4, 4) === 'Exif') res.tiff = b.subarray(p + 10, Math.min(b.length, p + 2 + len));
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc && !res.width && p + 9 <= b.length) {
      res.height = dv.getUint16(p + 5); res.width = dv.getUint16(p + 7);
    }
    p += 2 + len;
  }
  return res;
}

function* boxes(b, dv, from, to) {
  let p = from;
  while (p + 8 <= to) {
    let size = dv.getUint32(p), head = 8;
    const type = ascii(b, p + 4, 4);
    if (size === 1) { if (p + 16 > to) return; size = dv.getUint32(p + 8) * 2 ** 32 + dv.getUint32(p + 12); head = 16; }
    else if (size === 0) size = to - p;
    if (size < head || p + size > to) size = to - p;          // صندوق مبتور: يُقرأ الموجود منه
    yield { type, start: p + head, end: p + size };
    p += size;
  }
}
const childrenOf = (b, dv, box, skip = 0) => { const o = {}; for (const x of boxes(b, dv, box.start + skip, box.end)) (o[x.type] ||= []).push(x); return o; };

function readHeif(b) {
  const dv = viewOf(b), res = { width: 0, height: 0, tiff: null, irot: 0, imir: null };
  let meta = null;
  for (const x of boxes(b, dv, 0, b.length)) if (x.type === 'meta') { meta = x; break; }
  if (!meta) return res;
  const m = childrenOf(b, dv, meta, 4), u = (p, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[p + i]; return v; };

  // نوع كل عنصر
  const types = new Map();
  if (m.iinf) {
    const x = m.iinf[0], v = b[x.start];
    for (const e of boxes(b, dv, x.start + (v === 0 ? 6 : 8), x.end)) if (e.type === 'infe') {
      const ev = b[e.start], q = e.start + 4, w = ev >= 3 ? 4 : 2;
      if (ev >= 2) types.set(u(q, w), ascii(b, q + w + 2, 4));
    }
  }
  const primary = m.pitm ? u(m.pitm[0].start + 4, b[m.pitm[0].start] === 0 ? 2 : 4) : null;

  // موضع كل عنصر في الملف
  const loc = new Map();
  if (m.iloc) {
    const x = m.iloc[0], v = b[x.start];
    let p = x.start + 4;
    const so = b[p] >> 4, sl = b[p] & 15, sb = b[p + 1] >> 4, si = v ? b[p + 1] & 15 : 0;
    p += 2;
    const n = u(p, v < 2 ? 2 : 4); p += v < 2 ? 2 : 4;
    for (let i = 0; i < n && p < x.end; i++) {
      const id = u(p, v < 2 ? 2 : 4); p += v < 2 ? 2 : 4;
      const method = v ? u(p, 2) & 15 : 0; if (v) p += 2;
      p += 2;
      const base = u(p, sb); p += sb;
      const ne = u(p, 2), ext = []; p += 2;
      for (let k = 0; k < ne && p < x.end; k++) {
        p += si;
        const o = u(p, so); p += so;
        const l = u(p, sl); p += sl;
        ext.push([base + o, l]);
      }
      loc.set(id, { method, ext });
    }
  }
  const exifId = [...types].find(([, t]) => t === 'Exif')?.[0];
  if (exifId !== undefined && loc.has(exifId)) {
    const { method, ext } = loc.get(exifId), shift = method === 1 && m.idat ? m.idat[0].start : 0, parts = [];
    if (method < 2) for (const [o, l] of ext) if (shift + o < b.length) parts.push(b.subarray(shift + o, l ? Math.min(b.length, shift + o + l) : b.length));
    const all = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
    let k = 0;
    for (const x of parts) { all.set(x, k); k += x.length; }
    if (all.length > 12) {
      let s = 4 + viewOf(all).getUint32(0);                   // الحقل الأول: بُعد ترويسة TIFF
      if (!/^(II|MM)$/.test(ascii(all, s, 2))) { s = -1; for (let i = 0; i < Math.min(64, all.length - 4); i++) if (/^(II\*\0|MM\0\*)$/.test(ascii(all, i, 4))) { s = i; break; } }
      if (s >= 0) res.tiff = all.subarray(s);
    }
  }

  // أبعاد الصورة الرئيسة ودورانها
  if (m.iprp) {
    const pr = childrenOf(b, dv, m.iprp[0]), props = pr.ipco ? [...boxes(b, dv, pr.ipco[0].start, pr.ipco[0].end)] : [];
    for (const x of pr.ipma || []) {
      const v = b[x.start], wide = b[x.start + 3] & 1;
      let p = x.start + 4;
      const n = u(p, 4); p += 4;
      for (let i = 0; i < n && p < x.end; i++) {
        const id = u(p, v < 1 ? 2 : 4); p += v < 1 ? 2 : 4;
        const c = b[p++];
        for (let k = 0; k < c; k++) {
          const idx = wide ? u(p, 2) & 0x7fff : b[p] & 0x7f; p += wide ? 2 : 1;
          const q = props[idx - 1];
          if (id !== primary || !q) continue;
          if (q.type === 'ispe') { res.width = u(q.start + 4, 4); res.height = u(q.start + 8, 4); }
          if (q.type === 'irot') res.irot = (b[q.start] & 3) * 90;       // عكس عقارب الساعة
          if (q.type === 'imir') res.imir = b[q.start] & 1;
        }
      }
    }
  }
  return res;
}

const HEIF_BRANDS = /^(heic|heix|heim|heis|hevc|hevx|mif1|msf1|miaf|MiHB|avif)$/;

/** رمز Orientation المكافئ لدوران حاوية HEIF */
const IROT = { 0: 1, 90: 8, 180: 3, 270: 6 };

/**
 * يقرأ كل ما يلزم من بايتات الصورة. لا يرمي خطأ مع ملف تالف، بل يعيد ما أمكن قراءته.
 * النتيجة: { meta, gps }، ولا يحوي meta أي أثر لإحداثيات GPS.
 */
export function readMetadata(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const meta = { format: 'unknown', bytes: b.length, width: 0, height: 0, orientation: null, containerOrientation: null, hasExif: false, makerNote: null, accel: null, tags: {} };
  let gps = null, tiff = null;
  try {
    if (b[0] === 0xff && b[1] === 0xd8) {
      const j = readJpeg(b);
      meta.format = 'jpeg'; meta.width = j.width; meta.height = j.height; tiff = j.tiff;
    } else if (ascii(b, 4, 4) === 'ftyp') {
      const n = Math.min(viewOf(b).getUint32(0), 256, b.length);
      const brands = [ascii(b, 8, 4)];
      for (let i = 16; i + 4 <= n; i += 4) brands.push(ascii(b, i, 4));
      if (brands.some((x) => HEIF_BRANDS.test(x))) {
        const h = readHeif(b);
        meta.format = 'heic'; meta.width = h.width; meta.height = h.height; tiff = h.tiff;
        meta.containerOrientation = h.imir === null ? IROT[h.irot] : null;
      }
    } else if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') {
      meta.format = 'png'; meta.width = viewOf(b).getUint32(16); meta.height = viewOf(b).getUint32(20);
    } else if (ascii(b, 0, 4) === 'II*\0' || ascii(b, 0, 4) === 'MM\0*') meta.format = 'tiff';
    const t = tiff && readTiff(tiff);
    if (t) {
      meta.hasExif = true;
      meta.tags = t.tags;
      meta.makerNote = t.makerNote;
      const o = t.tags.Orientation;
      if (o >= 1 && o <= 8) meta.orientation = o;
      const a = t.apple?.AccelerationVector;
      if (Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) && Math.hypot(...a) > 0.5 && Math.hypot(...a) < 2) meta.accel = a;
      gps = t.gps;
    }
  } catch (e) { meta.error = String(e && e.message || e); }
  return { meta, gps };
}

/** «+03:00» إلى دقائق، أو null */
export function parseOffset(s) {
  const m = /^\s*([+-])(\d{2}):?(\d{2})\s*$/.exec(s || '');
  if (!m) return /^\s*Z\s*$/i.test(s || '') ? 0 : null;
  const v = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  return Math.abs(v) <= 14 * 60 ? v : null;
}

export function formatOffset(min) {
  const a = Math.abs(min);
  return `${min < 0 ? '-' : '+'}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

/** يحلل «2026:12:28 21:30:15» إلى مكونات محلية، أو null */
export function parseLocal(s) {
  const m = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s || '');
  if (!m) return null;
  const [y, mo, d, h, mi, se] = m.slice(1).map(Number), ms = Date.UTC(y, mo - 1, d, h, mi, se), c = new Date(ms);
  return c.getUTCMonth() === mo - 1 && c.getUTCDate() === d && h < 24 && mi < 60 && se < 61 && y > 1990 ? ms : null;
}

/** فرق التوقيت على هذا الجهاز في تاريخ محلي معين، بالدقائق */
export function deviceOffset(localMs) {
  const d = new Date(localMs);
  return -new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getTimezoneOffset();
}

/**
 * زمن منتصف التعريض بالتوقيت العالمي.
 * manual: قيم أدخلها المستخدم { local, offsetMin }، وهي مقدمة على بيانات الصورة.
 * يعيد { utc, localMs, offsetMin, offsetFrom, timeFrom, exposure } أو null إن غاب الوقت.
 */
export function captureTime(meta, manual = {}, fallbackOffset = deviceOffset) {
  const t = meta.tags || {};
  let timeFrom = 'DateTimeOriginal', localMs = parseLocal(t.DateTimeOriginal), sub = t.SubSecTimeOriginal;
  if (localMs === null) { timeFrom = 'DateTimeDigitized'; localMs = parseLocal(t.DateTimeDigitized); sub = t.SubSecTimeDigitized; }
  if (localMs === null) { timeFrom = 'DateTime'; localMs = parseLocal(t.DateTime); sub = t.SubSecTime; }
  if (localMs !== null && /^\d+/.test(sub || '')) localMs += Math.round(Number('0.' + /^\d+/.exec(sub)[0]) * 1000);
  if (Number.isFinite(manual.local)) { localMs = manual.local; timeFrom = 'manual'; }
  if (localMs === null) return null;
  let offsetMin = parseOffset(t.OffsetTimeOriginal), offsetFrom = 'OffsetTimeOriginal';
  if (offsetMin === null) { offsetMin = parseOffset(t.OffsetTimeDigitized); offsetFrom = 'OffsetTimeDigitized'; }
  if (offsetMin === null) { offsetMin = parseOffset(t.OffsetTime); offsetFrom = 'OffsetTime'; }
  if (Number.isFinite(manual.offsetMin)) { offsetMin = manual.offsetMin; offsetFrom = 'manual'; }
  if (offsetMin === null) { offsetMin = fallbackOffset(localMs); offsetFrom = 'device'; }
  const exposure = t.ExposureTime > 0 && t.ExposureTime < 120 ? t.ExposureTime : 0;
  return { utc: localMs - offsetMin * 60000 + exposure * 500, localMs, offsetMin, offsetFrom, timeFrom, exposure };
}

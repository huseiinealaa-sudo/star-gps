import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { at, record } from './helpers.js';
import { readMetadata, captureTime, parseOffset, parseLocal, formatOffset } from '../app/core/meta.js';
import { buildTiff, insertExif } from '../app/core/exif-write.js';
import { upFromAccel, accelFromUp, upFromDevice, storedRotation, applyOrientation, undoOrientation, orientedSize, focalPx } from '../app/core/camera.js';

const file = (n) => new Uint8Array(fs.readFileSync(at('tests/fixtures', n)));
const near = (a, b, eps = 1e-5) => a.every((x, i) => Math.abs(x - b[i]) < eps);
let checks = 0, total = 0, passed = 0;
const test = (name, fn) => { total++; nodeTest(name, () => { fn(); passed++; }); };
const ok = (c, m) => { checks++; assert.ok(c, m); };
const eq = (a, b, m) => { checks++; assert.equal(a, b, m); };

test('JPEG وHEIC مرمّزان بمكتبات مستقلة (Pillow وlibheif) بترتيبي البايتات', () => {
  for (const [f, fmt, offset, off] of [['pillow-be.jpg', 'jpeg', '-04:30', -270], ['pillow-le.jpg', 'jpeg', '+05:45', 345], ['pillow-full.heic', 'heic', '-04:30', -270]]) {
    const { meta, gps } = readMetadata(file(f));
    eq(meta.format, fmt, f); eq(meta.width, 96, f); eq(meta.height, 64, f);
    eq(meta.tags.Model, 'iPhone 12'); eq(meta.tags.FocalLengthIn35mmFormat, 26); eq(meta.tags.OffsetTimeOriginal, offset);
    ok(near(meta.accel, [0.1, -0.2, 0.97]), `${f}: ${meta.accel}`);
    ok(Math.abs(gps.lat + 12.51) < 1e-6 && Math.abs(gps.lon + 70.25) < 1e-6);
    const t = captureTime(meta);
    // منتصف التعريض: 0.5 ثانية من الكسر + نصف ثانيتي التعريض
    eq(t.utc, Date.UTC(2026, 2, 1, 0, 15, 7) + 500 + 1000 - off * 60000, f);
    eq(t.offsetFrom, 'OffsetTimeOriginal');
  }
});

test('ترويسات صور iPhone حقيقية: القيم مطابقة لما يقرؤه ExifTool', () => {
  const cases = [
    ['iphone13-portrait.heic', 'heic', 'iPhone 13 Pro Max', 4032, 3024, 6, [0.004865318541, -0.991486848, -0.152908355], 26, '+01:00', '2022:02:16 12:55:41'],
    ['iphone11-landscape.jpg', 'jpeg', 'iPhone 11 Pro Max', 4032, 3024, 1, [-1.017066836, -0.0183960367, -0.002232680796], 26, '-05:00', '2021:04:24 14:52:29'],
    ['iphone11-edited.heic', 'heic', 'iPhone 11 Pro Max', 2566, 3313, null, [0.04538494722, -0.8529752501, -0.4998340304], 26, '-05:00', '2021:04:11 15:47:53'],
    ['iphone6-upward.jpg', 'jpeg', 'iPhone 6', 3264, 2448, 1, [-0.789119171, -0.053894081, 0.6027693639], 57, undefined, '2015:04:10 20:12:23'],
  ];
  for (const [f, fmt, model, w, h, o, a, f35, offset, time] of cases) {
    const { meta, gps } = readMetadata(file(f));
    eq(meta.format, fmt, f); eq(meta.tags.Model, model, f); eq(meta.width, w, f); eq(meta.height, h, f); eq(meta.orientation, o, f);
    eq(meta.tags.FocalLengthIn35mmFormat, f35, f); eq(meta.tags.OffsetTimeOriginal, offset, f); eq(meta.tags.DateTimeOriginal, time, f);
    ok(near(meta.accel, a, 1e-9), f);
    eq(gps, null);                                         // حُذفت من ملفات الاختبار
  }
  eq(readMetadata(file('iphone13-portrait.heic')).meta.containerOrientation, 6);
});

test('محاور المتجه: اتجاه «أعلى» المحسوب يوافق مضمون الصور الحقيقية', () => {
  // شوهدت الصور الأصلية: مطبخ والكاميرا مائلة قليلاً إلى أسفل، وطريق والأفق في الوسط، وزهرة على الأرض، وأغصان متدلية فوق المصوّر
  const up = (f) => { const { meta } = readMetadata(file(f)); return { u: upFromAccel(meta.accel), rot: storedRotation(meta).code, o: meta.orientation ?? 1 }; };
  const tilt = (u) => Math.asin(u[2]) * 180 / Math.PI;     // ارتفاع محور الكاميرا عن الأفق
  const kitchen = up('iphone13-portrait.heic'), road = up('iphone11-landscape.jpg'), flower = up('iphone11-edited.heic'), vine = up('iphone6-upward.jpg');
  ok(tilt(kitchen.u) < -5 && tilt(kitchen.u) > -12); ok(Math.abs(tilt(road.u)) < 1); ok(tilt(flower.u) < -25); ok(tilt(vine.u) > 30);
  // «أعلى» المشهد هو أعلى الصورة المعروضة: يمين الخام يصير أسفل العرض عند Orientation = 6
  ok(near(kitchen.u, [-0.988, 0.005, -0.152], 0.01), String(kitchen.u));
  ok(near(road.u, [-0.018, -1, -0.002], 0.01), String(road.u));
  eq(kitchen.rot, 1); eq(road.rot, 1); eq(flower.rot, 6);  // الصورة المعدلة مخزنة طولياً، فاستُنتج دورانها
});

test('العلاقة بين حساس الحركة ومتجه الصورة وإطار الكاميرا', () => {
  // هاتف قائم طولياً: الأعلى +y في إطار الهاتف، ومتجه Apple (0,-1,0)
  ok(near(upFromDevice([0, 1, 0]), upFromAccel([0, -1, 0])));
  // هاتف مستلقٍ وشاشته إلى أسفل، فالكاميرا نحو السمت: الأعلى هو محور الكاميرا الأمامي
  ok(near(upFromDevice([0, 0, -1]), [0, 0, 1])); ok(near(upFromAccel([0, 0, 1]), [0, 0, 1]));
  // أفقي وزر الشاشة الرئيسة إلى اليمين: الأعلى هو أعلى الصورة الخام
  ok(near(upFromAccel([-1, 0, 0]), [0, -1, 0]));
  ok(near(accelFromUp(upFromAccel([0.6, -0.48, 0.64])), [0.6, -0.48, 0.64]));
  for (let o = 1; o <= 8; o++) {
    const [x, y] = applyOrientation(o, 700, 90, 4032, 3024), [w, h] = orientedSize(o, 4032, 3024);
    ok(x >= 0 && y >= 0 && x <= w && y <= h); ok(near(undoOrientation(o, x, y, 4032, 3024), [700, 90]));
  }
  ok(near(applyOrientation(6, 0, 0, 4032, 3024), [3024, 0]));      // أعلى يسار الخام يصير أعلى يمين العرض
  // iPhone 12: بعد بؤري 4.2 مم وبكسل 1.4 ميكرون، أي 3000 بكسل. المكافئ المكتوب 26 مقرب إلى عدد صحيح
  ok(Math.abs(focalPx(26, 4032, 3024) / 3000 - 1) < 0.02);
});

test('ما يكتبه التطبيق للسماء التجريبية يُقرأ كما كُتب', () => {
  const a = [0.0123, -0.4567, 0.8895], tiff = buildTiff({ localMs: Date.UTC(2026, 11, 28, 21, 30, 15), offset: '+03:00', subsec: '250', exposure: 3, f35: 24, focal: 6.765, accel: a, lens: 'x', width: 4032, height: 3024, gps: { lat: 33.3152, lon: 44.3661, acc: 5 } });
  const { meta, gps } = readMetadata(insertExif(file('pillow-be.jpg'), tiff));
  ok(near(meta.accel, a)); eq(meta.orientation, 6); eq(meta.tags.FocalLengthIn35mmFormat, 24); eq(captureTime(meta).utc, Date.UTC(2026, 11, 28, 18, 30, 15) + 250 + 1500);
  ok(Math.abs(gps.lat - 33.3152) < 1e-6);
  ok(!JSON.stringify(meta).includes('33.3') && !('gps' in meta), 'لا أثر للإحداثيات في البيانات التي تصل إلى الحساب');
});

test('غياب البيانات كلها أو بعضها يُكشف ولا يُخترع بدل عنه', () => {
  for (const f of ['pillow-stripped.jpg', 'pillow-stripped.heic']) {
    const { meta, gps } = readMetadata(file(f));
    eq(meta.hasExif, false); eq(meta.accel, null); eq(gps, null); eq(captureTime(meta), null); eq(meta.width, 96);
  }
  const a = readMetadata(file('pillow-nonote.jpg')).meta;
  eq(a.hasExif, true); eq(a.makerNote, null); eq(a.accel, null);
  const b = readMetadata(file('pillow-noaccel.jpg')).meta;
  eq(b.makerNote.apple, true); eq(b.accel, null);
  for (const bad of [new Uint8Array(0), new Uint8Array(3), new TextEncoder().encode('not an image at all, just text')]) { const r = readMetadata(bad); eq(r.meta.format, 'unknown'); eq(r.meta.accel, null); }
  // متجه غير معقول (أصفار) يُرفض
  eq(readMetadata(insertExif(file('pillow-be.jpg'), buildTiff({ accel: [0, 0, 0] }))).meta.accel, null);
});

test('ملف مبتور أو تالف في أي موضع لا يوقف القارئ', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (const f of ['pillow-be.jpg', 'pillow-full.heic', 'iphone13-portrait.heic', 'iphone11-landscape.jpg']) {
    const b = file(f), step = Math.max(1, Math.floor(b.length / 400));
    for (let n = 0; n < b.length; n += step) readMetadata(b.subarray(0, n));
    for (let k = 0; k < 400; k++) { const c = b.slice(); for (let i = 0; i < 6; i++) c[Math.floor(rnd() * Math.min(c.length, 6000))] = Math.floor(rnd() * 256); readMetadata(c); }
  }
  checks++;
});

test('فروق التوقيت: الموجبة والسالبة وأنصاف الساعات وعبور منتصف الليل والغياب', () => {
  const at_ = (offset, local = Date.UTC(2026, 0, 1, 1, 30, 0)) => captureTime(readMetadata(insertExif(file('pillow-be.jpg'), buildTiff({ localMs: local, offset }))).meta, {}, () => 180);
  eq(at_('+03:00').utc, Date.UTC(2025, 11, 31, 22, 30)); eq(at_('-08:00').utc, Date.UTC(2026, 0, 1, 9, 30)); eq(at_('+05:45').utc, Date.UTC(2025, 11, 31, 19, 45));
  eq(at_('-03:30').utc, Date.UTC(2026, 0, 1, 5, 0)); eq(at_('+00:00').utc, Date.UTC(2026, 0, 1, 1, 30)); eq(at_('+14:00').utc, Date.UTC(2025, 11, 31, 11, 30));
  const none = at_(undefined);
  eq(none.offsetFrom, 'device'); eq(none.offsetMin, 180);                       // يُفترض توقيت الجهاز ويُنبَّه المستخدم إليه
  eq(at_('garbage').offsetFrom, 'device');
  const { meta } = readMetadata(file('pillow-nonote.jpg'));
  const m = captureTime(meta, { offsetMin: -60, local: Date.UTC(2026, 5, 1, 0, 0) });
  eq(m.utc, Date.UTC(2026, 5, 1, 1, 0) + 1000); eq(m.offsetFrom, 'manual'); eq(m.timeFrom, 'manual');   // ما يدخله المستخدم مقدّم
  eq(parseOffset('+03:00'), 180); eq(parseOffset('-0330'), -210); eq(parseOffset('Z'), 0); eq(parseOffset('+25:00'), null); eq(parseOffset(''), null);
  eq(formatOffset(-210), '-03:30'); eq(formatOffset(180), '+03:00');
  eq(parseLocal('0000:00:00 00:00:00'), null); eq(parseLocal('2026:02:30 10:00:00'), null); eq(parseLocal('2026:12:28 21:30:15'), Date.UTC(2026, 11, 28, 21, 30, 15));
});

nodeTest.after(() => record(6, 'قراءة البيانات من JPEG وHEIC، وغيابها، وفروق التوقيت', 'نجاح كل الفحوص',
  `نجح ${passed} من ${total} اختبارات (${checks} فحصاً)، منها ترويسات 4 صور iPhone حقيقية`, passed === total));

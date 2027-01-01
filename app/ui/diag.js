// «تشخيص»: كل ما قُرئ من الصورة، وكل خطوة في الحساب، بأرقامها.
// كل صف: الاسم العربي، وتحته الاسم التقني الإنكليزي إن وُجد، ثم القيمة معزولة الاتجاه.
import { h, fill, ltr, num, km, latText, lonText, when, offsetText, NOUNS, plural } from './text.js';
import { copy, statusOf } from './session.js';

const ORIENT = { 1: 'بلا دوران', 2: 'معكوسة أفقياً', 3: 'مدوّرة 180 درجة', 4: 'معكوسة رأسياً', 5: 'معكوسة ومدوّرة 270 درجة', 6: 'تُعرض مدوّرة 90 درجة مع عقارب الساعة', 7: 'معكوسة ومدوّرة 90 درجة', 8: 'تُعرض مدوّرة 270 درجة مع عقارب الساعة' };
const FROM = { OffsetTimeOriginal: 'من الصورة', OffsetTimeDigitized: 'من الصورة', OffsetTime: 'من الصورة', DateTimeOriginal: 'من الصورة', DateTimeDigitized: 'من الصورة', DateTime: 'من الصورة', manual: 'أدخلته أنت', device: 'توقيت هذا الجهاز، لأن الصورة لا تحمله' };
const PATH = { native: 'فاك الضغط المدمج في المتصفح', image: 'عنصر الصورة في الصفحة', libheif: 'مكتبة libheif المضمّنة' };
const partName = (p) => { const [, kind, deg] = /^(altitude|flipped)>(\d+)$/.exec(p) || []; return kind === 'altitude' ? `النقاط الأعلى من ${deg} درجة` : kind ? `النقاط الأعلى من ${deg} درجة بعد عكس إشارة المتجه` : { all: 'كل النقاط', center: 'وسط الصورة', stars: 'رقعة السماء التي فيها النجوم المتطابقة' }[p] || `جزء من الصورة: ${{ 'x-low': 'أول العرض', 'x-high': 'آخر العرض', 'y-low': 'أول الارتفاع', 'y-high': 'آخر الارتفاع' }[p] || p}`; };

const vec = (v, d = 4) => (v ? ltr(v.map((x) => num(x, d)).join(', ')) : 'غائب');
const val = (v, unit = '') => (v === undefined || v === null || v === '' ? 'غائب' : ltr(`${v}${unit}`));
const kv = (rows) => h('table.kv', h('tbody', rows.filter(Boolean).map(([name, value, tag]) => h('tr', h('th', { scope: 'row' }, name, tag && h('small', { dir: 'ltr' }, tag)), h('td', value)))));
const grid = (heads, rows) => h('div.scroll', { tabindex: '0', role: 'group', 'aria-label': heads.join('، ') }, h('table.grid', h('thead', h('tr', heads.map((t) => h('th', { scope: 'col' }, t)))), h('tbody', rows.map((r) => h('tr', r.map((c) => h('td', c)))))));
const step = (n, title, ...body) => h('section.step', h('h3', h('span.step-n', String(n)), title), body);

export class Diag {
  constructor(root, sessions) {
    this.root = root; this.sessions = sessions; this.id = null;
    this.select = h('select', { 'aria-label': 'الصورة', onchange: () => { this.id = Number(this.select.value); this.body(); } });
    this.main = h('div');
    this.bar = h('div.diag-bar', h('label', 'الصورة', this.select), h('button.second', { type: 'button', onclick: (e) => copy(e.currentTarget, this.report()) }, 'انسخ التشخيص'));
    this.empty = h('p.empty', 'لا توجد صور بعد. اختر صورة من «صوري»، أو ولّد سماء من «سماء تجريبية»، ثم عُد إلى هنا لترى كل خطوة في الحساب.');
    root.append(this.empty, this.bar, this.main);
  }
  all() { return this.sessions.flatMap((s) => s.photos.map((p, i) => ({ s, p, name: `${s.key === 'my' ? 'صوري' : 'سماء تجريبية'}: الصورة ${i + 1}` }))); }
  /** session: الجلسة التي تغيرت، فتُعرض صورتها المختارة */
  update(session) {
    const list = this.all();
    if (session?.current) this.id = session.current;
    if (!list.some((x) => x.p.id === this.id)) this.id = list[0]?.p.id ?? null;
    this.empty.hidden = list.length > 0; this.bar.hidden = this.main.hidden = !list.length;
    fill(this.select, list.map((x) => h('option', { value: String(x.p.id), selected: x.p.id === this.id }, x.name)));
    if (!this.root.hidden) this.body();
  }
  entry() { return this.all().find((x) => x.p.id === this.id); }

  body() {
    const e = this.entry();
    if (!e) { fill(this.main); return; }
    const { p, s } = e, r = p.res;
    if (!r) { fill(this.main, h('p.empty', p.step ? 'الصورة قيد المعالجة.' : statusOf(p))); return; }
    const m = r.meta, t = m.tags, i = r.inputs, sol = r.sol, st = r.stats;
    fill(this.main,
      step(1, 'قراءة الملف', kv([
        ['الاسم', h('bdi', p.name || 'بلا اسم')], ['الصيغة', val(m.format.toUpperCase())], ['الحجم', val(num(m.bytes / 1048576, 2), ' MB')], ['الأبعاد المخزنة', ltr(`${m.width} × ${m.height}`)],
        ['الشركة', val(t.Make), 'Make'], ['الجهاز', val(t.Model), 'Model'], ['العدسة', val(t.LensModel), 'LensModel'], ['البرنامج', val(t.Software), 'Software'],
        ['الوقت المحلي', val(t.DateTimeOriginal), 'DateTimeOriginal'], ['أجزاء الثانية', val(t.SubSecTimeOriginal), 'SubSecTimeOriginal'], ['فرق التوقيت', val(t.OffsetTimeOriginal ?? t.OffsetTime), 'OffsetTimeOriginal'],
        ['مدة التعريض', t.ExposureTime ? ltr(`${num(t.ExposureTime, t.ExposureTime < 1 ? 4 : 1)} s`) : 'غائبة', 'ExposureTime'], ['الحساسية', val(t.ISO), 'ISO'], ['فتحة العدسة', t.FNumber ? ltr(`f/${num(t.FNumber, 2)}`) : 'غائبة', 'FNumber'],
        ['البعد البؤري', val(t.FocalLength && num(t.FocalLength, 2), ' mm'), 'FocalLength'], ['البعد البؤري المكافئ', val(t.FocalLengthIn35mmFormat, ' mm'), 'FocalLengthIn35mmFormat'], ['التقريب الرقمي', val(t.DigitalZoomRatio), 'DigitalZoomRatio'],
        ['وسم الاتجاه', m.orientation ? [ltr(m.orientation), `، ${ORIENT[m.orientation]}`] : 'غائب', 'Orientation'], m.format === 'heic' && ['دوران الحاوية', m.containerOrientation ? [ltr(m.containerOrientation), `، ${ORIENT[m.containerOrientation]}`] : 'غير معروف', 'irot'],
        ['ملاحظات Apple', m.makerNote ? (m.makerNote.apple ? `موجودة، حجمها ${m.makerNote.size} بايت` : 'موجودة، لكنها ليست من Apple') : 'غائبة', 'MakerNote'], ['متجه الجاذبية', vec(m.accel, 5), 'AccelerationVector'],
        ['إحداثيات GPS', r.hasGps ? 'موجودة، ومعزولة عن الحساب' : 'غائبة', 'GPSInfo'],
      ])),
      step(2, 'تجهيز مدخلات الحساب', kv([
        i.time && ['الوقت المستعمل', [when(i.time.localMs, true), `. ${FROM[i.time.timeFrom]}`]], i.time && ['فرق التوقيت المستعمل', [ltr(offsetText(i.time.offsetMin)), `، ${FROM[i.time.offsetFrom]}`]],
        ['منتصف التعريض بالتوقيت العالمي', i.time ? ltr(new Date(i.time.utc).toISOString().replace('T', ' ').slice(0, 21)) : 'مجهول', 'UTC'],
        ['البعد البؤري المستعمل', i.f35From === 'assumed' ? [ltr(i.f35.join(' / ')), '، قيم الكاميرا الأساسية لأن الصورة لا تحمله'] : ltr(`${i.f35[0]} mm`)],
        ['دوران البكسلات المخزنة عن المستشعر', i.rot.code === 1 ? 'لا يوجد' : ORIENT[i.rot.code]],
        ['اتجاه الأعلى في محاور الكاميرا', vec(i.up, 5), 'x, y, z'], ['مصدر الاتجاه', i.upFrom === 'apple' ? 'متجه الجاذبية في الصورة' : i.upFrom === 'sensor' ? 'حساس الحركة في الهاتف' : 'لا يوجد'],
        i.up && ['ميل الكاميرا عن الرأسي', `${num(Math.acos(Math.max(-1, Math.min(1, i.up[2]))) * 180 / Math.PI, 2)} درجة`],
      ])),
      step(3, 'فك الضغط وكشف النجوم', kv([
        ['طريقة فك الضغط', PATH[r.path] || r.path], ['أبعاد التحليل', ltr(`${r.view.w} × ${r.view.h}`)], ['الدوران الذي طبّقه المتصفح', ORIENT[r.view.applied]],
        ['سطوع الخلفية', val(num(st.background, 1))], ['ضوضاء الخلفية', val(num(st.noise, 2))], ['بقع أضيئت فوق الضوضاء', val(st.found + st.rejected.large + st.rejected.long + st.rejected.hot + st.rejected.crowded)],
        ['استُبعد لأنه واسع كالغيوم', val(st.rejected.large)], ['استُبعد لأنه مستطيل', val(st.rejected.long)], ['استُبعد لأنه بكسل ساخن', val(st.rejected.hot)], ['استُبعد لازدحامه', val(st.rejected.crowded)],
        ['النقاط المقبولة', val(r.count)], ['زمن فك الضغط', val(num(r.times.decode), ' ms')], ['زمن الكشف', val(num(r.times.detect), ' ms')],
      ])),
      r.log && step(4, 'التعرّف بمثلثات النجوم', grid(['الجزء', 'البعد البؤري', 'النقاط', 'حد القدر', 'الفرضيات', 'الزمن'], r.log.stages.map((x) => [partName(x.part), ltr(`${num(x.f35, 1)} mm`), ltr(`${x.points} / ${x.of}`), ltr(num(x.mag, 1)), ltr(x.hypotheses), ltr(`${x.ms} ms`)])),
        kv([['المثلثات المجرّبة', val(r.log.triangles)], ['الاتجاهات المفترضة', val(r.log.hypotheses)], ['ما وصل منها إلى الضبط', val(r.log.refined)], ['الزمن الكلي', val(num(r.times.solve), ' ms')]])),
      r.log && step(5, 'شرط القبول', this.verdict(r)),
      sol && step(6, 'ضبط الاتجاه والعدسة بالمربعات الصغرى', kv([
        ['البعد البؤري المكتوب', ltr(`${num(sol.f35, 2)} mm`)], ['البعد البؤري بعد الضبط', [ltr(`${num(sol.f35fit, 2)} mm`), '، والفرق ', ltr(`${num(100 * (sol.f35fit / sol.f35 - 1), 2)}%`)]], ['البعد البؤري بالبكسل', val(num(sol.cam.f, 1), ' px')],
        ['إزاحة مركز العدسة', ltr(`${num(sol.cam.cx - sol.frame.W / 2, 1)}, ${num(sol.cam.cy - sol.frame.H / 2, 1)} px`)], ['تشوه العدسة', ltr(`${num(sol.cam.k1, 4)}, ${num(sol.cam.k2, 4)}`), 'k1, k2'],
        ['متوسط خطأ النجوم', [ltr(`${num(sol.rms, 2)} px`), `، أي ${num(sol.rms / sol.cam.f * 206265, 0)} ثانية قوسية`]], ['مركز الصورة في السماء', ltr(`${num(sol.axis[0], 3)}°, ${num(sol.axis[1], 3)}°`), 'RA, Dec'], sol.planets.length > 0 && ['كواكب داخل الإطار', sol.planets.join('، ')],
      ])),
      sol && step(7, 'من السمت إلى الموقع', this.zenith(r, sol)),
      sol && step(8, `النجوم المتطابقة (${sol.matches.length})`, grid(['النجم', 'الكوكبة', 'القدر', 'الخطأ', 'الموضع'], sol.matches.map((x) => [x.ar || ltr(`HIP ${x.hip}`), x.con, ltr(num(x.mag, 1)), ltr(`${num(x.off, 1)} px`), ltr(`${num(x.x)}, ${num(x.y)}`)]))),
      s.place && step(9, 'دمج الصور ودائرة الخطأ', this.merge(s)),
      s.place && s.gps.length > 0 && step(10, 'المقارنة بإحداثيات GPS بعد انتهاء الحساب', kv(s.gps.map((g) => [`الصورة ${s.photos.findIndex((x) => x.id === g.id) + 1}`, `${latText(g.lat)}، ${lonText(g.lon)}، والمسافة ${km(g.km)}`]))));
  }

  verdict(r) {
    const s = r.ok ? r.sol : r.best, row = (name, ok, got, need) => [name, ltr(got), ltr(need), h(`b.${ok ? 'yes' : 'no'}`, ok ? 'تحقق' : 'لم يتحقق')];
    if (!s) return h('p.note', r.reason === 'few' ? 'النقاط المقبولة أقل من 7، فلم تبدأ المقارنة.' : 'لم تصل أي فرضية إلى مرحلة الضبط.');
    return [grid(['الشرط', 'القيمة', 'الحد', 'النتيجة'], [row('عدد الأجرام المتطابقة (نجوم وكواكب)', s.matched >= 5, `${s.matched} / ${s.total}`, '5'), row('نسبة النقاط المتطابقة', s.share >= 0.6, `${num(100 * s.share)}%`, '60%'), row('رجحان التطابق على المصادفة', s.evidence >= (s.matched < 7 ? 20 : 12), num(s.evidence, 1), s.matched < 7 ? '20' : '12')]),
      h('p.note', r.ok ? `قُبل التعرّف من: ${partName(r.sol.part)}. وبعد الضبط النهائي صار عدد النجوم المتطابقة في الصورة كلها ${r.sol.allMatched}.` : 'لم يتحقق الشرط كاملاً، فلم يُعرض أي موقع.')];
  }
  zenith(r, s) {
    if (!s.zenith) return h('p.note', 'اتجاه الجاذبية غائب، فلا يُعرف السمت ولا الموقع.');
    const [ra, dec] = s.zenith;
    return [kv([
      ['ميل السمت', ltr(`${num(dec, 4)}°`), 'Declination'], ['المطلع المستقيم للسمت', ltr(`${num(ra, 4)}°`), 'Right Ascension'], ['زمن غرينتش النجمي', ltr(`${num(s.gast, 4)}°`), 'GAST'],
      s.place && ['خط العرض = ميل السمت', latText(s.place.lat)], s.place && ['خط الطول = المطلع المستقيم ناقص زمن غرينتش النجمي', lonText(s.place.lon)],
      ['فحص الأفق', s.flipped ? 'كانت النجوم تحت الأفق، فعُكست إشارة المتجه' : r.tilt === 'bad' ? `متعارض: ${num(100 * s.conflict)}% من النجوم تحت الأفق` : 'كل النجوم المتطابقة فوق الأفق'],
    ]), s.place && h('p.note', 'أُهملت حركة القطب، وأثرها أقل من 20 متراً.')];
  }
  merge(s) {
    const p = s.place, nums = new Map(s.photos.map((x, i) => [x.id, i + 1]));
    return [grid(['الصورة', 'خط العرض', 'خط الطول', 'بعدها عن النتيجة'], p.photos.map((x) => [`${nums.get(x.id)}${x.dropped ? ' (مستبعدة)' : ''}`, latText(x.lat), lonText(x.lon), km(x.fromMean)])),
      kv([['النتيجة من', plural(p.photos.filter((x) => !x.dropped).length, NOUNS.photo)], ['المتوسط الموزون', `${latText(p.lat)}، ${lonText(p.lon)}`], p.photos.length > 1 && ['المتوسط الحسابي البسيط', `${latText(p.simple.lat)}، ${lonText(p.simple.lon)}`],
        ['نصف قطر دائرة 50%', km(p.r50)], ['نصف قطر دائرة 95%', km(p.r95)], p.photos.length > 1 && ['انحياز الحساس المقدّر', ltr(`${p.bias.b.map((v) => num(v, 2)).join('°, ')}°`)], ['نصيب الانحياز الباقي في الخطأ', `${num(100 * p.biasLeft)}%`],
        ['طريقة التصوير', p.held ? 'باليد، لأن الهاتف مائل' : 'على سطح ثابت'], p.held && ['اهتزاز اليد المقدّر', p.photos.length > 1 ? `${num(p.hand, 2)} درجة` : 'لا يُعرف من صورة واحدة'],
        p.photos.length > 1 && ['توافق الصور', [ltr(`χ² = ${num(p.chi2, 1)}, dof = ${p.dof}`), p.consistent ? '، متوافقة' : '، غير متوافقة']], ['ارتفاع الشمس في المكان', `${num(Math.abs(p.sunAlt), 1)} درجة ${p.sunAlt < 0 ? 'تحت الأفق' : 'فوق الأفق'}`]])];
  }

  /** نص التشخيص للنسخ. لا يحوي إحداثيات GPS ولا اسم الملف */
  report() {
    const e = this.entry();
    if (!e?.p.res) return '';
    const { overlay, ...r } = e.p.res, { gps, ...place } = e.s.place || {}, round = (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Number(v.toPrecision(9)) : v);
    return JSON.stringify({ app: 'samt', agent: navigator.userAgent, photo: r, place: e.s.place && { ...place, cities: undefined, gov: place.gov?.slice(0, 4), dist: undefined } }, round, 1);
  }
}

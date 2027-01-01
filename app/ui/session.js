// جلسة: مجموعة صور لمكان واحد، ونتيجتها، وواجهتها. تستعملها «صوري» و«سماء تجريبية» معاً.
import { h, fill, icon, ltr, num, km, pct, latText, lonText, when, offsetText, plural, NOUNS } from './text.js';
import { panel } from './panel.js';
import { StarMap } from './map.js';
import { PhotoView } from './photo.js';
import { distanceKm } from '../core/geo.js';

export const STEPS = { queued: 'في الانتظار', read: 'أقرأ بيانات الصورة', decode: 'أفك ضغط الصورة', detect: 'أبحث عن النجوم', solve: 'أتعرّف على السماء' };
let nextId = 1;

export class Session {
  constructor(key, root, app) {
    this.key = key; this.root = root; this.app = app; this.photos = []; this.place = null; this.gps = []; this.truth = null; this.current = null; this.stale = false;
    this.build();
  }

  /* ───── الهيكل ───── */
  build() {
    this.resultText = h('div.result-text'); this.resultMore = h('div.result-more'); this.legend = h('div.legend');
    this.map = panel('map', 'خريطة الموقع ودائرة الخطأ', (canvas, opt) => new StarMap(canvas, opt), [['plus', 'تكبير', (m) => m.zoom(1.7)], ['minus', 'تصغير', (m) => m.zoom(1 / 1.7)], ['home', 'العودة إلى النتيجة', () => this.fitMap()]]);
    this.result = h('section.result', { hidden: true }, this.resultText, h('div.map-side', this.map.el, this.legend, mapCredit()), this.resultMore);

    this.view = panel('photo', 'الصورة وفوقها خطوط الكوكبات وأسماء النجوم', (canvas, opt) => new PhotoView(canvas, opt), [['plus', 'تكبير', (v) => v.zoom(1.7)], ['minus', 'تصغير', (v) => v.zoom(1 / 1.7)]]);
    this.strip = h('div.strip', { role: 'group', 'aria-label': 'الصور' }); this.info = h('div.info');
    this.layers = h('div.chips', [['lines', 'خطوط الكوكبات'], ['names', 'الأسماء'], ['dots', 'النقاط المكتشفة']].map(([k, t]) => {
      const v = this.view.api, b = h('button.chip', { type: 'button', 'aria-pressed': String(v.layers[k]), onclick: () => { v.layers[k] = !v.layers[k]; b.setAttribute('aria-pressed', String(v.layers[k])); v.redraw(); } }, t);
      return b;
    }));
    this.shots = h('section.shots', { hidden: true }, h('h2', 'الصور'), this.strip, h('div.photo-side', this.view.el, this.layers), this.info);
    this.root.append(this.result, this.shots);
  }

  /* ───── الصور ───── */
  addFiles(files) {
    for (const file of files) {
      const p = { id: nextId++, file, name: file.name || '', manual: {}, step: 'queued', res: null, bitmap: null, error: null };
      this.photos.push(p); this.app.byId.set(p.id, { session: this, photo: p });
      this.app.send({ type: 'photo', id: p.id, file, manual: p.manual });
    }
    if (this.current === null && this.photos.length) this.current = this.photos[0].id;
    this.stale = true; this.render();
  }
  remove(id) {
    const p = this.photos.find((x) => x.id === id);
    if (!p) return;
    const at = this.photos.indexOf(p);
    p.bitmap?.close?.(); this.photos.splice(at, 1); this.app.byId.delete(id); this.app.send({ type: 'forget', id });
    if (this.current === id) this.current = (this.photos[at] || this.photos[at - 1])?.id ?? null;
    if (!this.photos.length) { this.place = null; this.gps = []; }
    this.stale = true; this.settle(); this.render();
  }
  clear() { for (const p of this.photos) { p.bitmap?.close?.(); this.app.byId.delete(p.id); this.app.send({ type: 'forget', id: p.id }); } this.photos = []; this.current = null; this.place = null; this.gps = []; this.truth = null; this.stale = false; this.render(); }

  /** يعيد حساب صورة بعد تعديل يدوي: وقت أو ميل. البكسلات لا تُفك من جديد */
  redo(p, manual) {
    if (!p.res) return;
    p.manual = { ...p.manual, ...manual }; p.step = 'solve'; p.res = { ...p.res, ok: false, reason: 'redo' }; this.stale = true;
    this.app.send({ type: 'again', id: p.id, manual: p.manual }); this.render();
  }

  onMessage(p, m) {
    if (m.type === 'step') p.step = m.step;
    if (m.type === 'preview') { p.bitmap = m.bitmap; p.thumb = null; }
    if (m.type === 'photo') { p.res = m; p.step = null; }
    if (m.type === 'error') { p.error = m.message; p.step = null; }
    const done = m.type === 'photo' || m.type === 'error';
    if (done) { this.app.say(`الصورة ${this.photos.indexOf(p) + 1}: ${statusOf(p)}`); this.settle(); }
    this.renderStrip(); if (p.id === this.current) this.renderPhoto();
    if (done) this.app.changed(this);
  }
  /** حين تنتهي كل الصور يُطلب الموقع المشترك */
  settle() {
    if (this.photos.some((p) => p.step)) return;
    const ids = this.photos.filter((p) => p.res?.ok && p.res.tilt === 'ok').map((p) => p.id);
    this.gps = [];
    if (ids.length) this.app.send({ type: 'locate', session: this.key, ids }); else { this.place = null; this.stale = false; this.renderResult(); }
  }
  onPlace(place) {
    if (this.photos.some((p) => p.step)) return;
    const first = !this.place;
    this.place = place; this.stale = false; this.renderResult(); this.fitMap(); this.app.changed(this);
    if (place) this.app.say(`${headline(place)}. دائرة الخطأ ${km(place.r95)}.`);
    if (place && first) this.result.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  onGps(list) { this.gps = this.place ? list : []; this.renderResult(); this.fitMap(); this.app.changed(this); }
  select(id) { this.current = id; this.renderStrip(); this.renderPhoto(); this.app.changed(this); }

  render() { this.renderStrip(); this.renderPhoto(); this.renderResult(); this.app.changed(this); }

  /* ───── النتيجة ───── */
  fitMap() {
    const p = this.place;
    if (!p) return;
    const far = Math.max(p.r95, this.truth ? distanceKm(p.lat, p.lon, this.truth.lat, this.truth.lon) : 0, ...this.gps.map((g) => g.km).filter((d) => d < 6 * p.r95));
    this.map.api.fit({ lat: p.lat, lon: p.lon, km: Math.max(25, far * 1.4) });
  }
  renderResult() {
    const p = this.place, show = !!p && this.photos.length > 0;
    this.result.hidden = !show; this.result.classList.toggle('stale', show && this.stale);
    if (!show) return;
    const c = p.city, inIraq = p.inIraq > 0.04, top = inIraq ? p.gov[0] : p.countries[0], n = p.photos.filter((x) => !x.dropped).length, nums = new Map(this.photos.map((x, i) => [x.id, i + 1]));
    fill(this.resultText,
      h('p.lead', this.stale ? 'أحدّث النتيجة' : `النتيجة من ${plural(n, NOUNS.photo)}`),
      h('h2', headline(p)),
      h('p.coords', `${latText(p.lat)}، ${lonText(p.lon)}`, h('button.quiet', { type: 'button', onclick: (e) => copy(e.currentTarget, `${num(p.lat, 5)}, ${num(p.lon, 5)}`) }, 'نسخ')),
      h('dl.facts',
        fact(inIraq ? 'المحافظة الأرجح' : 'الدولة الأرجح', top ? top.ar : 'البحر', top && [h('span.meter', { style: { '--p': String(top.p) } }), `الثقة ${pct(top.p)}`, inIraq && p.centre.gov && p.centre.gov !== top.ar && `. مركز الدائرة نفسه في محافظة ${p.centre.gov}، لكن نصيب محافظة ${top.ar} من الدائرة أكبر.`]),
        fact('دائرة الخطأ المتوقع', `نصف قطرها ${km(p.r95)}`, `مكانك داخلها باحتمال 95%، وضمن ${km(p.r50)} من مركزها باحتمال 50%`),
        fact('أقرب مدينة كبيرة', c ? c.ar : 'لا توجد', c && `على بعد ${km(c.km)}${c.country && c.country !== 'العراق' ? `، ${c.country}` : ''}`)),
      this.truthLine(), this.gpsLines(nums), this.notes(p, n));
    this.map.api.show({ result: p, photos: p.photos.length > 1 ? p.photos.map((x) => ({ ...x, n: nums.get(x.id) })) : [], gps: this.gps, truth: this.truth });
    fill(this.legend, swatch('star', 'مركز النتيجة'), swatch('r95', 'دائرة 95%'), swatch('r50', 'دائرة 50%'), p.photos.length > 1 && swatch('shot', 'موقع كل صورة وحدها'), this.gps.length > 0 && swatch('gps', 'إحداثيات GPS'), this.truth && swatch('truth', 'المكان الذي اخترته'));
    fill(this.resultMore, this.zones(p, inIraq), this.cityList(p));
  }
  /** المحافظات والأقضية المحتملة بنسبها */
  zones(p, inIraq) {
    const bars = (title, list, more) => list.length > 0 && h('div.zone', h('h3', title), h('ul.bars', list.map((x) => h('li', { style: { '--p': String(x.p) } }, h('span', x.ar), more && h('small', more(x)), h('b', pct(x.p))))));
    const out = p.countries.filter((c) => c.a3 !== 'IRQ' && c.p >= 0.01).map((c) => ({ ...c, ar: inIraq ? `خارج العراق: ${c.ar}` : c.ar }));
    if (!inIraq) return bars('الدول المحتملة', out.slice(0, 5));
    return [
      bars('المحافظات المحتملة', [...p.gov, ...out].sort((a, b) => b.p - a.p).filter((x, i) => i < 1 || x.p >= 0.02).slice(0, 6)),
      bars('الأقضية المحتملة', p.dist.filter((x, i) => i < 1 || x.p >= 0.04).slice(0, 6), (x) => `محافظة ${x.gov}`),
    ];
  }
  cityList(p) {
    const all = p.cities, row = (c) => h('li', h('span', c.ar), h('small', [c.gov ? `محافظة ${c.gov}` : c.country, c.near && 'داخل دائرة 50%'].filter(Boolean).join('، ')), h('b', km(c.km)));
    if (!all.length) return h('div.zone', h('h3', 'المدن داخل دائرة الخطأ'), h('p.note', 'لا تقع داخل الدائرة أي مدينة من المدن المحفوظة في الخريطة.'));
    const few = all.length <= 12, main = few ? all : [...all].sort((a, b) => a.rank - b.rank || a.km - b.km).slice(0, 10).sort((a, b) => a.km - b.km), list = h('ul.cities', main.map(row));
    return h('div.zone', h('h3', `المدن داخل دائرة الخطأ (${all.length})`), h('p.note', few ? 'المسافة محسوبة من مركز الدائرة.' : 'هذه أكبر عشر مدن منها. المسافة محسوبة من مركز الدائرة.'), list, !few && h('button.quiet', { type: 'button', onclick: (e) => { fill(list, all.map(row)); e.currentTarget.remove(); } }, 'عرض كل المدن'));
  }
  truthLine() {
    const t = this.truth, p = this.place;
    if (!t) return null;
    const d = distanceKm(p.lat, p.lon, t.lat, t.lon);
    return h('p.compare.truth', `اخترتَ ${t.name || `المكان ${latText(t.lat, 2)}، ${lonText(t.lon, 2)}`}، والنتيجة تبعد عنه `, h('b', km(d)), `. ${d <= p.r95 ? 'فالمكان الصحيح داخل دائرة الخطأ.' : 'فالمكان الصحيح خارج دائرة 95%، ويحدث هذا نحو مرة في كل عشرين محاولة.'}`);
  }
  gpsLines(nums) {
    if (!this.gps.length) return null;
    const near = this.gps.every((g) => distanceKm(g.lat, g.lon, this.gps[0].lat, this.gps[0].lon) < 1), list = near ? [this.gps[0]] : this.gps;
    return h('div.compare.gps', h('p', 'إحداثيات GPS المكتوبة في الصورة. لم تدخل في الحساب، وتظهر هنا للمقارنة فقط:'), h('ul', list.map((g) => h('li', !near && `الصورة ${nums.get(g.id)}: `, `${latText(g.lat)}، ${lonText(g.lon)}. المسافة بينها وبين النتيجة `, h('b', km(g.km))))));
  }
  notes(p, n) {
    const out = [], ph = this.photos.map((x) => x.res).filter(Boolean);
    if (p.sunAlt > -6) out.push(['bad', 'الشمس في هذا الوقت فوق أفق هذا المكان أو قريبة منه، فلا يمكن أن تُصوَّر فيه نجوم. الأرجح أن وقت الصورة أو فرق توقيتها خطأ، فراجعهما أسفل الصورة.']);
    if (ph.some((r) => r.inputs?.time?.offsetFrom === 'device')) out.push(['warn', 'فرق التوقيت غير مكتوب في إحدى الصور، فاستعملت توقيت هذا الجهاز. كل ساعة خطأ تزيح النتيجة 15 درجة شرقاً أو غرباً.']);
    if (!p.consistent) out.push(['bad', 'الصور لا تتفق على مكان واحد، فاتسعت الدائرة حتى تشملها كلها. احذف الصورة الشاذة، أو تأكد أن الصور كلها من المكان نفسه.']);
    if (p.dropped.length) out.push(['warn', 'استبعدت صورة تعطي مكاناً بعيداً عن بقية الصور.']);
    if (p.held) out.push(['tip', 'الهاتف مائل في الصور، فاعتبرتها مصوّرة باليد، ووسّعت دائرة الخطأ بقدر اهتزاز اليد.']);
    if (p.consistent && p.biasLeft > 0.45 && p.held) out.push(['tip', n < 2 ? 'لتصغير الدائرة، أضف ثلاث صور من المكان نفسه وأنت تدور: عن يمينك، وخلفك، وعن يسارك. الدوران يلغي انحياز حساس الميل.' : 'لم تتوزع الصور على الجهات بما يكفي، فبقي انحياز حساس الميل. صوّر الجهات الأربع: أمامك، وعن يمينك، وخلفك، وعن يسارك.']);
    else if (p.consistent && p.biasLeft > 0.45) out.push(['tip', n < 2 ? 'لتصغير الدائرة، أضف ثلاث صور من المكان نفسه، وأدر الهاتف ربع دورة بين كل صورتين. الدوران يلغي انحياز حساس الميل، وهو أكبر مصدر للخطأ.' : 'لم يَدُر الهاتف بين الصور بما يكفي، فبقي انحياز حساس الميل. أدره ربع دورة بين كل صورتين.']);
    return out.length > 0 && h('ul.notes', out.map(([k, t]) => h(`li.${k}`, t)));
  }

  /* ───── الصور وتفاصيل الصورة المختارة ───── */
  renderStrip() {
    this.shots.hidden = !this.photos.length;
    fill(this.strip, this.photos.map((x, i) => {
      const state = x.step ? 'busy' : x.error || !x.res?.ok ? 'bad' : x.res.tilt === 'ok' ? 'good' : 'warn', c = x.thumb || h('canvas', { width: 108, height: 144 });
      if (x.bitmap && !x.thumb) { const k = Math.max(108 / x.bitmap.width, 144 / x.bitmap.height); c.getContext('2d').drawImage(x.bitmap, 54 - x.bitmap.width * k / 2, 72 - x.bitmap.height * k / 2, x.bitmap.width * k, x.bitmap.height * k); x.thumb = c; }      // تُرسم مرة واحدة
      return h(`button.thumb.${state}`, { type: 'button', 'aria-pressed': String(x.id === this.current), 'aria-label': `الصورة ${i + 1}: ${statusOf(x)}`, onclick: () => this.select(x.id) }, c, h('span', String(i + 1)));
    }), this.key === 'my' && h('button.thumb.more', { type: 'button', onclick: () => this.app.pick() }, icon('plus'), h('small', 'أضف صوراً')));
  }
  renderPhoto() {
    const p = this.photos.find((x) => x.id === this.current);
    if (!p) { this.view.api.show(null); fill(this.info); return; }
    this.view.el.style.setProperty('--ratio', String(p.bitmap ? p.bitmap.width / p.bitmap.height : 0.75));
    this.view.el.classList.toggle('busy', !!p.step); this.layers.hidden = !p.res?.ok;
    this.view.el.hidden = !p.bitmap && !p.step;
    this.view.api.show({ bitmap: p.bitmap, overlay: p.res?.ok ? p.res.overlay : null });
    fill(this.info, this.describe(p));
  }
  describe(p) {
    const r = p.res, head = h('div.info-head', h('h3', `الصورة ${this.photos.indexOf(p) + 1}`), this.key === 'my' && h('button.quiet', { type: 'button', onclick: () => this.remove(p.id) }, icon('trash'), 'حذف'));
    if (p.step) return [head, h('p.status.busy', h('span.spin'), STEPS[p.step])];
    if (p.error) return [head, h('p.status.bad', ERRORS[p.error] || 'تعذرت قراءة هذه الصورة.'), h('p.note', ADVICE[p.error] || 'جرّب صورة أخرى، أو أعد حفظ هذه الصورة ثم اخترها من جديد.')];
    if (!r) return head;
    const out = [head], s = r.sol, missing = r.inputs.missing, noTilt = missing.includes('tilt');
    if (r.ok) out.push(h('p.status.good', `تعرّفت على ${plural(s.allMatched, NOUNS.star)}${s.names.length ? `، منها ${s.names.join('، ')}` : ''}.`));
    else if (r.reason === 'time') out.push(h('p.status.bad', 'لا تحمل الصورة وقت التقاطها، ومن دونه لا يُعرف خط الطول.'));
    else out.push(h('p.status.bad', 'لم أتعرّف على السماء'), h('p.note', r.reason === 'few' ? `عدد النقاط المضيئة في الصورة ${r.count}، والحد الأدنى 5. جرّب مكاناً أظلم أو تعريضاً أطول، والهاتف ثابت على سطح.` : `عدد النقاط المضيئة في الصورة ${r.count}، لكنها لا تطابق أي جزء من السماء بالقدر الكافي، فلا أعرض موقعاً. تأكد أن العدسة هي الأساسية، وأن الهاتف ثابت، وأن السماء تملأ معظم الصورة.`));
    if (missing.includes('time') || noTilt) out.push(this.missingBox(p, r));
    if (r.ok && r.tilt === 'bad') out.push(h('div.box', h('h4', 'اتجاه الجاذبية لا يوافق الصورة'), h('p', 'الاتجاه المسجل يضع بعض نجوم الصورة تحت الأفق، وهذا مستحيل. لذلك لا أعرض منها موقعاً. ربما عُدّلت الصورة أو دُوّرت بعد التقاطها.'), h('div.row', this.tiltButton(p))));
    out.push(this.timeRow(p, r));
    if (r.inputs.upFrom === 'sensor') out.push(h('p.note', 'الميل مقيس بحساس الحركة، لا من الصورة.'));
    return out;
  }
  tiltButton(p) { return h('button.second', { type: 'button', onclick: () => this.app.tilt(this, p) }, icon('phone'), 'قِس الميل بالهاتف'); }
  missingBox(p, r) {
    const make = r.meta.tags.Make, other = make && !/apple/i.test(make), time = r.inputs.missing.includes('time');
    if (other && !time) return h('div.box', h('h4', 'اتجاه الجاذبية غير مكتوب في الصورة'), h('p', 'تكتبه هواتف آيفون وحدها داخل الصورة. لتحديد الموقع من هذه الصورة، ضع الهاتف كما كان لحظة التصوير وقِس ميله.'), h('div.row', this.tiltButton(p)));
    return h('div.box', h('h4', time ? 'بيانات الصورة ناقصة' : 'اتجاه الجاذبية غير مكتوب في الصورة'),
      h('p', time ? 'يحذف Safari أحياناً بيانات الصورة عند اختيارها من تطبيق «الصور». احفظها في تطبيق «الملفات» ثم اخترها منه:' : 'من دونه تُعرف النجوم ولا تُعرف نقطة السمت، أي ما فوق رأسك تماماً. قد يكون Safari حذفه، فاحفظ الصورة في تطبيق «الملفات» ثم اخترها منه:'),
      filesHelp(),
      h('div.row', this.key === 'my' && h('button.second', { type: 'button', onclick: () => { this.app.pick(() => this.remove(p.id)); } }, icon('photos'), 'اختر من «الملفات»'), !time && this.tiltButton(p)),
      !time && h('p.note', 'إن كان الهاتف ما زال في مكان التصوير نفسه، فقياس الميل بحساس الحركة بديل جيد.'));
  }
  timeRow(p, r) {
    const t = r.inputs.time, form = h('form.time', { hidden: !!t }), value = t ? new Date(t.localMs).toISOString().slice(0, 19) : '', offset = t ? t.offsetMin : -new Date().getTimezoneOffset(), list = [];
    const input = h('input', { type: 'datetime-local', step: '1', value, required: true, dir: 'ltr' });
    for (let m = -720; m <= 840; m += 15) if (m % 30 === 0 || [345, 525, 765].includes(m) || m === offset) list.push(m);
    const zone = h('select', { dir: 'ltr' }, list.map((m) => h('option', { value: String(m), selected: m === offset }, offsetText(m)))), every = this.photos.length > 1 ? h('input', { type: 'checkbox', checked: true }) : null;
    form.append(h('label', 'الوقت المحلي عند التصوير', input), h('label', 'فرق التوقيت عن غرينتش', zone));
    if (every) form.append(h('label.check', every, 'طبّق فرق التوقيت على كل الصور'));
    form.append(h('button.second', { type: 'submit' }, 'أعد الحساب'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const local = Date.parse(`${input.value.length === 16 ? `${input.value}:00` : input.value}Z`), offsetMin = Number(zone.value);
      if (!Number.isFinite(local)) return;
      // الجزء العشري من الثانية لا يظهر في الحقل: لا يُعد تغييراً
      const same = t && Math.abs(local - t.localMs) < 1000;
      if (every?.checked) for (const q of this.photos) if (q !== p && q.res) this.redo(q, { offsetMin });
      this.redo(p, same ? { offsetMin } : { local, offsetMin });
    });
    const toggle = t && h('button.quiet', { type: 'button', 'aria-expanded': 'false', onclick: () => { form.hidden = !form.hidden; toggle.setAttribute('aria-expanded', String(!form.hidden)); } }, icon('edit'), 'تعديل');
    return h('div.time-row', h('p', t ? [`التُقطت في ${when(t.localMs)}، وفرق التوقيت `, ltr(offsetText(t.offsetMin)), t.offsetFrom === 'device' ? ' (من هذا الجهاز)' : t.offsetFrom === 'manual' ? ' (أدخلته أنت)' : ''] : 'أدخل وقت التقاط الصورة، بدقة الثواني إن أمكن. كل ثانية خطأ تزيح النتيجة أقل من نصف كيلومتر.'), toggle, form);
  }
}

const ERRORS = { heic: 'لم أستطع فك هذه الصورة بصيغة HEIC.', 'not-image': 'هذا الملف ليس صورة بصيغة JPEG أو HEIC.', decode: 'لم أستطع فك هذه الصورة. قد يكون الملف تالفاً.' };
const ADVICE = { heic: 'حدّث نظام الهاتف، أو غيّر صيغة الكاميرا من الإعدادات، ثم الكاميرا، ثم التنسيقات، إلى «الأكثر توافقاً»، وصوّر من جديد.', 'not-image': 'اختر الصورة الأصلية من الكاميرا.' };
export const statusOf = (p) => (p.step ? STEPS[p.step] : p.error ? 'تعذرت قراءتها' : !p.res?.ok ? 'لم أتعرّف على السماء' : p.res.tilt === 'ok' ? 'تعرّفت على نجومها' : 'ينقصها اتجاه الجاذبية');
const fact = (t, v, more) => h('div', h('dt', t), h('dd', h('strong', v), more && h('small', more)));
const swatch = (k, t) => h('span', h(`i.${k}`), t);
export const mapCredit = () => h('small.credit', 'بيانات الخريطة: ', ltr('© OpenStreetMap contributors'), '، ', ltr('Natural Earth'));
export const filesHelp = () => h('ol.steps', h('li', 'افتح الصورة في تطبيق «الصور» واضغط زر المشاركة.'), h('li', 'اختر «حفظ في الملفات».'), h('li', 'ارجع إلى هنا واضغط «اختر من الملفات»، ثم «اختيار ملف»، وحدد الصورة.'));

/** «في بغداد أو قربها» أو «على بعد 34 كم شمال غربي بغداد». ودائرة واسعة لا تسمح إلا بـ «في محيط بغداد» */
export const headline = ({ city: c, r50, r95 }) => (!c ? 'في عرض البحر' : r95 > 60 && c.km < r50 ? `في محيط ${c.ar}` : c.km < 12 ? `في ${c.ar} أو قربها` : `على بعد ${km(c.km)} ${c.dir} ${c.ar}`);
export async function copy(button, text) {
  const old = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = 'نُسخ'; } catch { button.textContent = 'تعذر النسخ'; }
  setTimeout(() => { button.textContent = old; }, 1500);
}

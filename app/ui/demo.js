// «سماء تجريبية»: يختار المستخدم مكاناً، فيولّد العامل صور سمائه، ثم تدخل الصور المسار نفسه الذي تدخله صور الكاميرا.
import { $, h, fill, icon, km, latText, lonText, num } from './text.js';
import { panel } from './panel.js';
import { StarMap } from './map.js';
import { mapCredit } from './session.js';
import { distanceKm } from '../core/geo.js';

const plain = (s) => s.replace(/[ً-ْـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/^ال/, '').trim();

export class Demo {
  constructor(root, session, app) {
    this.app = app; this.session = session; this.pick = null; this.cities = [];
    this.map = panel('map', 'خريطة لاختيار المكان', (canvas, opt) => new StarMap(canvas, { ...opt, onTap: (p) => this.choose(p) }), [['plus', 'تكبير', (m) => m.zoom(1.7)], ['minus', 'تصغير', (m) => m.zoom(1 / 1.7)]]);
    this.input = h('input', { type: 'search', placeholder: 'اكتب اسم مدينة', autocomplete: 'off', 'aria-label': 'ابحث عن مدينة', oninput: () => this.search(), onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); this.found.querySelector('button')?.click(); } } });
    this.found = h('ul.found', { hidden: true });
    this.chosen = h('p.chosen', 'اضغط على الخريطة، أو ابحث عن مدينة.');
    this.shots = choice('عدد الصور', [['4', 'أربع صور مع تدوير'], ['1', 'صورة واحدة']]);
    this.sensor = choice('حساس الميل', [['real', 'كحساس الهاتف'], ['ideal', 'مثالي بلا خطأ']]);
    this.go = h('button.first', { type: 'button', disabled: true, onclick: () => this.run() }, icon('sky'), 'ولّد السماء واكتشف المكان');
    this.status = h('p.status.busy', { hidden: true });
    fill(root, h('div.demo-side', h('div.search', this.input, this.found, h('button.second', { type: 'button', onclick: () => this.random() }, 'مكان عشوائي')), this.map.el, this.chosen, mapCredit()), h('div.demo-options', this.shots.el, this.sensor.el, this.go, this.status));
  }
  setMaps(maps) {
    this.maps = maps; this.map.api.setMaps(maps);
    this.cities = [...maps.cities.map((c) => ({ ...c, key: plain(c.ar), more: `محافظة ${maps.gov[c.g].ar}`, w: c.rank })), ...maps.worldCities.filter((c) => c.c !== maps.iraqIndex).map((c) => ({ ...c, key: plain(c.ar), more: maps.countries[c.c]?.ar || '', w: c.cap ? 3 : c.pop > 2000 ? 4 : 6 }))];
  }
  choose({ lat, lon }, name) {
    if (Math.abs(lat) > 84) return;
    this.pick = { lat, lon, name: name || null };
    if (!name) { const near = this.nearest(lat, lon); this.pick.label = near && near.km < 400 ? `${km(near.km)} من ${near.ar}` : null; }
    fill(this.chosen, h('b', name || 'مكان على الخريطة'), ` ${latText(lat, 2)}، ${lonText(lon, 2)}`, !name && this.pick.label ? `، على بعد ${this.pick.label}` : '');
    this.map.api.show({ pick: this.pick }, name ? { lat, lon, km: 260 } : null); this.go.disabled = !this.app.ready;
  }
  nearest(lat, lon) { let best = null; for (const c of this.cities) { if (Math.abs(c.lat - lat) * 111 > (best?.km ?? 500)) continue; const d = distanceKm(lat, lon, c.lat, c.lon); if (!best || d < best.km) best = { ...c, km: d }; } return best; }
  search() {
    const q = plain(this.input.value), hit = q ? this.cities.filter((c) => c.key.includes(q)).sort((a, b) => (b.key.startsWith(q) - a.key.startsWith(q)) || a.w - b.w || (b.pop || 0) - (a.pop || 0)).slice(0, 7) : [];
    this.found.hidden = !hit.length;
    fill(this.found, hit.map((c) => h('li', h('button', { type: 'button', onclick: () => { this.choose(c, c.ar); this.input.value = c.ar; this.found.hidden = true; } }, h('span', c.ar), h('small', c.more)))));
  }
  /** مكان عشوائي داخل العراق */
  random() {
    if (!this.maps) return;
    const [w, s, e, n] = this.maps.outline.bounds;
    for (let i = 0; i < 500; i++) { const lon = w + Math.random() * (e - w), lat = s + Math.random() * (n - s); if (this.app.inIraq(lat, lon)) { this.input.value = ''; this.choose({ lat, lon }); this.map.api.fit({ lat, lon, km: 420 }); return; } }
  }
  run() {
    const { lat, lon, name } = this.pick, s = this.session;
    s.clear(); s.truth = { lat, lon, name }; this.busy(true, 'أجهّز السماء');
    this.app.send({ type: 'demo', session: s.key, options: { lat, lon, shots: Number(this.shots.value()), sensor: this.sensor.value(), now: Date.now() } });
  }
  busy(on, text) { this.go.disabled = on; this.status.hidden = !on; if (on) fill(this.status, h('span.spin'), text); }
  onMessage(m) {
    if (m.step === 'render') this.busy(true, m.of > 1 ? `أولّد الصورة ${m.index + 1} من ${m.of}` : 'أولّد الصورة');
    if (m.file) { this.session.addFiles([m.file]); if (m.index === m.of - 1) { this.busy(false); this.session.shots.scrollIntoView({ block: 'nearest' }); } }
  }
  onError() { this.busy(false); fill(this.status, 'تعذر توليد الصورة في هذا المتصفح. حدّثه إلى إصدار أحدث.'); this.status.hidden = false; this.status.className = 'status bad'; }
}

/** اختيار واحد من بدائل قليلة */
let groups = 0;
function choice(title, list) {
  const name = `g${groups++}`, el = h('fieldset.choice', h('legend', title), h('div', list.map(([v, t], i) => h('label', h('input', { type: 'radio', name, value: v, checked: i === 0 }), h('span', t)))));
  return { el, value: () => $('input:checked', el).value };
}

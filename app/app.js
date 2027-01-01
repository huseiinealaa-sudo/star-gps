// نقطة البداية: يصل بين الواجهة والعامل، ويدير الشاشات الثلاث، وقياس الميل، والعمل دون اتصال.
import { $, h, fill, icon, plural, NOUNS } from './ui/text.js';
import { Session } from './ui/session.js';
import { Demo } from './ui/demo.js';
import { Diag } from './ui/diag.js';
import { askMotion, makeChime, measureTilt, motionSupported } from './ui/tilt.js';
import { inRings, loadMaps } from './core/geo.js';
import { decodeImage } from './core/decode.js';

const VIEWS = { photos: 'صوري', sky: 'سماء تجريبية', check: 'تشخيص' };
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });

const app = {
  byId: new Map(), ready: false, maps: null,
  send: (m) => worker.postMessage(m),
  changed: (session) => diag?.update(session),
  inIraq: (lat, lon) => !!app.maps && inRings(app.maps.outline, lon, lat),
  /** يفتح نافذة اختيار الصور. then يُستدعى بعد الاختيار فقط، فلا تُحذف الصورة القديمة إن أُلغي الاختيار */
  pick(then) { afterPick = typeof then === 'function' ? then : null; $('#file').click(); },
  tilt: (session, photo) => tiltDialog(session, photo),
  say(text) { const el = $('#say'); el.textContent = ''; setTimeout(() => { el.textContent = text; }, 60); },
};
let afterPick = null, diag = null;

/* ───── الشاشات ───── */
const my = new Session('my', $('#my-session'), app), sky = new Session('demo', $('#demo-session'), app);
const demo = new Demo($('#demo-form'), sky, app);
diag = new Diag($('#diag-body'), [my, sky]);
diag.update();
const plainChanged = app.changed;
app.changed = (s) => { plainChanged(s); $('#start').hidden = my.photos.length > 0; document.body.classList.toggle('has-photos', my.photos.length > 0); };

function route() {
  const name = Object.keys(VIEWS).find((k) => location.hash === `#${k}`) || 'photos';
  for (const k of Object.keys(VIEWS)) { $(`#view-${k}`).hidden = k !== name; const a = $(`nav a[href="#${k}"]`); if (k === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  document.title = `${VIEWS[name]} | سَمْت`;
  $('#diag-body').hidden = name !== 'check';
  if (name === 'check') diag.body();
}
addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
route();

/* ───── اختيار الصور ───── */
const isPhoto = (f) => /^image\//.test(f.type) || /\.(hei[cf]|jpe?g)$/i.test(f.name) || !f.type;
function take(files) { const list = [...files].filter(isPhoto); if (!list.length) return; const then = afterPick; afterPick = null; my.addFiles(list); then?.(); }
$('#file').addEventListener('change', (e) => { take(e.target.files); e.target.value = ''; });
$('#choose').addEventListener('click', () => app.pick());
const drop = $('#view-photos');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('drop'); });
for (const n of ['dragleave', 'drop']) drop.addEventListener(n, () => drop.classList.remove('drop'));
drop.addEventListener('drop', (e) => { e.preventDefault(); take(e.dataTransfer.files); });
addEventListener('dragover', (e) => e.preventDefault()); addEventListener('drop', (e) => e.preventDefault());

/* ───── العامل ───── */
worker.onmessage = async ({ data: m }) => {
  if (m.type === 'ready') { app.ready = true; document.body.classList.add('ready'); if (demo.pick) demo.go.disabled = false; return; }
  if (m.type === 'fatal') return broken(m.message);
  if (m.type === 'need-pixels') return pixels(m);
  if (m.type === 'demo') return demo.onMessage(m);
  if (m.type === 'place' || m.type === 'gps') { const s = m.session === 'my' ? my : sky; return m.type === 'place' ? s.onPlace(m.place) : s.onGps(m.list); }
  if (m.type === 'error' && m.session) return demo.onError(m);
  const hit = app.byId.get(m.id);
  if (hit) hit.session.onMessage(hit.photo, m); else m.bitmap?.close?.();
};
worker.onerror = (e) => { e.preventDefault(); if (!app.ready) broken(e.message); };
function broken(why) { const el = $('#broken'); el.hidden = false; fill(el, h('b', 'تعذر تشغيل محرك الحساب.'), ' يحتاج التطبيق إلى متصفح حديث: آيفون بنظام iOS 15 أو أحدث. حدّث النظام ثم افتح الصفحة من جديد.', why && h('small', { dir: 'ltr' }, String(why))); }

/** العامل لم يستطع فك الصورة، فتفكها الصفحة وتعيد إليه البكسلات */
async function pixels({ id, meta }) {
  const hit = app.byId.get(id);
  try {
    if (!hit) throw new Error('gone');
    const r = await decodeImage(hit.photo.file, meta);
    worker.postMessage({ type: 'pixels', id, ...r }, [r.rgba.buffer, r.preview]);
  } catch (e) { worker.postMessage({ type: 'pixels', id, error: String(e?.message || e) }); }
}

/* ───── قياس الميل ───── */
function tiltDialog(session, photo) {
  const box = $('#tilt'), body = $('.dialog-body', box), chime = makeChime(), number = session.photos.indexOf(photo) + 1, stop = new AbortController();
  const others = session.photos.filter((p) => p !== photo && p.res && p.res.inputs.missing.includes('tilt')), same = others.length ? h('input', { type: 'checkbox' }) : null;
  const close = h('button.quiet', { type: 'button', onclick: () => box.close() }, 'إغلاق');
  box.onclose = () => stop.abort();
  const start = h('button.first', { type: 'button', onclick: async () => {
    chime.unlock();                                   // من اللمسة نفسها، قبل أي انتظار
    const allowed = await askMotion();
    if (!allowed) { fill(body, h('p', 'لم يُسمح بقراءة حساس الحركة. أغلق الصفحة وافتحها من جديد، ثم اضغط «سماح» حين يسأل الهاتف.'), close); return; }
    const big = h('p.count', { 'aria-live': 'off' }), text = h('p.count-text', { role: 'status' });
    fill(body, big, text, h('button.quiet', { type: 'button', onclick: () => box.close() }, 'إلغاء'));
    let last = '';
    try {
      const r = await measureTilt({ signal: stop.signal, tell: ({ state, left }) => { big.textContent = String(left); const t = { wait: 'ضع الهاتف في مكان التصوير كما كان تماماً', measure: 'أقيس الميل. لا تحرك الهاتف', moved: 'تحرك الهاتف، فأبدأ القياس من جديد' }[state]; if (t !== last) { text.textContent = t; last = t; } } });
      chime.play();
      fill(body, h('p.status.good', 'انتهى القياس.'), h('p', `متوسط ${r.samples} قراءة، وتذبذبها ${r.spreadDeg.toFixed(2)} درجة.`), h('button.first', { type: 'button', onclick: () => box.close() }, 'اعرض النتيجة'));
      for (const p of same?.checked ? [photo, ...others] : [photo]) session.redo(p, { deviceUp: r.up });
    } catch (e) { if (e.message !== 'aborted') fill(body, h('p.status.bad', 'لا يرسل هذا الجهاز قراءات حساس الحركة.'), h('p.note', 'افتح التطبيق على الهاتف الذي صوّرت به.'), close); }
  } }, 'ابدأ القياس');
  fill(body, h('h2', `قياس ميل الهاتف للصورة ${number}`),
    motionSupported() ? [h('ol.steps', h('li', 'اضغط «ابدأ القياس»، واسمح بقراءة حساس الحركة.'), h('li', 'خلال 6 ثوانٍ أعد الهاتف إلى مكان التصوير نفسه، بالوضع والاتجاه نفسيهما، والشاشة إلى أسفل.'), h('li', 'انتظر 10 ثوانٍ حتى تسمع الصوت، ثم ارفع الهاتف.')),
      same && h('label.check', same, `طبّق القياس على ${plural(others.length, NOUNS.photo)} غيرها، إن لم يتحرك الهاتف بينها إطلاقاً`), h('div.row', start, close)]
      : [h('p', 'لا يوجد حساس حركة في هذا الجهاز. افتح التطبيق على الهاتف الذي صوّرت به.'), close]);
  box.showModal();
}

/* ───── البيانات والخطوط ───── */
const json = (f) => fetch(new URL(`./data/${f}.json`, import.meta.url)).then((r) => { if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.json(); });
Promise.all([json('world'), json('iraq')]).then(([world, iraq]) => { app.maps = loadMaps(world, iraq); my.map.api.setMaps(app.maps); sky.map.api.setMaps(app.maps); demo.setMaps(app.maps); }, (e) => broken(e.message));
// اللوحات لا تنتظر الخط كما تنتظره الصفحة، فيُعاد رسمها حين يجهز
Promise.all([400, 500, 700].flatMap((w) => [document.fonts.load(`${w} 14px "Plex Ar"`, 'سمت'), document.fonts.load(`${w} 14px "Plex Latin"`, '0°')])).then(() => { for (const x of [my, sky]) { x.map.api.redraw(); x.view.api.redraw(); } demo.map.api.redraw(); }, () => {});

/* ───── العمل دون اتصال ───── */
const offline = $('#offline'), tell = (state, text) => { offline.dataset.state = state; fill(offline, state === 'ok' && icon('check'), text); };
if ('serviceWorker' in navigator && window.isSecureContext) {
  tell('wait', 'أحفظ التطبيق للعمل دون إنترنت');
  navigator.serviceWorker.addEventListener('message', ({ data }) => { if (data?.type === 'saved') saved(); if (data?.type === 'progress' && offline.dataset.state !== 'ok') tell('wait', `أحفظ التطبيق للعمل دون إنترنت: ${Math.round(100 * data.done / data.total)}%`); });
  const saved = () => { tell('ok', 'محفوظ، ويعمل دون إنترنت'); $('#keep').hidden = navigator.standalone !== false; navigator.storage?.persist?.().catch(() => {}); };      // standalone تُعرّفها iOS وحدها: false داخل Safari
  navigator.serviceWorker.register(new URL('./sw.js', import.meta.url), { type: 'classic', updateViaCache: 'none' }).then((reg) => {
    if (!reg) throw new Error('blocked');
    if (reg.active && !reg.installing) saved(); else navigator.serviceWorker.ready.then(saved);
    // إصدار جديد: يُحفظ في الخلفية، ويعمل عند الفتح التالي
    reg.addEventListener('updatefound', () => { const w = reg.installing, had = !!navigator.serviceWorker.controller; w?.addEventListener('statechange', () => { if (w.state === 'installed' && had) { const el = $('#update'); el.hidden = false; $('button', el).onclick = () => { w.postMessage({ type: 'now' }); navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); }; } if (w.state === 'redundant' && offline.dataset.state !== 'ok') tell('off', 'لم يُحفظ التطبيق بعد. أعد فتح الصفحة والإنترنت متصل'); }); });
  }).catch(() => tell('off', 'هذا المتصفح لا يحفظ التطبيق للعمل دون إنترنت'));
} else tell('off', 'هذا المتصفح لا يحفظ التطبيق للعمل دون إنترنت');

globalThis.samt = { app, my, sky, demo, diag };          // للتشخيص والاختبار من وحدة التحكم

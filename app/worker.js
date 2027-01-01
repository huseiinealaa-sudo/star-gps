// العامل: كل قراءة وفك ضغط وكشف وحساب يجري هنا، فلا تتجمد الواجهة.
// الرسائل الواردة: photo, again, forget, locate, demo, pixels.  والصادرة: ready, step, preview, photo, place, gps, demo, need-pixels, error.
import { readMetadata } from './core/meta.js';
import { detectStars } from './core/detect.js';
import { prepareCatalog } from './core/solve.js';
import { loadMaps, distanceKm } from './core/geo.js';
import { brightNames, inputsOf, locate, overlay, solvePhoto, tiltAgrees } from './core/pipeline.js';
import { placePhoto } from './core/locate.js';
import { decodeHeif, decodeNative, shownCode } from './core/decode.js';
import { demoPhotos } from './core/demo.js';
import { gast } from './core/astro.js';
import { DEG, latOf, lonOf, mulTV, wrap360, dot } from './core/vec.js';

const post = (m, move) => self.postMessage(m, move || []);
const load = (f) => fetch(new URL(`./data/${f}.json`, import.meta.url)).then((r) => { if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.json(); });
const ready = Promise.all([load('sky'), load('world'), load('iraq')]).then(([sky, world, iraq]) => ({ cat: prepareCatalog(sky), maps: loadMaps(world, iraq) }));
ready.then(() => post({ type: 'ready' }), (e) => post({ type: 'fatal', message: String(e.message || e) }));

const photos = new Map();      // رقم الصورة ← ما يلزم لإعادة الحساب دون فك الضغط من جديد
const located = new Map();     // رقم الصورة ← إحداثيات GPS إن وُجدت. معزولة: لا تُمرّر إلى أي دالة حساب
const waiting = new Map();
let queue = Promise.resolve();

self.onmessage = ({ data: m }) => {
  if (m.type === 'pixels') { waiting.get(m.id)?.(m); waiting.delete(m.id); return; }
  if (m.type === 'forget') { photos.delete(m.id); located.delete(m.id); return; }
  queue = queue.then(() => JOBS[m.type](m)).catch((e) => post({ type: 'error', id: m.id, session: m.session, message: String(e?.message || e) }));
};

const JOBS = {
  async photo({ id, file, manual }) {
    post({ type: 'step', id, step: 'read' });
    const bytes = new Uint8Array(await file.arrayBuffer()), { meta, gps } = readMetadata(bytes);
    if (gps) located.set(id, gps); else located.delete(id);
    post({ type: 'step', id, step: 'decode' });
    const t0 = performance.now(), px = await decode(id, file, bytes, meta), t1 = performance.now();
    if (!meta.width) [meta.width, meta.height] = px.source;
    post({ type: 'preview', id, bitmap: px.preview }, [px.preview]);
    post({ type: 'step', id, step: 'detect' });
    const found = detectStars(px.rgba, px.w, px.h), t2 = performance.now();
    photos.set(id, { id, meta, hasGps: !!gps, view: { w: px.w, h: px.h, applied: px.applied }, path: px.path, points: found.points, stats: found.stats, times: { decode: t1 - t0, detect: t2 - t1 } });
    await solve(id, manual);
  },
  async again({ id, manual }) { if (photos.has(id)) await solve(id, manual); },
  async locate({ session, ids }) {
    const { maps } = await ready, place = locate(ids.map((i) => photos.get(i)?.sol).filter(Boolean), maps);
    post({ type: 'place', session, place });
    // بعد إرسال النتيجة فقط تُقرأ إحداثيات GPS، للمقارنة لا للحساب
    if (place) post({ type: 'gps', session, list: ids.filter((i) => located.has(i)).map((id) => { const g = located.get(id); return { id, lat: g.lat, lon: g.lon, alt: g.alt ?? null, km: distanceKm(place.lat, place.lon, g.lat, g.lon) }; }) });
  },
  async demo({ session, options }) {
    const { cat, maps } = await ready;
    for await (const p of demoPhotos(options, cat, maps)) post({ type: 'demo', session, ...p });
  },
};

async function decode(id, file, bytes, meta) {
  const errors = [];
  if (typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function') {
    try { return await decodeNative(file, meta); } catch (e) { errors.push(`native: ${e.message || e}`); }
  }
  // الصفحة تفك ما لا يفكه العامل في بعض إصدارات Safari
  const r = await new Promise((ok) => { waiting.set(id, ok); post({ type: 'need-pixels', id, meta: { format: meta.format, width: meta.width, height: meta.height, orientation: meta.orientation, containerOrientation: meta.containerOrientation } }); });
  if (r.rgba) return r;
  errors.push(`image: ${r.error}`);
  if (meta.format === 'heic' && typeof OffscreenCanvas !== 'undefined') {
    try { return await decodeHeif(bytes, meta); } catch (e) { errors.push(`libheif: ${e.message || e}`); }
  }
  const e = new Error(meta.format === 'heic' ? 'heic' : meta.format === 'unknown' ? 'not-image' : 'decode');
  e.details = errors;
  throw e;
}

async function solve(id, manual) {
  const p = photos.get(id), { cat } = await ready, inputs = inputsOf(p.meta, manual);
  p.sol = null;
  post({ type: 'step', id, step: 'solve' });
  const base = { type: 'photo', id, meta: p.meta, hasGps: p.hasGps, view: p.view, shown: shownCode(p.meta), path: p.path, stats: p.stats, count: p.points.length, times: p.times, inputs };
  if (!inputs.time) return post({ ...base, ok: false, reason: 'time' });
  const sol = solvePhoto({ points: p.points, view: p.view, inputs, cat });
  p.sol = { ...sol, id };
  p.times.solve = sol.ms || 0;
  if (!sol.ok) return post({ ...base, ok: false, reason: sol.reason, best: sol.best, log: sol.log, f35tried: sol.f35tried });
  post({ ...base, ok: true, log: sol.log, tilt: sol.up ? (tiltAgrees(sol) ? 'ok' : 'bad') : 'none', overlay: overlay(sol, cat, base.shown), sol: summary(sol, cat) });
}

/** ملخص الحل للعرض والتشخيص، بأرقام مقروءة */
function summary(sol, cat) {
  const deg = (v) => [wrap360(lonOf(v) / DEG), latOf(v) / DEG], axis = mulTV(sol.R, [0, 0, 1]), tilted = sol.up && tiltAgrees(sol), px = 3600 / DEG / sol.cam.f;
  const matches = [...sol.matches].sort((a, b) => a.mag - b.mag).map((m) => ({ ar: m.planet || cat.names[m.star] || null, hip: cat.hip[m.star], con: cat.cons[cat.con[m.star]]?.ar || '', mag: m.mag, x: m.x, y: m.y, off: Math.hypot(m.dx, m.dy), sec: Math.hypot(m.dx, m.dy) * px }));
  return {
    matched: sol.matched, total: sol.total, share: sol.share, evidence: sol.evidence, allMatched: sol.allMatched, part: sol.part, rms: sol.rms, f35: sol.f35, f35fit: sol.f35fit, f35tried: sol.f35tried, cam: sol.cam, frame: { W: sol.frame.W, H: sol.frame.H },
    axis: deg(axis), gast: gast(sol.jd) / DEG, jd: sol.jd, flipped: !!sol.flipped, conflict: sol.conflict, up: sol.up, zenith: sol.zen ? deg(sol.zen) : null, fromZenith: sol.zen ? Math.acos(Math.max(-1, Math.min(1, dot(axis, sol.zen)))) / DEG : null,
    place: tilted ? (({ lat, lon }) => ({ lat, lon }))(placePhoto(sol, sol.up, sol.jd)) : null, matches, names: brightNames(sol, cat, 5), planets: sol.planets.map((p) => p.ar),
  };
}

// الخريطة المحفوظة داخل التطبيق: مرسومة كلها من ملفات المشروع، دون أي خادم خرائط.
import { offset } from '../core/geo.js';
import { FONT, gestures, placer, surface } from './gestures.js';

const X = (lon) => (lon + 180) / 360;
const Y = (lat) => { const p = Math.max(-85, Math.min(85, lat)) * Math.PI / 180; return 0.5 - Math.log(Math.tan(Math.PI / 4 + p / 2)) / (2 * Math.PI); };
const lonAt = (x) => x * 360 - 180, latAt = (y) => (2 * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - Math.PI / 2) * 180 / Math.PI;
const EARTH = 40030;       // محيط الأرض بالكيلومترات
const C = { sea: '#0a1526', land: '#16253f', iraq: '#1c3154', coast: '#3d5d8d', border: '#4b628c', gov: '#6687bd', dist: '#33507d', outline: '#a3c4f3', river: '#284a78', star: '#ffc857', gps: '#62d2a2', truth: '#ff9f8a', halo: '#0b1628' };

const cache = new WeakMap();
/** يحوّل الخرائط مرة واحدة إلى إحداثيات مركاتور من 0 إلى 1 */
function prepare(maps) {
  if (cache.has(maps)) return cache.get(maps);
  const line = (p) => { const o = new Float64Array(p.length); for (let i = 0; i < p.length; i += 2) { o[i] = X(p[i]); o[i + 1] = Y(p[i + 1]); } return o; };
  const box = (b) => [X(b[0]), Y(b[3]), X(b[2]), Y(b[1])], shape = (s) => ({ ...s, rings: s.rings.map(line), box: box(s.bounds) });
  const spot = (c) => ({ ...c, x: X(c.lon), y: Y(c.lat) });
  const m = {
    countries: maps.countries.map((c, i) => ({ ...shape(c), iraq: i === maps.iraqIndex, x: X(c.at[0]), y: Y(c.at[1]) })), lakes: maps.lakes.map(shape), rivers: maps.rivers.map((r) => ({ pts: line(r.pts), box: box(r.bounds) })),
    arcs: maps.arcs.map((a) => ({ pts: line(a.pts), kind: a.kind, box: box(a.bounds) })), gov: maps.gov.map((g) => ({ ...shape(g), x: X(g.at[0]), y: Y(g.at[1]) })), dist: maps.dist.map((d) => ({ ...shape(d), x: X(d.at[0]), y: Y(d.at[1]) })), outline: shape(maps.outline),
    cities: maps.cities.map(spot), world: maps.worldCities.map(spot).sort((a, b) => b.cap - a.cap || b.pop - a.pop),
  };
  cache.set(maps, m);
  return m;
}

export class StarMap {
  constructor(canvas, { onTap, onHint, free = () => false } = {}) {
    this.maps = null; this.marks = {}; this.cx = X(44); this.cy = Y(33); this.s = 0; this.want = { lat: 33.2, lon: 43.8, km: 1100 };
    this.surface = surface(canvas, (g, w, h) => this.draw(g, w, h));
    gestures(canvas, { free, hint: onHint, pan: (dx, dy) => { this.want = null; this.cx -= dx / this.s; this.cy -= dy / this.s; this.redraw(); }, zoom: (k, x, y) => this.zoom(k, x, y), tap: onTap && ((x, y) => { if (this.s) onTap({ lat: latAt(this.cy + (y - this.surface.h / 2) / this.s), lon: lonAt((((this.cx + (x - this.surface.w / 2) / this.s) % 1) + 1) % 1) }); }) });
  }
  setMaps(maps) { this.maps = prepare(maps); this.redraw(); }
  redraw() { this.surface.redraw(); }
  /** يضع marks على الخريطة: { result: {lat, lon, r50, r95}, photos: [{lat, lon, n}], gps: [{lat, lon}], truth: {lat, lon}, pick: {lat, lon} } */
  show(marks, view) { this.marks = marks; if (view) this.want = view; this.redraw(); }
  /** يجعل نصف العرض km كيلومتراً حول نقطة */
  fit(view) { this.want = view; this.redraw(); }
  zoom(k, x = this.surface.w / 2, y = this.surface.h / 2) {
    if (!this.s) return;
    this.want = null;
    const s = this.limit(this.s * k), dx = x - this.surface.w / 2, dy = y - this.surface.h / 2;
    this.cx += dx / this.s - dx / s; this.cy += dy / this.s - dy / s; this.s = s; this.redraw();
  }
  limit(s) { const { w, h } = this.surface; return Math.max(Math.max(w, h * 0.75), Math.min(6e6, s)); }

  draw(g, w, h) {
    if (this.want) { const { lat, lon, km } = this.want; this.cx = X(lon); this.cy = Y(lat); this.s = this.limit(Math.min(w, h) / 2 / (km / EARTH / Math.max(0.15, Math.cos(lat * Math.PI / 180)))); }
    const s = this.s = this.limit(this.s), half = h / 2 / s;
    this.cy = half * 2 >= 1 ? 0.5 : Math.max(half, Math.min(1 - half, this.cy)); this.cx = ((this.cx % 1) + 1) % 1;
    g.fillStyle = C.sea; g.fillRect(0, 0, w, h);
    if (!this.maps) return;
    const m = this.maps, lat = latAt(this.cy), pxKm = s / EARTH / Math.max(0.1, Math.cos(lat * Math.PI / 180)), free = placer();
    this.pxKm = pxKm; for (const b of this.covered?.() || []) free.block(b);
    const copies = [-1, 0, 1].filter((k) => (this.cx - k) + w / 2 / s > 0 && (this.cx - k) - w / 2 / s < 1);
    for (const k of copies) this.land(g, w, h, s, k, pxKm);
    this.zones(g, w, h, s);
    for (const k of copies) this.labels(g, w, h, s, k, pxKm, free);
    this.points(g, w, h, s);
    this.frame(g, w, h, s);
  }
  px(lat, lon) { const { w, h } = this.surface; let dx = X(lon) - this.cx; dx -= Math.round(dx); return [w / 2 + dx * this.s, h / 2 + (Y(lat) - this.cy) * this.s]; }

  land(g, w, h, s, k, pxKm) {
    const m = this.maps, ox = w / 2 + (k - this.cx) * s, oy = h / 2 - this.cy * s, x0 = -ox / s, x1 = (w - ox) / s, y0 = -oy / s, y1 = (h - oy) / s;
    const sees = (b) => b[0] <= x1 && b[2] >= x0 && b[1] <= y1 && b[3] >= y0;
    // يتجاوز النقاط المتقاربة أقل من ثلثي بكسل، فيبقى الرسم سريعاً عند التصغير
    const trace = (p, close) => { let lx = p[0] * s + ox, ly = p[1] * s + oy; const n = p.length; g.moveTo(lx, ly); for (let i = 2; i < n; i += 2) { const x = p[i] * s + ox, y = p[i + 1] * s + oy; if (i < n - 2 && Math.abs(x - lx) + Math.abs(y - ly) < 0.7) continue; g.lineTo(x, y); lx = x; ly = y; } if (close) g.closePath(); };
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.fillStyle = C.land; g.beginPath();
    for (const c of m.countries) if (!c.iraq && sees(c.box)) for (const r of c.rings) trace(r, true);
    g.fill('evenodd');
    if (sees(m.outline.box)) { g.fillStyle = C.iraq; g.beginPath(); for (const r of m.outline.rings) trace(r, true); g.fill('evenodd'); }
    g.fillStyle = C.sea; g.beginPath(); for (const l of m.lakes) if (sees(l.box)) for (const r of l.rings) trace(r, true); g.fill();
    const stroke = (list, color, width, ring) => { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); for (const a of list) if (sees(a.box)) for (const p of ring ? a.rings : [a.pts]) trace(p, ring); g.stroke(); };
    if (pxKm > 0.05) stroke(m.rivers, C.river, pxKm > 0.6 ? 1.6 : 1);
    stroke(m.arcs.filter((a) => a.kind === 0), C.coast, 1); stroke(m.arcs.filter((a) => a.kind === 1), C.border, 1);
    if (pxKm > 0.75) stroke(m.dist, C.dist, 0.8, true);
    if (pxKm > 0.13) stroke(m.gov, C.gov, pxKm > 0.6 ? 1.3 : 0.9, true);
    stroke([m.outline], C.outline, pxKm > 0.3 ? 2 : 1.2, true);
  }

  /** دائرتا الخطأ، مرسومتان بنقاط على سطح الكرة فتصحّان في كل خط عرض */
  zones(g) {
    const r = this.marks.result;
    if (!r) return;
    const ring = (km) => { g.beginPath(); for (let i = 0; i < 90; i++) { const a = i * Math.PI / 45, p = offset(r.lat, r.lon, km * Math.sin(a), km * Math.cos(a)); g.lineTo(...this.px(p.lat, p.lon)); } g.closePath(); };
    ring(r.r95); g.fillStyle = 'rgba(255,200,87,.13)'; g.fill(); g.strokeStyle = C.star; g.lineWidth = 1.8; g.stroke();
    ring(r.r50); g.fillStyle = 'rgba(255,200,87,.10)'; g.fill(); g.setLineDash([4, 4]); g.lineWidth = 1.3; g.stroke(); g.setLineDash([]);
  }

  labels(g, w, h, s, k, pxKm, free) {
    const m = this.maps, ox = w / 2 + (k - this.cx) * s, oy = h / 2 - this.cy * s, res = this.marks.result;
    g.direction = 'rtl'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.strokeStyle = C.halo;
    const text = (t, x, y, size, weight, color, dot) => {
      if (x < -60 || y < 4 || x > w + 60 || y > h - 4) return;
      g.font = `${weight} ${size}px ${FONT}`;
      const tw = g.measureText(t).width, th = size * 1.25;
      // اسم المدينة على يسار نقطتها، فإن ضاق المكان فعلى يمينها ثم أسفلها ثم أعلاها
      const spots = dot ? [[x - 7 - tw / 2, y], [x + 7 + tw / 2, y], [x, y + th * 0.85], [x, y - th * 0.85], [x - 15 - tw / 2, y], [x + 15 + tw / 2, y], [x, y + 11 + th / 2]] : [[x, y]];
      for (const [a, b] of spots) {
        if (a - tw / 2 < 46 || a + tw / 2 > w - 9 || b < 15 || b > h - 28 || !free(a - tw / 2, b - th / 2, tw, th)) continue;
        if (dot) { g.fillStyle = color; g.beginPath(); g.arc(x, y, dot, 0, 7); g.fill(); }
        g.lineWidth = 3; g.strokeText(t, a, b); g.fillStyle = color; g.fillText(t, a, b);
        return;
      }
      if (dot > 2) { g.fillStyle = color; g.beginPath(); g.arc(x, y, dot, 0, 7); g.fill(); }
    };
    // مكان محجوز لعلامة النتيجة كي لا يغطيها اسم
    if (!k) for (const p of [res, this.marks.truth, this.marks.pick, ...(this.marks.gps || [])]) if (p) { const [x, y] = this.px(p.lat, p.lon); free.hold(x, y, 11); }
    const at = (o) => [o.x * s + ox, o.y * s + oy], big = pxKm > 2.2 ? 14 : 13;
    const cityRank = pxKm > 4 ? 5 : pxKm > 2 ? 4 : pxKm > 0.9 ? 3 : pxKm > 0.35 ? 2 : pxKm > 0.1 ? 1 : 0;
    if (pxKm > 0.1) for (const c of m.cities) if (c.rank <= cityRank && c.rank === 1) text(c.ar, ...at(c), big, 500, '#f2f5fc', 2.6);
    if (pxKm > 0.22 && pxKm < 6) for (const c of m.gov) text(c.ar, ...at(c), pxKm > 1 ? 14 : 12, 700, '#9dbcf0');
    for (let r = 2; r <= cityRank; r++) for (const c of m.cities) if (c.rank === r) text(c.ar, ...at(c), r > 3 ? 11.5 : 12.5, 400, '#dbe4f5', r > 3 ? 1.6 : 2);
    if (pxKm > 1.1) for (const d of m.dist) text(`قضاء ${d.ar}`, ...at(d), 11.5, 400, '#8aa5d6');
    if (pxKm < 0.8) for (const c of [...m.countries].sort((a, b) => a.rank - b.rank)) if ((!c.iraq || pxKm < 0.22) && c.rank <= (pxKm < 0.02 ? 2 : pxKm < 0.05 ? 3 : pxKm < 0.12 ? 5 : 9)) text(c.ar, ...at(c), 12.5, 500, '#8c9fc4');
    const minPop = pxKm > 1.5 ? 0 : pxKm > 0.6 ? 150 : pxKm > 0.25 ? 500 : pxKm > 0.1 ? 1500 : 6000;
    if (pxKm > 0.045) for (const c of m.world) if (c.cap || c.pop >= minPop) text(c.ar, ...at(c), 11.5, 400, '#a9b8d6', c.cap ? 2.2 : 1.6);
  }

  points(g) {
    const m = this.marks, dot = (p, draw) => { const [x, y] = this.px(p.lat, p.lon); g.save(); g.translate(x, y); draw(); g.restore(); };
    for (const p of m.photos || []) dot(p, () => { g.beginPath(); g.arc(0, 0, 7.5, 0, 7); g.fillStyle = '#0b1628d9'; g.fill(); g.strokeStyle = p.dropped ? '#8c9fc4' : C.star; g.lineWidth = 1.2; g.stroke(); g.fillStyle = p.dropped ? '#8c9fc4' : C.star; g.font = `500 10px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(p.n), 0, 0.5); });
    for (const p of m.gps || []) dot(p, () => { g.rotate(Math.PI / 4); g.fillStyle = C.gps; g.strokeStyle = '#07140f'; g.lineWidth = 1.5; g.fillRect(-5, -5, 10, 10); g.strokeRect(-5, -5, 10, 10); });
    const ring = (p, color) => dot(p, () => { g.strokeStyle = '#0b1628'; g.lineWidth = 5; g.beginPath(); g.arc(0, 0, 8, 0, 7); g.stroke(); g.strokeStyle = color; g.lineWidth = 2.4; g.stroke(); g.fillStyle = color; g.beginPath(); g.arc(0, 0, 2.2, 0, 7); g.fill(); });
    if (m.truth) ring(m.truth, C.truth); if (m.pick) ring(m.pick, C.truth);
    if (m.result) dot(m.result, () => {      // نجمة رباعية: مركز الدائرة
      g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i % 2 ? 3.2 : 11; g.lineTo(r * Math.sin(a), -r * Math.cos(a)); } g.closePath();
      g.lineJoin = 'round'; g.strokeStyle = '#0b1628'; g.lineWidth = 4; g.stroke(); g.fillStyle = C.star; g.fill();
    });
  }

  /** إطار مدرّج بخطوط الطول والعرض، كما في خرائط الملاحة الفلكية */
  frame(g, w, h, s) {
    const step = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30].find((d) => d / 360 * s > 64) || 45, digits = step < 0.1 ? 2 : step < 1 ? 1 : 0, T = 5;
    const west = lonAt(this.cx - w / 2 / s), east = lonAt(this.cx + w / 2 / s), north = latAt(this.cy - h / 2 / s), south = latAt(this.cy + h / 2 / s);
    g.fillStyle = '#0b1628'; g.fillRect(0, 0, w, T); g.fillRect(0, h - T, w, T); g.fillRect(0, 0, T, h); g.fillRect(w - T, 0, T, h);
    g.fillStyle = '#7f9ccc'; g.strokeStyle = C.halo; g.lineWidth = 3; g.direction = 'ltr'; g.font = `400 10.5px ${FONT}`; g.textBaseline = 'middle';
    for (let i = Math.floor(west / step); i * step < east; i++) {
      const a = w / 2 + (X(i * step) - this.cx) * s, b = w / 2 + (X((i + 1) * step) - this.cx) * s, L = ((i * step + 540) % 360) - 180;
      if (i & 1) { g.fillStyle = '#7f9ccc'; g.fillRect(a, 0, b - a, T - 1.5); g.fillRect(a, h - T + 1.5, b - a, T - 1.5); }
      if (a > 34 && a < w - 34) { const t = `${Math.abs(L).toFixed(digits)}°${L < 0 ? 'W' : L > 0 ? 'E' : ''}`; g.textAlign = 'center'; g.strokeText(t, a, h - T - 8); g.fillStyle = '#9db4dc'; g.fillText(t, a, h - T - 8); }
    }
    for (let i = Math.floor(south / step); i * step < north; i++) {
      const a = h / 2 + (Y(i * step) - this.cy) * s, b = h / 2 + (Y((i + 1) * step) - this.cy) * s;
      if (i & 1) { g.fillStyle = '#7f9ccc'; g.fillRect(0, b, T - 1.5, a - b); g.fillRect(w - T + 1.5, b, T - 1.5, a - b); }
      if (a > 20 && a < h - 26) { const t = `${Math.abs(i * step).toFixed(digits)}°${i < 0 ? 'S' : i > 0 ? 'N' : ''}`; g.textAlign = 'left'; g.strokeText(t, T + 4, a); g.fillStyle = '#9db4dc'; g.fillText(t, T + 4, a); }
    }
  }
}

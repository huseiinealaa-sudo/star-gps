// عارض الصورة: يرسم فوقها خطوط الكوكبات وأسماء النجوم، مع التقريب بإصبعين.
import { FONT, gestures, placer, surface } from './gestures.js';

const C = { line: '#8ec5ff', name: '#ffffff', figure: '#a9d2ff', planet: '#ffc857', hit: '#ffc857', miss: '#ff8a7a', halo: 'rgba(5,9,18,.85)' };

export class PhotoView {
  constructor(canvas, { onHint, free = () => false } = {}) {
    this.k = 1; this.x = 0; this.y = 0; this.item = null; this.layers = { lines: true, names: true, dots: false };
    this.surface = surface(canvas, (g, w, h) => this.draw(g, w, h));
    gestures(canvas, { free: () => free() || this.k > 1.01, hint: onHint, pan: (dx, dy) => { if (this.k <= 1) return; this.x += dx; this.y += dy; this.redraw(); }, zoom: (k, x, y) => this.zoom(k, x, y) });
  }
  redraw() { this.surface.redraw(); }
  /** item: { bitmap, overlay } */
  show(item) { if (item?.bitmap !== this.item?.bitmap) { this.k = 1; this.x = this.y = 0; } this.item = item; this.redraw(); }
  zoom(k, x = this.surface.w / 2, y = this.surface.h / 2) {
    const n = Math.max(1, Math.min(12, this.k * k)), r = n / this.k, cx = x - this.surface.w / 2, cy = y - this.surface.h / 2;
    this.x = cx - (cx - this.x) * r; this.y = cy - (cy - this.y) * r; this.k = n; this.redraw();
  }
  draw(g, w, h) {
    const it = this.item;
    if (!it?.bitmap) return;
    const b = it.bitmap, fit = Math.min(w / b.width, h / b.height) * this.k, dw = b.width * fit, dh = b.height * fit;
    // لا يخرج طرف الصورة إلى داخل اللوحة عند السحب
    const mx = Math.max(0, (dw - w) / 2), my = Math.max(0, (dh - h) / 2);
    this.x = Math.max(-mx, Math.min(mx, this.x)); this.y = Math.max(-my, Math.min(my, this.y));
    const ox = (w - dw) / 2 + this.x, oy = (h - dh) / 2 + this.y;
    g.imageSmoothingQuality = 'high'; g.drawImage(b, ox, oy, dw, dh);
    if (it.overlay) paint(g, it.overlay, { ox, oy, dw, dh, w, h, zoom: this.k, layers: this.layers, covered: this.covered?.() });
  }
}

/** يرسم طبقات السماء على لوحة. الإحداثيات من 0 إلى 1 داخل المستطيل (ox, oy, dw, dh) */
export function paint(g, o, { ox, oy, dw, dh, w, h, zoom = 1, layers, size = 13, covered = [] }) {
  const X = (x) => ox + x * dw, Y = (y) => oy + y * dh, free = placer();
  covered.forEach(free.block);
  g.save(); g.beginPath(); g.rect(Math.max(0, ox), Math.max(0, oy), Math.min(w, dw), Math.min(h, dh)); g.clip();
  g.lineCap = 'round'; g.lineJoin = 'round';
  if (layers.lines) {
    for (const [color, width] of [['rgba(5,9,18,.55)', 3], [C.line, 1.3]]) {
      g.strokeStyle = color; g.lineWidth = width; g.globalAlpha = color === C.line ? 0.82 : 1; g.beginPath();
      for (const [x1, y1, x2, y2] of o.lines) {
        const a = X(x1), b = Y(y1), c = X(x2), d = Y(y2), l = Math.hypot(c - a, d - b), q = Math.min(0.3, 7 / Math.max(l, 1));     // فراغ حول النجم كي يبقى ظاهراً
        if (l < 4) continue;
        g.moveTo(a + (c - a) * q, b + (d - b) * q); g.lineTo(c - (c - a) * q, d - (d - b) * q);
      }
      g.stroke();
    }
    g.globalAlpha = 1;
  }
  // النجوم المتطابقة أصغر من بكسل واحد حين تُصغّر الصورة إلى عرض الهاتف، فتُرسم نقاط في مواضعها، وتتلاشى مع التقريب
  const fade = 1 - (zoom - 1) / 3;
  if (layers.lines && fade > 0) {
    g.fillStyle = '#ffffff'; g.globalAlpha = Math.min(1, fade);
    for (const s of o.stars) if (s.mag < 4.7) { g.beginPath(); g.arc(X(s.x), Y(s.y), Math.max(0.8, Math.min(3.2, 0.62 * (5.1 - s.mag))), 0, 7); g.fill(); }
    g.fillStyle = C.planet; for (const p of o.planets) if (p.mag < 2) { g.beginPath(); g.arc(X(p.x), Y(p.y), 3.4, 0, 7); g.fill(); }
    g.globalAlpha = 1;
  }
  if (layers.dots) {
    g.lineWidth = 1.4; g.strokeStyle = C.hit;
    for (const s of o.stars) { g.beginPath(); g.arc(X(s.x), Y(s.y), Math.max(4, 9 - s.mag), 0, 7); g.stroke(); }
    g.strokeStyle = C.miss;
    for (const [x, y] of o.extra || []) { const a = X(x), b = Y(y); g.beginPath(); g.moveTo(a - 4, b - 4); g.lineTo(a + 4, b + 4); g.moveTo(a + 4, b - 4); g.lineTo(a - 4, b + 4); g.stroke(); }
  }
  if (layers.names) {
    g.direction = 'rtl'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.strokeStyle = C.halo;
    const label = (t, x, y, px, weight, color, gap) => {
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) return;
      g.font = `${weight} ${px}px ${FONT}`;
      const tw = g.measureText(t).width, th = px * 1.3, side = Math.max(Math.max(4, ox) + tw / 2 + 1, Math.min(Math.min(w, ox + dw) - 5 - tw / 2, x));     // يُزاح الاسم إلى الداخل قرب طرف الصورة
      for (const [a, b] of gap ? [[x - gap - tw / 2, y], [x + gap + tw / 2, y], [side, y + gap + th / 2], [side, y - gap - th / 2]] : [[x, y], [x, y + th], [x, y - th]]) {
        if (a - tw / 2 < Math.max(4, ox) || a + tw / 2 > Math.min(w, ox + dw) - 4 || b - th / 2 < Math.max(4, oy) || b + th / 2 > Math.min(h, oy + dh) - 4 || !free(a - tw / 2, b - th / 2, tw, th)) continue;
        g.lineWidth = 3.5; g.strokeText(t, a, b); g.fillStyle = color; g.fillText(t, a, b); return;
      }
    };
    const limit = 3.1 + 1.6 * Math.log2(Math.max(1, zoom)) + (dw > 700 ? 0.6 : 0);
    for (const s of o.names) if (s.mag < limit) free.hold(X(s.x), Y(s.y), 3);
    for (const p of o.planets) if (p.mag < limit) free.hold(X(p.x), Y(p.y), 5);
    for (const p of o.planets) if (p.mag < limit) label(p.ar, X(p.x), Y(p.y), size + 1, 700, C.planet, 10);
    for (const s of o.names) if (s.mag < 1.7) label(s.ar, X(s.x), Y(s.y), size + 1, 700, C.name, 9);
    for (const f of [...o.figures].sort((a, b) => b.n - a.n)) label(f.ar, X(f.x), Y(f.y), size, 500, C.figure, 0);
    for (const s of o.names) if (s.mag >= 1.7 && s.mag < limit) label(s.ar, X(s.x), Y(s.y), size - 1, 500, C.name, 8);
  }
  g.restore();
}

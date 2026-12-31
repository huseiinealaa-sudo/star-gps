// السحب والتقريب بإصبعين وبالفأرة. داخل الصفحة لا يخطف العنصر تمرير الصفحة: إصبع واحد يمررها، وإصبعان يحركان اللوحة.
// وفي وضع ملء الشاشة (free) يكفي إصبع واحد.
export function gestures(el, { pan, zoom, tap, hint, free }) {
  let touches = [], moved = 0, mouse = null;
  const at = (t) => { const r = el.getBoundingClientRect(); return [t.clientX - r.left, t.clientY - r.top]; };
  const middle = (l) => [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2], gap = (l) => Math.hypot(l[0][0] - l[1][0], l[0][1] - l[1][1]);

  el.addEventListener('touchstart', (e) => { touches = [...e.touches].map(at); moved = 0; if (touches.length > 1) e.preventDefault(); }, { passive: false });
  el.addEventListener('touchmove', (e) => {
    const now = [...e.touches].map(at);
    if (now.length !== touches.length) { touches = now; return; }
    if (now.length === 1) {
      const dx = now[0][0] - touches[0][0], dy = now[0][1] - touches[0][1];
      moved += Math.hypot(dx, dy);
      if (!free()) { if (moved > 24) hint?.(); return; }
      e.preventDefault(); pan(dx, dy);
    } else {
      e.preventDefault(); moved = 99;
      const a = middle(touches), b = middle(now);
      pan(b[0] - a[0], b[1] - a[1]); zoom(gap(now) / Math.max(1, gap(touches)), b[0], b[1]);
    }
    touches = now;
  }, { passive: false });
  el.addEventListener('touchend', (e) => { touches = [...e.touches].map(at); });

  el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' || e.button) return; mouse = at(e); moved = 0; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => { if (!mouse) return; const p = at(e); moved += Math.hypot(p[0] - mouse[0], p[1] - mouse[1]); pan(p[0] - mouse[0], p[1] - mouse[1]); mouse = p; });
  for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, () => { mouse = null; });
  el.addEventListener('wheel', (e) => { if (!free() && !e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0022)), ...at(e)); }, { passive: false });
  el.addEventListener('click', (e) => { if (moved < 8) tap?.(...at(e)); });
  el.addEventListener('dblclick', (e) => { e.preventDefault(); zoom(2, ...at(e)); });
}

/** لوحة ترسم مرة واحدة في كل إطار عند الحاجة، بدقة الشاشة */
export function surface(canvas, draw) {
  const g = canvas.getContext('2d');
  let asked = false;
  const s = {
    w: 0, h: 0,
    redraw() { if (asked) return; asked = true; requestAnimationFrame(() => { asked = false; s.now(); }); },
    now() {
      const r = canvas.getBoundingClientRect(), k = Math.min(3, devicePixelRatio || 1);
      if (!r.width || !r.height) return;
      if (canvas.width !== Math.round(r.width * k) || canvas.height !== Math.round(r.height * k)) { canvas.width = Math.round(r.width * k); canvas.height = Math.round(r.height * k); }
      const first = !s.w; s.w = r.width; s.h = r.height;
      g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, s.w, s.h);
      draw(g, s.w, s.h, first);
    },
  };
  new ResizeObserver(() => s.redraw()).observe(canvas);
  return s;
}

export const FONT = '"Plex Ar", "Plex Latin", system-ui, sans-serif';

/** يمنع تراكب الأسماء: يحجز مستطيلاً لكل اسم، ويرفض ما يتقاطع مع محجوز. وhold يحجز دون شرط: نقطة نصف قطرها r، وblock مستطيلاً */
export function placer() {
  const taken = [];
  const free = (x, y, w, h, pad = 2) => { const b = [x - pad, y - pad, x + w + pad, y + h + pad]; for (const t of taken) if (b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]) return false; taken.push(b); return true; };
  free.hold = (x, y, r) => taken.push([x - r, y - r, x + r, y + r]);
  free.block = (b) => taken.push(b);
  return free;
}

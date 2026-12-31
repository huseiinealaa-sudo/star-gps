// لوحة رسم مع أزرارها: تكبير وتصغير وملء الشاشة. تستعملها الخريطة وعارض الصورة.
import { h, icon } from './text.js';

export function panel(kind, label, make, tools) {
  const canvas = h('canvas', { role: 'img', 'aria-label': label }), hint = h('div.hint', { hidden: true }, 'استخدم إصبعين للتحريك'), el = h(`div.panel.${kind}`, canvas, hint);
  let timer;
  const api = make(canvas, { free: () => el.classList.contains('wide'), onHint: () => { hint.hidden = false; clearTimeout(timer); timer = setTimeout(() => { hint.hidden = true; }, 1300); } });
  const full = h('button.full', { type: 'button', 'aria-label': 'ملء الشاشة', onclick: () => wide(!el.classList.contains('wide')) }, icon('full'));
  const wide = (on) => { el.classList.toggle('wide', on); document.documentElement.classList.toggle('locked', on); full.replaceChildren(icon(on ? 'close' : 'full')); full.setAttribute('aria-label', on ? 'إغلاق ملء الشاشة' : 'ملء الشاشة'); api.redraw(); if (on) full.focus(); };
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el.classList.contains('wide')) wide(false); });
  el.append(h('div.tools', tools.map(([i, t, f]) => h('button', { type: 'button', 'aria-label': t, onclick: () => f(api) }, icon(i)))), full);
  // مواضع الأزرار فوق اللوحة، كي لا يختفي تحتها اسم
  api.covered = () => { const c = canvas.getBoundingClientRect(); return [...el.querySelectorAll('.tools, .full')].map((b) => { const r = b.getBoundingClientRect(); return [r.left - c.left, r.top - c.top, r.right - c.left, r.bottom - c.top]; }); };
  return { el, api, canvas };
}

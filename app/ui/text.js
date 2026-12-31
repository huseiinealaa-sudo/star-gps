// أدوات بناء الواجهة والنص العربي: كل رقم أو رمز لاتيني يُعزل باتجاهه كي لا يختل ترتيب السطر.

/** عنصر HTML: h('p.dim', { hidden: true }, 'نص', عنصر، ...) */
export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.'), el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (props && (props.nodeType || typeof props !== 'object' || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'style') for (const [a, b] of Object.entries(v)) el.style.setProperty(a, b); else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v; else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) { for (const k of kids.flat(9)) if (k !== null && k !== undefined && k !== false && k !== '') el.append(k); }
export const fill = (el, ...kids) => { el.replaceChildren(); add(el, kids); return el; };
export const $ = (s, root = document) => root.querySelector(s);

/** نص لاتيني أو رقمي معزول الاتجاه */
export const ltr = (s) => h('bdi', { dir: 'ltr' }, String(s));

export const num = (v, d = 0) => Number(v).toFixed(d);
export const km = (v) => `${v < 9.95 ? num(v, 1) : num(v)} كم`;
export const pct = (p) => (p > 0.995 ? 'أكثر من 99%' : p < 0.01 ? 'أقل من 1%' : `${Math.round(100 * p)}%`);
export const latText = (v, d = 4) => `${num(Math.abs(v), d)}° ${v < 0 ? 'جنوباً' : 'شمالاً'}`;
export const lonText = (v, d = 4) => `${num(Math.abs(v), d)}° ${v < 0 ? 'غرباً' : 'شرقاً'}`;

const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'], two = (n) => String(n).padStart(2, '0');
/** وقت محلي مخزن كأنه UTC */
export function when(ms, seconds = false) { const d = new Date(ms); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}، الساعة ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}${seconds ? `:${two(d.getUTCSeconds())}` : ''}`; }
export const offsetText = (min) => `${min < 0 ? '-' : '+'}${two(Math.floor(Math.abs(min) / 60))}:${two(Math.abs(min) % 60)}`;

/** المعدود بعد عدده: plural(5, NOUNS.star) ← «5 نجوم» */
export const NOUNS = {
  star: ['نجم واحد', 'نجمين', 'نجوم', 'نجماً', 'نجم'], point: ['نقطة واحدة', 'نقطتين', 'نقاط', 'نقطة', 'نقطة'], photo: ['صورة واحدة', 'صورتين', 'صور', 'صورة', 'صورة'],
  city: ['مدينة واحدة', 'مدينتان', 'مدن', 'مدينة', 'مدينة'], second: ['ثانية واحدة', 'ثانيتان', 'ثوانٍ', 'ثانية', 'ثانية'],
};
export function plural(n, [one, pair, few, many, hundred]) { const r = n % 100; return n === 1 ? one : n === 2 ? pair : `${n} ${r >= 3 && r <= 10 ? few : r >= 11 ? many : hundred}`; }

/** أيقونة خطية من مجموعة صغيرة */
const PATHS = {
  photos: 'M4 7h3l2-2h6l2 2h3v12H4zM12 16.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7z', sky: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16v4M17 18h4M5 17v2M4 18h2', list: 'M5 6h14M5 12h14M5 18h9',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', close: 'M6 6l12 12M18 6L6 18', home: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 9v3M12 12h0M12 2v2M12 20v2M2 12h2M20 12h2', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', edit: 'M4 20h4L19 9l-4-4L4 16z', phone: 'M8 3h8v18H8zM11 18h2', check: 'M5 13l4 4L19 7',
};
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'icon'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', PATHS[name]); s.append(p);
  return s;
}

// أدوات مشتركة بين ملفات الاختبار: تحميل البيانات، وتسجيل نتائج معايير النجاح في جدول واحد.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const at = (...p) => path.join(ROOT, ...p);
export const json = (...p) => JSON.parse(fs.readFileSync(at(...p), 'utf8'));

/** يسجل نتيجة معيار: الاسم، والمطلوب، والمقاس، والنجاح. يطبعها tests/run.js في النهاية */
export function record(order, name, required, measured, ok) {
  const dir = at('tests', '.report');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${String(order).padStart(2, '0')}.json`), JSON.stringify({ name, required, measured, ok }));
}

export const median = (a) => quantile(a, 0.5);
export function quantile(a, q) {
  const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * q, k = Math.floor(i);
  return s.length ? s[k] + (s[Math.min(k + 1, s.length - 1)] - s[k]) * (i - k) : NaN;
}

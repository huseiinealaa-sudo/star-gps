// يكتب في app/sw.js قائمة ملفات التطبيق وبصماتها. يُشغّل بعد كل تعديل في مجلد app:
//   npm run precache          يحدّث القائمة
//   npm run precache -- --check   يفشل إن كانت القائمة قديمة (يستعمله الاختبار)
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app'), SW = path.join(ROOT, 'sw.js'), MARK = /const FILES = \{[\s\S]*?\};/;

export function listFiles(dir = ROOT, base = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((d) => (d.isDirectory() ? listFiles(path.join(dir, d.name), `${base}${d.name}/`) : d.name === 'sw.js' || d.name.startsWith('.') ? [] : [base + d.name]));
}
export const sumOf = (file) => createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex').slice(0, 16);

export function build() {
  // الأهم أولاً: الصفحة ومحركها ثم البيانات، والمكتبة الاحتياطية الكبيرة أخيراً
  const rank = (f) => (f.startsWith('vendor/') ? 3 : f.startsWith('data/') ? 1 : /^(fonts|icons)\//.test(f) ? 2 : 0), files = listFiles().sort((a, b) => rank(a) - rank(b));
  const text = `const FILES = {/*precache*/\n${files.map((f) => `  '${f}': '${sumOf(f)}',`).join('\n')}\n};`, old = fs.readFileSync(SW, 'utf8');
  return { files, fresh: old.replace(MARK, () => text), old };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { files, fresh, old } = build();
  if (process.argv.includes('--check')) { if (fresh !== old) { console.error('قائمة الحفظ في app/sw.js قديمة. شغّل: npm run precache'); process.exit(1); } console.log(`القائمة محدّثة: ${files.length} ملفاً`); } else {
    fs.writeFileSync(SW, fresh);
    console.log(`${files.length} ملفاً، ${(files.reduce((s, f) => s + fs.statSync(path.join(ROOT, f)).size, 0) / 1048576).toFixed(2)} ميغابايت`);
  }
}

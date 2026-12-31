// أمر الاختبار الواحد: npm test
// يشغّل كل ملفات tests/*.test.js، ثم يطبع جدولاً بمعايير النجاح والقيم المقاسة.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { at } from './helpers.js';

const only = process.argv.slice(2);
const files = fs.readdirSync(at('tests')).filter((f) => f.endsWith('.test.js') && (!only.length || only.some((o) => f.includes(o)))).sort();
fs.rmSync(at('tests', '.report'), { recursive: true, force: true });
const t0 = Date.now();
// الملفات تعمل متتابعة، وكل ملف ثقيل يوزع عمله على أنوية المعالج بنفسه
const run = spawnSync(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=spec', ...files.map((f) => at('tests', f))], { stdio: 'inherit' });

const dir = at('tests', '.report');
const rows = fs.existsSync(dir) ? fs.readdirSync(dir).sort().map((f) => JSON.parse(fs.readFileSync(`${dir}/${f}`, 'utf8'))) : [];
console.log('\nمعايير النجاح');
for (const r of rows) console.log(`${r.ok ? '✔' : '✘'} ${r.name}\n    المطلوب: ${r.required}\n    النتيجة: ${r.measured}`);
const bad = rows.filter((r) => !r.ok).length;
console.log(`\n${run.status === 0 && !bad ? 'نجحت كل الاختبارات' : 'فشل بعض الاختبارات'} (${((Date.now() - t0) / 1000).toFixed(0)} ثانية)`);
process.exit(run.status || (bad ? 1 : 0));

// يشغّل التطبيق في Safari داخل محاكي الآيفون على جهاز Mac فيه Xcode: node tests/e2e/iphone.js [مجلد اللقطات]
// يفحص ما لا يُفحص إلا هناك: فك HEIC المدمج، ووسم Orientation، والعامل، والحفظ دون اتصال.
import fs from 'node:fs';
import path from 'node:path';
import { at } from '../helpers.js';
import { bootPhone, host, openUrl, sim } from './simulator.js';
import { BAGHDAD } from './photos.js';

const out = process.argv[2] || 'shots';
fs.mkdirSync(out, { recursive: true });
const km = (a, b) => { const r = Math.PI / 180, s = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2; return 12742.02 * Math.asin(Math.sqrt(s)); };

const phone = bootPhone(), got = {};
let finish;
const ended = new Promise((r) => { finish = r; });
const web = await host({ 'iphone.html': at('tests', 'e2e', 'iphone.html'), 'sky.heic': at('tests', 'fixtures', 'sky-baghdad.heic') }, (m) => {
  got[m.step] = m; console.log(JSON.stringify(m));
  if (m.step === 'cut') web.cut();
  if (m.step === 'shot') { try { sim('io', phone.udid, 'screenshot', path.join(out, `iphone-${m.name}.png`)); } catch (e) { console.log(`لقطة: ${e.message}`); } }
  if (m.step === 'end') finish();
});
await openUrl(phone, `${web.url}iphone.html`);
const late = setTimeout(() => { console.log('انتهت المهلة'); finish(); }, 420000);
await ended; clearTimeout(late);
try { sim('io', phone.udid, 'screenshot', path.join(out, 'iphone-last.png')); } catch { /* المحاكي أُغلق */ }

const checks = [
  ['التطبيق يعمل', !!got.agent && !got.fatal],
  ['صورة بلا بيانات: لا موقع', !!got.nodata?.photo && !got.nodata.place && !got.nodata.photo.ok, got.nodata?.failed || got.nodata?.photo?.reason],
  ['صورة HEIC: الخطأ أقل من 3 كم', got.heic?.place && km(got.heic.place, BAGHDAD) < 3, got.heic?.place ? `${km(got.heic.place, BAGHDAD).toFixed(2)} كم، ${got.heic.photo.path}` : got.heic?.failed || got.heic?.photo?.error],
  ['سماء تجريبية بأربع صور: الخطأ أقل من 60 كم', got.demo?.place && km(got.demo.place, BAGHDAD) < 60, got.demo?.place ? `${km(got.demo.place, BAGHDAD).toFixed(1)} كم، ${(got.demo.ms / 1000).toFixed(1)} ث` : got.demo?.failed || got.demo?.photo?.error],
  ['الحفظ دون اتصال', got.saved?.files > 40, got.saved?.files ?? got.saved?.failed], ['يعمل بعد انقطاع الخادم', got.offline?.ready === true, got.offline?.failed], ['لا أخطاء', got.end && !got.end.errors.length, got.end?.errors.join(' | ')],
];
for (const [n, ok, note] of checks) console.log(`${ok ? '✔' : '✘'} ${n}${note ? `: ${note}` : ''}`);
web.close();
process.exit(checks.every(([, ok]) => ok) ? 0 : 1);

// يشغّل التطبيق في Safari داخل محاكي الآيفون على جهاز Mac فيه Xcode: node tests/e2e/iphone.js [مجلد اللقطات]
// يفحص ما لا يُفحص إلا هناك: فك HEIC المدمج، ووسم Orientation، والعامل، والحفظ دون اتصال.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { serve } from '../../tools/serve.js';
import { at } from '../helpers.js';

const out = process.argv[2] || 'shots', sim = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 420000 });
fs.mkdirSync(out, { recursive: true });
const km = (a, b) => { const r = Math.PI / 180, s = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2; return 12742.02 * Math.asin(Math.sqrt(s)); }, BAGHDAD = { lat: 33.3152, lon: 44.3661 };

// أحدث آيفون متاح، أو الإصدار المطلوب في IOS=18
const all = JSON.parse(sim('list', 'devices', 'available', '--json')).devices, list = Object.entries(all).flatMap(([os, l]) => l.filter((d) => /^iPhone \d+( Pro)?$/.test(d.name)).map((d) => ({ ...d, os: os.replace(/^.*iOS-/, '').replace(/-/g, '.') }))).filter((d) => /^\d/.test(d.os)).sort((a, b) => parseFloat(b.os) - parseFloat(a.os));
console.log(`المتاح: ${[...new Set(list.map((d) => d.os))].join(', ')}`);
const phone = list.find((d) => !process.env.IOS || d.os.startsWith(process.env.IOS));
if (!phone) { console.log('لا يوجد محاكي مناسب'); process.exit(1); }
console.log(`${phone.name}, iOS ${phone.os}`);

const got = {};
let cut = false, finish;
const ended = new Promise((r) => { finish = r; });
const { server, port } = await serve(0, (req, res, url) => {
  if (url.pathname.startsWith('/__test/')) {
    const f = url.pathname.slice(8);
    if (f === 'report') {
      let body = '';
      req.on('data', (d) => { body += d; }).on('end', () => {
        const m = JSON.parse(body); res.end('ok'); got[m.step] = m; console.log(JSON.stringify(m));
        if (m.step === 'cut') cut = true;
        if (m.step === 'shot') { try { sim('io', phone.udid, 'screenshot', path.join(out, `iphone-${m.name}.png`)); } catch (e) { console.log(`لقطة: ${e.message}`); } }
        if (m.step === 'end') finish();
      });
    } else { res.writeHead(200, { 'content-type': f ? 'image/heic' : 'text/html; charset=utf-8' }); fs.createReadStream(at('tests', ...(f ? ['fixtures', 'sky-baghdad.heic'] : ['e2e', 'iphone.html']))).pipe(res); }
    return true;
  }
  // بعد «القطع» لا يجيب الخادم عن أي ملف من التطبيق
  if (cut) { req.socket.destroy(); return true; }
  return false;
});

if (phone.state !== 'Booted') sim('boot', phone.udid);
sim('bootstatus', phone.udid, '-b');
sim('openurl', phone.udid, `http://localhost:${port}/__test/`);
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
server.closeAllConnections(); server.close();
process.exit(checks.every(([, ok]) => ok) ? 0 : 1);

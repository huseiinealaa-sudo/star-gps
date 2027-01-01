// أدوات مشتركة لاختبارات محاكي الآيفون. تعمل على جهاز Mac فيه Xcode.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { serve } from '../../tools/serve.js';

export const sim = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 420000 });

/** أحدث آيفون متاح، أو الإصدار المطلوب في IOS=18. يشغّله وينتظر جاهزيته */
export function bootPhone() {
  const all = JSON.parse(sim('list', 'devices', 'available', '--json')).devices;
  const list = Object.entries(all).flatMap(([os, l]) => l.filter((d) => /^iPhone \d+( Pro)?$/.test(d.name)).map((d) => ({ ...d, os: os.replace(/^.*iOS-/, '').replace(/-/g, '.') }))).filter((d) => /^\d/.test(d.os)).sort((a, b) => parseFloat(b.os) - parseFloat(a.os));
  console.log(`المتاح: ${[...new Set(list.map((d) => d.os))].join(', ')}`);
  const phone = list.find((d) => !process.env.IOS || d.os.startsWith(process.env.IOS));
  if (!phone) throw new Error('لا يوجد محاكي مناسب');
  console.log(`${phone.name}, iOS ${phone.os}`);
  if (phone.state !== 'Booted') sim('boot', phone.udid);
  sim('bootstatus', phone.udid, '-b');
  return phone;
}

/** يجعل لغة الهاتف العربية، ثم يعيد تشغيله */
export function speakArabic(phone) {
  sim('spawn', phone.udid, 'defaults', 'write', '-g', 'AppleLanguages', '-array', 'ar-IQ', 'ar', 'en');
  sim('spawn', phone.udid, 'defaults', 'write', '-g', 'AppleLocale', '-string', 'ar_IQ');
  execFileSync('sleep', ['3']);          // حتى تُكتب الإعدادات في القرص
  sim('shutdown', phone.udid); sim('boot', phone.udid); sim('bootstatus', phone.udid, '-b');
}

/** يفتح رابطاً في Safari. بعد الإقلاع مباشرة قد يرفض المحاكي الأمر بانتهاء المهلة، فيُعاد */
export async function openUrl(phone, url) {
  for (let i = 1; ; i++) {
    try { sim('openurl', phone.udid, url); return; } catch (e) { if (i === 6) throw e; console.log(`openurl: محاولة ${i} لم تنجح`); await new Promise((r) => setTimeout(r, 15000)); }
  }
}

/** يفتح العنوان ويتأكد من أن Safari طلبه فعلاً: في أول تشغيل على جهاز بطيء قد يبقى على صفحة البداية. arrived تقول هل وصل طلب */
export async function openFirst(phone, url, arrived) {
  for (let i = 1; i <= 4; i++) {
    await openUrl(phone, url);
    for (let t = 0; t < 60 && !arrived(); t++) await new Promise((r) => setTimeout(r, 1000));
    if (arrived()) return;
    console.log(`لم يصل طلب من Safari، محاولة ${i}`);
    try { sim('terminate', phone.udid, 'com.apple.mobilesafari'); } catch { /* ليس مفتوحاً */ }
  }
  throw new Error('لم يطلب Safari الصفحة');
}

/**
 * يخدم التطبيق ومعه صفحة تقوده. files: مسارات الصفحات والملفات الإضافية تحت /__test/.
 * onReport تستقبل ما ترسله الصفحة. وcut() تقطع التطبيق وحده، وcut(false) تعيده، وتُبقي قناة التقارير.
 */
export async function host(files, onReport, onRequest = () => {}) {
  let cut = false;
  const { server, port } = await serve(0, (req, res, url) => {
    if (!url.pathname.startsWith('/__test/')) { onRequest(url.pathname, cut); if (cut) req.socket.destroy(); return cut; }
    const name = url.pathname.slice(8);
    if (name === 'report') { let body = ''; req.on('data', (d) => { body += d; }).on('end', () => { onReport(JSON.parse(body)); res.end('ok'); }); return true; }      // الرد بعد المعالجة: تنتظر الصفحة حتى تُلتقط اللقطة
    if (!files[name]) { res.writeHead(404).end(); return true; }
    res.writeHead(200, { 'content-type': name.endsWith('.heic') ? 'image/heic' : 'text/html; charset=utf-8' }); fs.createReadStream(files[name]).pipe(res);
    return true;
  });
  return { url: `http://localhost:${port}/__test/`, app: `http://localhost:${port}/star-gps/`, cut: (on = true) => { cut = on; }, close: () => { server.closeAllConnections(); server.close(); } };
}

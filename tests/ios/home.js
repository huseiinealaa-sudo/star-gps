// هل يبقى التطبيق عاملاً من أيقونته على الشاشة الرئيسية بعد انقطاع الاتصال؟ يعمل على جهاز Mac فيه Xcode وxcodegen:
//   node tests/ios/home.js [مجلد اللقطات]
import fs from 'node:fs';
import path from 'node:path';
import { bootPhone, host, openUrl, sim, speakArabic } from '../e2e/simulator.js';
import { runTouch, shoot } from './ui.js';

const out = path.resolve(process.argv[2] || 'shots'), said = {};
fs.mkdirSync(out, { recursive: true });
const phone = bootPhone();
speakArabic(phone);
const web = await host({}, () => {});
await openUrl(phone, web.app);
const code = await runTouch(phone, 'HomeTests', (line) => {
  const m = /^@@([A-Z-]+) ?(.*)$/.exec(line.trim());
  if (!m) return;
  if (m[1] === 'SHOT') shoot(phone, out, `home-${m[2]}`);
  else if (m[1] === 'CUT') web.cut();
  else if (m[1] === 'APPS') console.log(sim('spawn', phone.udid, 'launchctl', 'list').split('\n').filter((l) => l.includes('UIKitApplication')).join('\n'));
  else said[m[1]] = m[2];
});
const checks = [
  ['Safari ينبّه إلى إضافة التطبيق إلى الشاشة الرئيسية', said['SAFARI-HINT'] === 'true'],
  ['يُحفظ كاملاً بعد فتحه من أيقونته', said.SAVED === 'true'],
  ['يختفي التنبيه داخل التطبيق المضاف', said['WEB-HINT'] === 'false'],
  ['يفتح من أيقونته بعد قطع الخادم', said.OFFLINE === 'true'],
  ['السماء التجريبية كاملة بلا خادم', said.RESULT === 'true'],
];
for (const [n, ok] of checks) console.log(`${ok ? '✔' : '✘'} ${n}`);
web.close();
process.exit(code === 0 && checks.every(([, ok]) => ok) ? 0 : 1);

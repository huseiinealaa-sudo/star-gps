// هل يبقى التطبيق عاملاً من أيقونته على الشاشة الرئيسية بعد انقطاع الاتصال؟ يعمل على جهاز Mac فيه Xcode وxcodegen:
//   node tests/ios/home.js [مجلد اللقطات]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bootPhone, host, openFirst, sim, speakArabic } from '../e2e/simulator.js';
import { runTouch, shoot } from './ui.js';

const out = path.resolve(process.argv[2] || 'shots'), said = {};
fs.mkdirSync(out, { recursive: true });
const phone = bootPhone();
speakArabic(phone);
// كل طلب يصل إلى الخادم بعد الحفظ يعني أن عامل الخدمة لم يتولَّه
let asked = 0;
const web = await host({}, () => {}, (p, cut) => { asked++; console.log(`@طلب ${cut ? 'بعد القطع ' : ''}${p}`); });
const data = path.join(os.homedir(), 'Library/Developer/CoreSimulator/Devices', phone.udid, 'data');
const sh = (c) => { try { return execFileSync('bash', ['-c', c], { encoding: 'utf8', timeout: 60000, maxBuffer: 1 << 26 }); } catch (e) { return `${e.stdout || ''}${e.message}`; } };
await openFirst(phone, web.app, () => asked > 0);
const code = await runTouch(phone, 'HomeTests', (line) => {
  const m = /^@@([A-Z-]+) ?(.*)$/.exec(line.trim());
  if (!m) return;
  if (m[1] === 'SHOT') shoot(phone, out, `home-${m[2]}`);
  else if (m[1] === 'CUT') web.cut();
  else if (m[1] === 'BACK') web.cut(false);
  else if (m[1] === 'DISK') console.log(`#قرص ${m[2]}\n${sh(`find '${data}' \\( -ipath '*serviceworker*' -o -ipath '*CacheStorage*' \\) -type f -exec ls -lT {} + 2>/dev/null | sed 's#${data}##' | tail -40`)}`);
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

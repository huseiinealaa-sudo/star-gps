// هل يُفتح التطبيق دون خادم بعد إغلاق Safari تماماً؟ يعمل على جهاز Mac فيه Xcode، بلا ضغطات:
//   node tests/ios/reopen.js [مجلد اللقطات]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bootPhone, host, openUrl, sim } from '../e2e/simulator.js';
import { shoot } from './ui.js';

const out = path.resolve(process.argv[2] || 'shots'), pause = (s) => new Promise((r) => setTimeout(r, s * 1000));
fs.mkdirSync(out, { recursive: true });
const sh = (c) => { try { return execFileSync('bash', ['-c', c], { encoding: 'utf8', timeout: 90000, maxBuffer: 1 << 26 }); } catch (e) { return `${e.stdout || ''}${e.message}`; } };
const phone = bootPhone(), data = path.join(os.homedir(), 'Library/Developer/CoreSimulator/Devices', phone.udid, 'data');
let asked = [], last = Date.now();
const web = await host({}, () => {}, (p) => { asked.push(p); last = Date.now(); });
const files = () => console.log(sh(`find '${data}' -ipath '*serviceworker*' -type f -exec ls -lT {} + 2>/dev/null | sed 's#${data}##'`));
const log = () => console.log(sh(`xcrun simctl spawn ${phone.udid} log show --last 2m --style compact --predicate 'subsystem == "com.apple.WebKit" AND (category == "ServiceWorker" OR eventMessage CONTAINS[c] "serviceworker" OR eventMessage CONTAINS "SWServer")' | cut -c1-300 | tail -70`));
const kill = () => { try { sim('terminate', phone.udid, 'com.apple.mobilesafari'); } catch { /* ليس مفتوحاً */ } };
async function visit(name) {
  asked = [];
  await openUrl(phone, web.app);
  await pause(14); shoot(phone, out, `reopen-${name}`);
  console.log(`\n#### ${name}: طلبات ${asked.length}: ${[...new Set(asked)].slice(0, 6).join(' ')}`);
  return asked.length;
}
await openUrl(phone, web.app);
for (let i = 0; i < 90 && !(asked.some((p) => p.endsWith('.mjs')) && Date.now() - last > 8000); i++) await pause(1);
console.log(`الفتح الأول: ${asked.length} طلباً`); files(); shoot(phone, out, 'reopen-first');
kill(); await pause(2); await visit('server-on'); files(); log();
kill(); web.cut(); await pause(2); await visit('server-off'); log();
web.close(); process.exit(0);

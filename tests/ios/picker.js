// هل تصل بيانات الصورة كاملة حين تُختار من تطبيق «الصور» في Safari؟ يعمل على جهاز Mac فيه Xcode وxcodegen:
//   node tests/ios/picker.js [مجلد اللقطات]
// يضيف إلى ألبوم المحاكي صورتي سماء، HEIC وJPEG، ثم يختارهما بضغطات حقيقية، ويقارن ما وصل إلى التطبيق بما في الملف.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { at } from '../helpers.js';
import { bootPhone, host, openUrl, sim } from '../e2e/simulator.js';
import { readMetadata } from '../../app/core/meta.js';
import { buildTiff, insertExif } from '../../app/core/exif-write.js';

const out = path.resolve(process.argv[2] || 'shots'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'samt-'));
fs.mkdirSync(out, { recursive: true });
const heic = path.join(tmp, 'IMG_1201.HEIC'), jpeg = path.join(tmp, 'IMG_1202.JPG'), src = at('tests', 'fixtures', 'sky-baghdad.heic');
fs.copyFileSync(src, heic);
// نسخة JPEG بالبكسلات الخام غير المدارة، وببيانات مثل بيانات الآيفون ومعها GPS
const { meta } = readMetadata(new Uint8Array(fs.readFileSync(src)));
execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '90', src, '--out', path.join(tmp, 'raw.jpg')], { stdio: 'inherit' });
const raw = new Uint8Array(fs.readFileSync(path.join(tmp, 'raw.jpg'))), parts = [raw.subarray(0, 2)];
for (let i = 2; i < raw.length;) { if (raw[i] !== 0xff || raw[i + 1] === 0xda) { parts.push(raw.subarray(i)); break; } const n = 2 + (raw[i + 2] << 8 | raw[i + 3]); if (raw[i + 1] !== 0xe1) parts.push(raw.subarray(i, i + n)); i += n; }
const bare = new Uint8Array(Buffer.concat(parts)), size = readMetadata(bare).meta;
console.log('ملف JPEG:', size.width, size.height, 'وفي الأصل:', JSON.stringify({ ...meta, tags: meta.tags }));
fs.writeFileSync(jpeg, insertExif(bare, buildTiff({ make: 'Apple', model: 'iPhone 14', orientation: size.width > size.height ? 6 : 1, localMs: Date.UTC(2026, 11, 28, 21, 31, 15), offset: '+03:00', exposure: 3, iso: 1600, fnumber: 1.5, focal: 5.7, f35: 26, width: size.width, height: size.height, accel: meta.accel, gps: { lat: 30.5085, lon: 47.7804, acc: 5 } })));

const phone = bootPhone(), photos = [];
let ready;
const opened = new Promise((r) => { ready = r; });
const web = await host({ 'picker.html': at('tests', 'ios', 'picker.html') }, (m) => { console.log('@@REPORT', JSON.stringify(m)); if (m.step === 'ready') ready(); else if (m.step === 'photo') photos.push(m); });
for (const f of [heic, jpeg]) { try { sim('addmedia', phone.udid, f); console.log(`أُضيفت ${path.basename(f)}`); } catch (e) { console.log(`تعذرت إضافة ${path.basename(f)}: ${e.message}`); } }
await openUrl(phone, `${web.url}picker.html`);
await Promise.race([opened, new Promise((r) => setTimeout(r, 120000))]);

for (const f of ['project.yml', 'PickerTests.swift']) fs.copyFileSync(at('tests', 'ios', f), path.join(tmp, f));
execFileSync('xcodegen', ['generate'], { stdio: 'inherit', cwd: tmp });
const shots = setInterval(() => { try { sim('io', phone.udid, 'screenshot', path.join(out, `picker-${String(Math.round(performance.now() / 1000)).padStart(4, '0')}.png`)); } catch { /* المحاكي مشغول */ } }, 6000);
const code = await new Promise((r) => { const p = spawn('xcodebuild', ['test', '-project', path.join(tmp, 'Picker.xcodeproj'), '-scheme', 'Picker', '-destination', `platform=iOS Simulator,id=${phone.udid}`, '-derivedDataPath', path.join(tmp, 'build')], { stdio: 'inherit' }); p.on('close', r); });
clearInterval(shots);
console.log(`xcodebuild: ${code}`);
for (const p of photos) console.log(`${p.accel ? '✔' : '✘'} accept="${p.accept}" ← ${p.name} (${p.type}، ${p.size} بايت): متجه الجاذبية ${p.accel ? 'وصل' : 'محذوف'}، والوقت ${p.tags?.DateTimeOriginal || 'محذوف'} ${p.tags?.OffsetTimeOriginal || 'بلا فرق توقيت'}، والبعد البؤري ${p.tags?.FocalLengthIn35mmFormat || 'محذوف'}، وGPS ${p.hasGps ? 'موجود' : 'غير موجود'}، ${p.ok ? 'وتعرّف على السماء' : p.reason || p.error}`);
web.close();
process.exit(code === 0 && photos.length ? 0 : 1);

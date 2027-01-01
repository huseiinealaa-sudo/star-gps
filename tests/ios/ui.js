// يبني مشروع اختبار الواجهة ويشغّل صنفاً واحداً منه على المحاكي. يحتاج إلى Xcode وxcodegen.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { at } from '../helpers.js';
import { sim } from '../e2e/simulator.js';

const SOURCES = ['project.yml', 'Touch.swift', 'PickerTests.swift', 'HomeTests.swift'];

/** لقطة لشاشة المحاكي */
export function shoot(phone, out, name) { try { sim('io', phone.udid, 'screenshot', path.join(out, `${name}.png`)); } catch { /* المحاكي مشغول */ } }

/** يعيد رمز الخروج. onLine تستقبل ما يطبعه الاختبار سطراً سطراً، فتنفذ له ما لا يقدر عليه من داخل المحاكي */
export async function runTouch(phone, testClass, onLine = () => {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'samt-'));
  for (const f of SOURCES) fs.copyFileSync(at('tests', 'ios', f), path.join(tmp, f));
  execFileSync('xcodegen', ['generate'], { stdio: 'inherit', cwd: tmp });
  const p = spawn('xcodebuild', ['test', '-project', path.join(tmp, 'Touch.xcodeproj'), '-scheme', 'Touch', `-only-testing:TouchUITests/${testClass}`, '-destination', `platform=iOS Simulator,id=${phone.udid}`, '-derivedDataPath', path.join(tmp, 'build')], { stdio: ['ignore', 'pipe', 'inherit'] });
  let rest = '';
  p.stdout.setEncoding('utf8').on('data', (d) => { process.stdout.write(d); const l = (rest + d).split('\n'); rest = l.pop(); for (const s of l) onLine(s); });
  const code = await new Promise((r) => p.on('close', r));
  console.log(`xcodebuild: ${code}`);
  return code;
}

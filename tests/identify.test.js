import test from 'node:test';
import assert from 'node:assert/strict';
import { record, median, quantile } from './helpers.js';
import { runPool } from './pool.js';

const JOB = new URL('./sky-job.js', import.meta.url);
const jobs = (kind, n, from, over) => Array.from({ length: n }, (_, i) => ({ kind, seed: from + i, over }));
const WRONG_KM = 100;                // حل يبعد أكثر من ذلك مع ميل معلوم تماماً هو تعرّف خاطئ، لا خطأ قياس
const pct = (a, b) => `${(100 * a / b).toFixed(1)}%`;

test('300 صورة سماء بالبكسل: التعرّف على 95% على الأقل مما يظهر فيه 8 نجوم أو أكثر', async () => {
  // إضافة إلى 300 صورة متنوعة: مئة صورة أفقر نجوماً، فأغلب الحالات الحدية (8 إلى 15 نجماً) تأتي منها
  const all = await runPool(JOB, [...jobs('sky', 300, 1), ...Array.from({ length: 100 }, (_, i) => ({ kind: 'sky', seed: 5001 + i, over: { limit: 2 + (i % 20) * 0.06 } }))]);
  const main = all.slice(0, 300), seen = main.filter((r) => r.visible >= 8), good = seen.filter((r) => r.ok && r.km < WRONG_KM), wrong = all.filter((r) => r.ok && r.km >= WRONG_KM);
  const poor = all.filter((r) => r.visible >= 8 && r.visible <= 15), poorGood = poor.filter((r) => r.ok && r.km < WRONG_KM);
  const share = good.length / seen.length, err = median(good.map((r) => r.km));
  record(2, 'التعرّف على 300 صورة سماء بالبكسل (ضوضاء، ونجوم ناقصة، ونقاط كاذبة، وتشوه عدسة)', '95% على الأقل مما يظهر فيه 8 نجوم أو أكثر',
    `${good.length} من ${seen.length} (${pct(good.length, seen.length)})، والتعرّف الخاطئ ${wrong.length}. ومن الصور الفقيرة (8 إلى 15 نجماً): ${poorGood.length} من ${poor.length}`, share >= 0.95 && !wrong.length);
  record(4, 'الموقع حين يكون الميل معلوماً تماماً', 'الخطأ الوسيط أقل من 3 كم', `الوسيط ${err.toFixed(2)} كم، و90% من الصور تحت ${quantile(good.map((r) => r.km), 0.9).toFixed(1)} كم`, err < 3);
  assert.ok(seen.length > 250, `صور صالحة للحساب: ${seen.length}`);
  assert.equal(wrong.length, 0, JSON.stringify(wrong));
  assert.ok(share >= 0.95, `${share}: ${JSON.stringify(seen.filter((r) => !good.includes(r)))}`);
  assert.ok(poor.length > 40 && poorGood.length / poor.length >= 0.95, `${poorGood.length}/${poor.length}`);
  assert.ok(err < 3, `الوسيط ${err}`);
});

test('100 صورة بنقاط عشوائية: صفر مواقع مقبولة', async () => {
  const r = await runPool(JOB, jobs('random', 100, 20001)), bad = r.filter((x) => x.ok), top = Math.max(...r.map((x) => x.evidence ?? -99));
  record(3, '100 صورة بنقاط عشوائية', 'صفر مواقع مقبولة', `المقبول ${bad.length}. أعلى دليل ${top.toFixed(0)} والقبول يبدأ من 12`, !bad.length);
  assert.equal(bad.length, 0, JSON.stringify(bad));
  assert.ok(r.filter((x) => x.points >= 7).length > 90, 'يجب أن تحوي الصور نقاطاً كافية لمحاولة التعرّف');
});

test('أصعب من المطلوب: مبانٍ ومصابيح في الصورة، ومركز عدسة منزاح', async () => {
  const r = await runPool(JOB, [...jobs('ground', 60, 30001), ...jobs('offcentre', 60, 40001)]);
  const pick = (k) => { const s = r.filter((x) => x.kind === k && x.visible >= 8); return [s, s.filter((x) => x.ok && x.km < WRONG_KM)]; };
  const [g, gg] = pick('ground'), [c, cg] = pick('offcentre'), wrong = r.filter((x) => x.ok && x.km >= WRONG_KM);
  record(7, 'إضافي: مبانٍ ومصابيح تغطي حتى 45% من الصورة', '90% على الأقل دون تعرّف خاطئ', `${gg.length} من ${g.length}، والخاطئ ${wrong.length}`, gg.length / g.length >= 0.9 && !wrong.length);
  record(8, 'إضافي: مركز العدسة منزاح 8 بكسلات في كل محور', '90% على الأقل، والخطأ الوسيط أقل من 12 كم', `${cg.length} من ${c.length}، والوسيط ${median(cg.map((x) => x.km)).toFixed(1)} كم`, cg.length / c.length >= 0.9 && median(cg.map((x) => x.km)) < 12);
  assert.equal(wrong.length, 0, JSON.stringify(wrong));
  assert.ok(gg.length / g.length >= 0.9, `${gg.length}/${g.length}`);
  assert.ok(cg.length / c.length >= 0.9 && median(cg.map((x) => x.km)) < 12);
});

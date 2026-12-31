// تشغيل مهام المحاكاة على كل أنوية المعالج
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import os from 'node:os';

/** يوزع المهام على عمال يشغّلون الوحدة module، ودالتها الافتراضية تستقبل المهمة وتعيد النتيجة */
export function runPool(module, jobs, size = Math.max(1, Math.min(8, os.availableParallelism?.() || os.cpus().length))) {
  return new Promise((resolve, reject) => {
    const out = new Array(jobs.length);
    let next = 0, done = 0;
    if (!jobs.length) return resolve(out);
    const pool = Array.from({ length: Math.min(size, jobs.length) }, () => {
      const w = new Worker(new URL(import.meta.url), { argv: [module.href || String(module)] });
      const give = () => { if (next < jobs.length) { const i = next++; w.postMessage({ i, job: jobs[i] }); } else w.terminate(); };
      w.on('message', (m) => {
        if (m.ready) return give();
        if (m.error) { pool.forEach((x) => x.terminate()); return reject(new Error(m.error)); }
        out[m.i] = m.res;
        if (++done === jobs.length) { pool.forEach((x) => x.terminate()); resolve(out); } else give();
      });
      w.on('error', reject);
      return w;
    });
  });
}

if (!isMainThread) {
  const { default: work } = await import(process.argv[2]);
  parentPort.on('message', async ({ i, job }) => {
    try { parentPort.postMessage({ i, res: await work(job) }); } catch (e) { parentPort.postMessage({ i, error: `المهمة ${i}: ${e.stack}` }); }
  });
  parentPort.postMessage({ ready: true });
}

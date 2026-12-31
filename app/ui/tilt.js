// قياس الميل بحساس الحركة حين تخلو الصورة من متجه الجاذبية: مهلة لوضع الهاتف، ثم متوسط 10 ثوانٍ، ثم صوت.

export const motionSupported = () => 'DeviceMotionEvent' in window && window.isSecureContext;

/** يجب أن تُستدعى من لمسة المستخدم مباشرة: يطلب iOS الإذن عندها فقط */
export async function askMotion() {
  if (typeof DeviceMotionEvent.requestPermission !== 'function') return true;
  try { return (await DeviceMotionEvent.requestPermission()) === 'granted'; } catch { return false; }
}

/**
 * اتجاه «أعلى» في محاور الهاتف من قراءة الحساس. إشارة القراءة في iOS عكس المواصفة، فتُصحح هنا،
 * ثم يتحقق منها الحساب مرة ثانية من شرط أن تكون النجوم فوق الأفق.
 */
export function upOf(a, apple) { const n = Math.hypot(...a) * (apple ? -1 : 1); return a.map((v) => v / n); }
// وجود requestPermission لا يدل على Apple: صار في Chromium أيضاً. وiPadOS يعرّف نفسه جهاز Mac بشاشة لمس
const isApple = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.platform || '') && navigator.maxTouchPoints > 1);

/**
 * يقيس الميل. tell({ state: 'wait' | 'measure' | 'moved', left }) يُستدعى مع كل تغير، وsignal يلغي القياس.
 * إن تحرك الهاتف أثناء القياس أعاد العد من أوله.
 */
export function measureTilt({ tell, signal, wait = 6, seconds = 10 }) {
  return new Promise((done, fail) => {
    const t0 = performance.now();
    let samples = [], start = 0, events = 0, lock = null;
    navigator.wakeLock?.request('screen').then((l) => { lock = l; }, () => {});
    const end = (f, v) => { window.removeEventListener('devicemotion', on); clearInterval(timer); lock?.release?.(); f(v); };
    const on = (e) => {
      const a = e.accelerationIncludingGravity, now = performance.now();
      if (!a || a.x === null) return;
      events++;
      if (now - t0 < wait * 1000) return;
      if (!start) start = now;
      const v = [a.x, a.y, a.z], m = mean(samples);
      // حركة واضحة: فرق يعادل درجة ونصفاً تقريباً عن المتوسط بعد أول نصف ثانية
      if (samples.length > 20 && now - start > 500 && Math.hypot(v[0] - m[0], v[1] - m[1], v[2] - m[2]) > 0.6) { samples = []; start = now; tell({ state: 'moved', left: seconds }); return; }
      samples.push(v);
      if (now - start >= seconds * 1000) {
        const up = mean(samples), sd = Math.sqrt(samples.reduce((s, q) => s + (q[0] - up[0]) ** 2 + (q[1] - up[1]) ** 2 + (q[2] - up[2]) ** 2, 0) / samples.length / 3);
        end(done, { up: upOf(up, isApple()), samples: samples.length, spreadDeg: sd / 9.81 * 180 / Math.PI });
      }
    };
    const timer = setInterval(() => {
      const now = performance.now(), before = wait * 1000 - (now - t0);
      if (before > 0) return tell({ state: 'wait', left: Math.ceil(before / 1000) });
      if (!events && before < -2500) return end(fail, new Error('no-sensor'));
      if (start) tell({ state: 'measure', left: Math.max(0, Math.ceil(seconds - (now - start) / 1000)) });
    }, 200);
    signal?.addEventListener('abort', () => end(fail, new Error('aborted')));
    window.addEventListener('devicemotion', on);
  });
}
const mean = (l) => (l.length ? [0, 1, 2].map((i) => l.reduce((s, v) => s + v[i], 0) / l.length) : [0, 0, 0]);

/** الصوت: ملف WAV يولَّد هنا. عنصر audio يُسمع في iOS حتى مع كتم الرنين، وبديله WebAudio */
export function makeChime() {
  const rate = 22050, notes = [[0, 784], [0.2, 988], [0.4, 1319]], n = Math.round(rate * 1.2), pcm = new Int16Array(n);
  for (const [at, f] of notes) for (let i = Math.round(at * rate); i < n; i++) { const t = i / rate - at; pcm[i] += 9000 * Math.sin(2 * Math.PI * f * t) * Math.exp(-5 * t) * Math.min(1, t * 200); }
  const head = new DataView(new ArrayBuffer(44)), put = (o, s) => [...s].forEach((c, i) => head.setUint8(o + i, c.charCodeAt(0)));
  put(0, 'RIFF'); head.setUint32(4, 36 + 2 * n, true); put(8, 'WAVEfmt '); head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true); head.setUint32(24, rate, true); head.setUint32(28, 2 * rate, true); head.setUint16(32, 2, true); head.setUint16(34, 16, true); put(36, 'data'); head.setUint32(40, 2 * n, true);
  const audio = new Audio(URL.createObjectURL(new Blob([head, pcm], { type: 'audio/wav' })));
  audio.preload = 'auto';
  let ctx = null;
  const tones = () => { if (!ctx) return; for (const [at, f] of notes) { const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at; o.frequency.value = f; g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.8); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.8); } };
  return {
    /** من لمسة المستخدم: تسمح المتصفحات بالصوت لاحقاً إن شُغّل العنصر مرة في لمسة */
    unlock() {
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* غير مدعوم */ }
      try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); ctx.resume(); } catch { ctx = null; }
      audio.muted = true;
      audio.play().then(() => { audio.pause(); audio.currentTime = 0; audio.muted = false; }, () => { audio.muted = false; });
    },
    async play(times = 3) {
      for (let i = 0; i < times; i++) {
        audio.currentTime = 0;
        await audio.play().catch(tones);
        navigator.vibrate?.(300);
        await new Promise((r) => setTimeout(r, 1400));
      }
    },
  };
}

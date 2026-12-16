// Звук хода: стук фигуры о доску. Считается на месте, поэтому без звуковых файлов и чужих лицензий.

// Удар: моменты, громкость и затухающие тона дерева [частота, сила, затухание в секундах].
const WOOD = [[190, .5, .03], [430, .9, .022], [980, .45, .012], [2100, .2, .006]];
const KINDS = {
  move: { hits: [[0, 1]], pitch: 1, level: .5 },
  capture: { hits: [[0, .7], [.045, 1]], pitch: 1.35, level: .65 },
};

/** Готовая волна от -1 до 1. Шум повторяемый: звук одинаков при каждом запуске. */
export function wave(kind, rate) {
  const { hits, pitch, level } = KINDS[kind];
  const out = new Float32Array(Math.round(rate * .25));
  for (const [at, power] of hits) {
    let seed = 7;
    for (let i = Math.round(at * rate), t = 0; i < out.length; i++, t += 1 / rate) {
      seed = (seed * 16807) % 2147483647;
      let v = (seed / 1073741823.5 - 1) * .35 * Math.exp(-t / .003);
      for (const [f, a, d] of WOOD) v += a * Math.sin(2 * Math.PI * f * pitch * t) * Math.exp(-t / d);
      out[i] += v * power * Math.min(1, t / .0005); // без щелчка в начале
    }
  }
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return out.map((v) => (v / peak) * level);
}

let ctx = null;
const buffers = {};

/** Браузер разрешает звук только после нажатия, а iPhone снова усыпляет его в фоне: будим при каждом. */
function wake() {
  if (!ctx) {
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Context) return;
    // Не прерывать музыку и слушаться беззвучного режима.
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* старый Safari */ }
    try { ctx = new Context(); } catch { return; } // нет звукового устройства
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}
if (globalThis.document) for (const e of ['pointerdown', 'touchend', 'click', 'keydown']) document.addEventListener(e, wake, { capture: true, passive: true });

/** kind — move или capture, delay — через сколько миллисекунд фигура встанет на клетку. */
export function playSound(kind, delay = 0) {
  if (!ctx) return;
  if (ctx.state !== 'running') { // самое первое нажатие: звук ещё просыпается
    const asked = performance.now();
    ctx.resume().then(() => {
      const late = performance.now() - asked;
      if (late < 400) start(kind, Math.max(0, delay - late)); // опоздавший звук хуже тишины
    }, () => {});
    return;
  }
  start(kind, delay);
}

function start(kind, delay) {
  if (!buffers[kind]) {
    const data = wave(kind, ctx.sampleRate);
    buffers[kind] = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buffers[kind].getChannelData(0).set(data);
  }
  const source = ctx.createBufferSource();
  source.buffer = buffers[kind];
  source.connect(ctx.destination);
  source.start(ctx.currentTime + delay / 1000);
}

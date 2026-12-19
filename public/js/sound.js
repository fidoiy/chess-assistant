// Звуки ходов: записи удара по дереву, лицензия CC0 (см. sounds/LICENSE.txt).
const KINDS = ['move', 'capture', 'castle', 'check', 'end', 'win', 'lose', 'draw', 'resign', 'lowtime', 'flag'];
const files = {}; // загружаются заранее, чтобы прозвучал уже первый ход, но не мешая движку
const buffers = {};
let ctx = null;

// В расширении звука нет: панель открыта рядом с другими вкладками.
if (globalThis.AudioContext && globalThis.location?.protocol !== 'chrome-extension:') {
  for (const k of KINDS) {
    files[k] = fetch(new URL(`../sounds/${k}.wav`, import.meta.url), { priority: 'low' }).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
  }
  for (const e of ['pointerdown', 'touchend', 'click', 'keydown']) document.addEventListener(e, wake, { capture: true, passive: true });
}

/** Браузер разрешает звук только после нажатия, а iPhone снова усыпляет его в фоне: будим при каждом. */
function wake() {
  if (!ctx) {
    // Не прерывать музыку и слушаться беззвучного режима.
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* старый Safari */ }
    try { ctx = new AudioContext(); } catch { return; } // нет звукового устройства
    for (const k of KINDS) buffers[k] = files[k].then((data) => data && ctx.decodeAudioData(data)).catch(() => null);
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}

/** Какой звук у хода. won — мат поставила сторона игрока. Важнее всего мат и конец партии, потом шах, рокировка и взятие. */
export function soundOf(san, over, won = true) {
  if (san.endsWith('#')) return won ? 'win' : 'lose';
  if (over) return 'draw'; // без мата ходы кончаются только ничьей
  if (san.endsWith('+')) return 'check';
  if (san.startsWith('O')) return 'castle';
  return san.includes('x') ? 'capture' : 'move';
}

/** delay — через сколько миллисекунд фигура встанет на клетку, volume — громкость от 0 до 1. */
export async function playSound(kind, delay = 0, volume = 1) {
  if (!ctx) return;
  const asked = performance.now();
  if (ctx.state !== 'running') await ctx.resume().catch(() => {});
  const buffer = await buffers[kind];
  const late = performance.now() - asked;
  if (!buffer || ctx.state !== 'running' || late > 400) return; // опоздавший звук хуже тишины
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const gain = ctx.createGain();
  gain.gain.value = volume;
  source.connect(gain).connect(ctx.destination);
  source.start(ctx.currentTime + Math.max(0, delay - late) / 1000);
}

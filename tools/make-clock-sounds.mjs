// Звуки часов партии с ботом, синтезированы: node tools/make-clock-sounds.mjs
// lowtime.wav — у игрока осталось мало времени: два тихих высоких удара.
// flag.wav — время вышло: три быстрых удара колокольчика и последний, ниже и длиннее.
import { writeFileSync } from 'node:fs';

const RATE = 44100;

/** Удар колокольчика: основной тон и негармонические призвуки, быстрая атака и затухание tau секунд. */
function bell(out, at, freq, tau, volume) {
  const partials = [[1, 1], [2.76, 0.35], [5.4, 0.12]];
  const start = Math.round(at * RATE);
  const length = Math.min(out.length - start, Math.round(tau * 7 * RATE));
  for (let i = 0; i < length; i++) {
    const t = i / RATE;
    const attack = Math.min(1, t / 0.003); // без щелчка в начале
    let v = 0;
    for (const [k, a] of partials) v += a * Math.exp(-t * k / tau) * Math.sin(2 * Math.PI * freq * k * t);
    out[start + i] += volume * attack * v;
  }
}

function save(name, seconds, strikes) {
  const out = new Float64Array(Math.round(seconds * RATE));
  for (const s of strikes) bell(out, ...s);
  const peak = Math.max(...out.map(Math.abs));
  const top = Math.max(...strikes.map((s) => s[3]));
  const scale = (0.6 * top) / peak; // громкость — как у прочих звуков, не выше
  const fade = Math.round(0.02 * RATE);
  const data = Buffer.alloc(out.length * 2);
  out.forEach((v, i) => {
    const tail = Math.min(1, (out.length - i) / fade);
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * scale * tail)) * 32767), i * 2);
  });
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8);
  head.write('fmt ', 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(data.length, 40);
  writeFileSync(new URL(`../public/sounds/${name}.wav`, import.meta.url), Buffer.concat([head, data]));
}

// [когда, частота, затухание, громкость]
save('lowtime', 0.5, [[0, 1318.5, 0.06, 0.7], [0.16, 1318.5, 0.07, 0.7]]);
save('flag', 1.2, [[0, 880, 0.07, 1], [0.13, 880, 0.07, 1], [0.26, 880, 0.07, 1], [0.42, 587.3, 0.2, 1]]); // не длиннее 1,3 с, как прочие звуки

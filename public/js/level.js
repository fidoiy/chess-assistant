// Подсказки под уровень: не лучшие ходы движка, а ходы, которые сыграл бы игрок на 100–250 Elo сильнее соперника.
import { whiteShare } from './uci.js';

/** Уровень подсказок по рейтингу соперника (или своему, если его нет): [от, до]; null — рейтинга нет. */
export const hintBand = (rating) => (rating > 0 ? [rating + 100, rating + 250] : null);

/**
 * Какую потерю шансов (доля от 0 до 1) игрок такого Elo обычно ещё допускает хорошим ходом:
 * около 12 % на 600, 5 % на 1400, 2 % на 2200. Ходы хуже этого — уже ошибки, их не подсказываем.
 */
const maxLoss = (elo) => 0.24 * Math.exp(-elo / 850);

/** Случайность с зерном: одна позиция — одни и те же подсказки при каждой перерисовке. */
function random(seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * До трёх подсказок уровня band из линий движка (от лучшей к худшей; score — оценка для белых).
 * turn — кто ходит. Ход берётся тем чаще, чем меньше он теряет по сравнению с лучшим; ходы, которые для
 * этого уровня уже ошибка, не берутся. Порядок — от сильного хода к слабому.
 */
export function pickHints(lines, turn, [lo, hi], seed, count = 3) {
  const share = (l) => (turn === 'w' ? whiteShare(l.score) : 1 - whiteShare(l.score));
  const best = Math.max(...lines.map(share));
  const loss = new Map(lines.map((l) => [l, best - share(l)]));
  const cutoff = maxLoss(lo);
  const tau = maxLoss((lo + hi) / 2) / 2.5;
  const pool = lines.filter((l) => loss.get(l) <= cutoff || loss.get(l) === 0);
  const next = random(seed);
  const picked = [];
  while (picked.length < count && pool.length) {
    const weights = pool.map((l) => Math.exp(-loss.get(l) / tau));
    let r = next() * weights.reduce((a, b) => a + b, 0);
    const found = weights.findIndex((w) => (r -= w) < 0);
    const i = found < 0 ? pool.length - 1 : found; // остаток от округления — последний ход
    picked.push(...pool.splice(i, 1));
  }
  return picked.sort((a, b) => lines.indexOf(a) - lines.indexOf(b));
}

// Подсказки под уровень: не лучшие ходы движка, а ходы, которые сыграл бы игрок чуть сильнее соперника.
import { whiteShare } from './uci.js';

/** Уровень подсказок по рейтингу соперника (или своему, если его нет): от — рейтинг + 50, где конец 01–75 становится 50, а 76–99 — следующей сотней; до — следующая за ним сотня: 343 → [400, 500], 1260 → [1350, 1400]; null — рейтинга нет. */
export const hintBand = (rating) => {
  if (!(rating > 0)) return null;
  const sum = rating + 50;
  const rest = sum % 100;
  const lo = sum - rest + (rest === 0 ? 0 : rest <= 75 ? 50 : 100);
  return [lo, (Math.floor(lo / 100) + 1) * 100];
};

/**
 * Какую потерю шансов (доля от 0 до 1) игрок такого Elo обычно ещё допускает хорошим ходом:
 * около 12 % на 600, 5 % на 1400, 2 % на 2200. Ходы хуже этого — уже ошибки, их не подсказываем.
 */
const maxLoss = (elo) => 0.24 * Math.exp(-elo / 850);

/**
 * Партия, к которой привязаны подсказки, { seed, moves }: в одной партии они не меняются, в другой та же позиция даёт
 * свой набор. saved — прошлая партия, moves — ходы сейчас. Продолжение и возврат хода (до двух полуходов) — та же партия.
 */
export function hintGame(saved, moves, roll = Math.random) {
  const known = saved?.moves;
  const same = typeof saved?.seed === 'string' && Array.isArray(known) && known.length - moves.length <= 2
    && moves.slice(0, known.length).every((m, i) => m === known[i]);
  return { seed: same ? saved.seed : roll().toString(36).slice(2), moves };
}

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

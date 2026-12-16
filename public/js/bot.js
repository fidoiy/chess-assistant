// Бот-соперник: сила игры и слова тренера. Без экрана и без движка.
import { lineToSan } from './game.js';
import { VERDICT } from './review.js';

/** skill — сила Stockfish (0–20), depth — на сколько полуходов он смотрит вперёд. */
export const LEVELS = {
  easy: { skill: 0, depth: 1 },
  medium: { skill: 4, depth: 6 },
  hard: { skill: 12, depth: 12 },
};

const FAULTS = ['inaccuracy', 'mistake', 'miss', 'missedWin', 'blunder'];
const PRAISE = {
  brilliant: 'It gives up material, and it works.',
  great: 'Every other move was clearly weaker.',
  best: 'Nothing was stronger here.',
  book: 'A known opening move.',
  forced: 'It was the only legal move.',
};

/** Что сказать о сделанном ходе. before — анализ позиции до него: { lines: [{ uci }] }. */
export function coach(move, before) {
  if (!move) return { title: 'Make your move', text: 'After each move you will see how good it was.' };
  if (!move.rating) return { title: move.san, text: 'Checking your move…' };
  const uci = before?.lines[0]?.uci;
  const best = uci && uci !== move.uci ? lineToSan(move.fen, [uci], 1)[0]?.san : null;
  const title = `${move.san} ${VERDICT[move.rating]}`;
  if (FAULTS.includes(move.rating)) return { title, text: `${best ? `${best} was stronger. ` : ''}Press Back to try again.` };
  return { title, text: PRAISE[move.rating] || (best ? `${best} was a little better.` : '') };
}

// Бот-соперник: сила игры и слова тренера. Без экрана и без движка.
import { lineToSan } from './game.js';
import { VERDICT } from './review.js';

/**
 * skill — сила Stockfish (0–20), depth — на сколько полуходов он смотрит вперёд.
 * resign — при какой своей оценке бот сдаётся: примерно без ферзя и ладьи. Medium считает мельче и ту же потерю
 * видит мягче. На Easy не сдаётся: там учатся ставить мат.
 */
export const LEVELS = {
  easy: { skill: 0, depth: 1 },
  medium: { skill: 4, depth: 6, resign: -650 },
  hard: { skill: 12, depth: 12, resign: -750 },
};

const FAULTS = ['inaccuracy', 'mistake', 'miss', 'missedWin', 'blunder'];
const PRAISE = {
  brilliant: 'It gives up material, and it works.',
  tricky: 'It sets a problem for the opponent.',
  great: 'Every other move was clearly weaker.',
  best: 'Nothing was stronger here.',
  book: 'A known opening move.',
  forced: 'It was the only legal move.',
};

/** Что сказать о сделанном ходе. before — анализ позиции до него: { lines: [{ uci }] }; retry — ход можно вернуть. */
export function coach(move, before, retry = true) {
  if (!move) return { title: 'Make your move', text: 'After each move you will see how good it was.' };
  if (!move.rating) return { title: move.san, text: 'Checking your move…' };
  const uci = before?.lines[0]?.uci;
  const best = uci && uci !== move.uci ? lineToSan(move.fen, [uci], 1)[0]?.san : null;
  const title = `${move.san} ${VERDICT[move.rating]}`;
  if (FAULTS.includes(move.rating)) return { title, text: [best && `${best} was stronger.`, retry && 'Go back a move to try again.'].filter(Boolean).join(' ') };
  return { title, text: PRAISE[move.rating] || (best ? `${best} was a little better.` : '') };
}

/** Ответ на предложение ничьей. share — шансы бота от 0 до 1, plies — сделано полуходов, men — фигур на доске. */
export function judgeDraw({ share, plies, men }) {
  if (share > 0.3 && plies < 20 && men > 20) return { yes: false, text: 'It is too early for a draw. Let’s play on.' };
  if (share > 0.53) return { yes: false, text: 'The bot likes this position and wants to play on.' };
  return { yes: true };
}

/**
 * Чего хочет сам бот. scores — его оценки перед последними ходами в сотых пешки, плюс — в его пользу.
 */
export function botWish({ scores, level, plies }) {
  const all = (n, fits) => scores.length >= n && scores.slice(-n).every(fits);
  if (all(3, (v) => v <= LEVELS[level].resign)) return 'resign';
  if (plies >= 60 && all(6, (v) => Math.abs(v) <= 25)) return 'draw';
  return null;
}

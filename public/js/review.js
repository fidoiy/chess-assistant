// Разбор партии: оценка каждого хода, точность сторон и пояснения. Без экрана и без движка.
import { Chess } from './chess.js';
import { Game, lineToSan, splitUci } from './game.js';
import { quickRating, rateMove } from './rating.js';
import { formatScore, whiteScore, whiteShare } from './uci.js';

/** Строки отчёта сверху вниз. Упущенная победа считается вместе с упущенными возможностями. */
export const REPORT = ['brilliant', 'great', 'best', 'excellent', 'good', 'tricky', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
const FAULTS = ['inaccuracy', 'mistake', 'miss', 'missedWin', 'blunder'];
export const VERDICT = {
  brilliant: 'is brilliant', great: 'is a great move', best: 'is the best move', excellent: 'is excellent', good: 'is a good move', tricky: 'is a tricky move',
  book: 'is a book move', forced: 'is forced', inaccuracy: 'is an inaccuracy', miss: 'is a miss', missedWin: 'misses a win',
  mistake: 'is a mistake', blunder: 'is a blunder',
};
const SIDE = { w: 'White', b: 'Black' };
const other = (c) => (c === 'w' ? 'b' : 'w');
const percent = (share, color) => Math.round((color === 'w' ? share : 1 - share) * 100);
/** За сколько ходов сторона ставит мат; 0 — мата у неё нет. */
const mateIn = ({ score }, color) => (score?.type === 'mate' && (score.value > 0) === (color === 'w') ? Math.abs(score.value) : 0);

export class Review {
  constructor({ start, moves, white = 'White', black = 'Black', result = '' }) {
    Object.assign(this, { start, white, black, result });
    const game = new Game(start, moves);
    this.moves = game.moves;
    this.uci = game.moves.map((m) => m.uci);
    // Позиции: до первого хода, после первого и так далее.
    this.spots = Array.from({ length: game.moves.length + 1 }, (_, i) => {
      game.goTo(i);
      const status = game.status();
      const spot = { fen: game.fen, turn: game.turn, check: game.check, legal: game.legalCount, over: null };
      if (!status.over) return spot;
      const share = status.title === 'Checkmate' ? Number(spot.turn === 'b') : 0.5;
      return { ...spot, over: status, share, lines: [] };
    });
  }

  /** Номер позиции, которую пора отдать движку; -1 — всё готово. */
  get missing() { return this.spots.findIndex((s) => s.share === undefined); }
  /** Все позиции, которые ещё не посчитаны, по порядку партии. */
  get todo() { return this.spots.flatMap((s, i) => (s.share === undefined ? [i] : [])); }
  /** Оценка хода из позиции n не зависит от движка (книга или единственный ход): второй вариант не нужен. */
  known(n) { const m = this.moves[n]; return !m || !!quickRating(this.spots[n].fen, m.uci); }
  get done() { return this.spots.filter((s) => s.share !== undefined).length; }

  remember(n, raw) {
    const s = this.spots[n];
    s.lines = raw.map((i) => {
      const score = whiteScore(i, s.turn);
      const line = { uci: i.pv[0], score, share: whiteShare(score) };
      // Запись варианта нужна только при просмотре хода: во время анализа не тратим на неё время.
      let san;
      return Object.defineProperty(line, 'san', { get: () => (san ||= lineToSan(s.fen, i.pv, 6)) });
    });
    ({ share: s.share, score: s.score } = s.lines[0]);
    if (this.missing < 0) this.rate();
  }

  rate() {
    this.moves.forEach((m, i) => {
      const { fen, share, lines } = this.spots[i];
      const after = this.spots[i + 1].share;
      // Второй вариант считался мельче, чем позиция после него: берём точную оценку, её же видит игрок.
      const exact = lines.map((l, k) => (k && l.uci === m.uci ? { ...l, share: after } : l));
      m.rating = quickRating(fen, m.uci) || rateMove({
        fen, uci: m.uci, color: m.color, before: { share, lines: exact }, after,
        prior: i ? this.spots[i - 1].share : null, recapture: this.moves[i - 1]?.to === m.to,
        reply: this.spots[i + 1].lines?.[0]?.uci,
      });
    });
    this.accuracy = accuracy(this.spots.map((s) => s.share), this.spots[0].turn);
  }

  /**
   * Оценка частей партии для каждой стороны, как в Advanced Stats на chess.com: { grade — ключ из RATINGS, rating — примерный рейтинг }
   * или null — таких ходов не было.
   * Opening — первые 12 ходов, Endgame — на доске 6 фигур и меньше (без пешек и королей), Tactics — острые позиции
   * (единственный сильный ход, или лучший ход — взятие или шах), Strategy — спокойные ходы середины игры.
   */
  phases() {
    const sum = Object.fromEntries(PHASES.map((p) => [p, { w: [], b: [] }]));
    this.moves.forEach((m, i) => {
      if (m.rating === 'forced') return;
      const s = this.spots[i];
      const value = m.rating === 'book' ? 100 : moveAccuracy(s.share, this.spots[i + 1].share, m.color);
      const c = new Chess(s.fen);
      const men = c.board().flat().filter((p) => p && p.type !== 'p' && p.type !== 'k').length;
      const endgame = men <= 6;
      const opening = !endgame && Number(s.fen.split(' ')[5]) <= 12;
      const put = (p) => sum[p][m.color].push(value);
      if (opening) put('opening');
      if (endgame) put('endgame');
      if (m.rating === 'book') return;
      if (sharp(s, m.color)) put('tactics');
      else if (!opening && !endgame) put('strategy');
    });
    // Как в Accuracy: среднее вместе с гармоническим, чтобы одна грубая ошибка не терялась среди хороших ходов.
    const score = (list) => (list.reduce((a, b) => a + b, 0) / list.length + list.length / list.reduce((a, v) => a + 1 / Math.max(1, v), 0)) / 2;
    const grade = (list) => {
      if (!list.length) return null;
      const value = score(list);
      return { grade: GRADES.find(([min]) => value >= min)[1], rating: roundRating(value) };
    };
    return Object.fromEntries(PHASES.map((p) => [p, { w: grade(sum[p].w), b: grade(sum[p].b) }]));
  }

  /** Примерный рейтинг, на котором сыграна партия: по точности стороны. Формулу chess.com не раскрывает — это наша оценка. */
  gameRating() {
    return { w: roundRating(this.accuracy?.w), b: roundRating(this.accuracy?.b) };
  }

  counts() {
    const out = Object.fromEntries(REPORT.map((r) => [r, { w: 0, b: 0 }]));
    for (const m of this.moves) {
      const row = out[m.rating === 'missedWin' ? 'miss' : m.rating];
      if (row) row[m.color]++; // вынужденные ходы в отчёт не входят
    }
    return out;
  }

  /** Ход с номером, как на бланке: 12. Nf3 или 12… Nc6 */
  label(i) {
    const m = this.moves[i];
    return `${this.spots[i].fen.split(' ')[5]}${m.color === 'w' ? '.' : '…'}\u00a0${m.san}`;
  }

  /** Исход партии и её перелом. */
  headline() {
    const { over } = this.spots.at(-1);
    let [worst, drop] = [-1, 0.1];
    this.moves.forEach((m, i) => {
      const loss = Math.abs(this.spots[i].share - this.spots[i + 1].share);
      if (FAULTS.includes(m.rating) && loss > drop) [worst, drop] = [i, loss];
    });
    return [
      over && `${over.title}. ${over.note}.`,
      worst < 0 ? 'Neither side made a serious mistake.' : `The biggest swing was ${this.label(worst)}.`,
    ].filter(Boolean).join(' ');
  }

  /** Оценка позиции; после мата и пата — результат. */
  scoreText(n) {
    const s = this.spots[n];
    return s.over ? { 0: '0–1', 1: '1–0' }[s.share] || '½–½' : formatScore(s.score);
  }

  /** Пояснение к ходу, который привёл к позиции n. */
  comment(n) {
    const m = this.moves[n - 1];
    const [before, after] = [this.spots[n - 1], this.spots[n]];
    const title = `${m.san} ${VERDICT[m.rating]}`;
    if (after.over) return { title, text: `${after.over.title}. ${after.over.note}.` };
    const [me, foe] = [m.color, other(m.color)];
    const best = before.lines[0].san[0].san;
    const reply = after.lines[0].san[0].san;
    const say = (...parts) => ({ title, text: parts.filter(Boolean).join(' ') });

    if (FAULTS.includes(m.rating)) {
      const missed = !mateIn(after, me) && mateIn(before, me);
      const allowed = !mateIn(before, foe) && mateIn(after, foe);
      return say(
        missed ? `This misses mate in ${missed}, starting with ${best}.` : `${best} was stronger.`,
        allowed ? `Now ${SIDE[foe]} has mate in ${allowed}, starting with ${reply}.`
          : `${SIDE[me]}’s win chance fell from ${percent(before.share, me)}% to ${percent(after.share, me)}%.`,
        !allowed && m.rating !== 'inaccuracy' && `Best reply: ${reply}.`,
      );
    }
    if (m.rating === 'book') return say('A known opening move.');
    if (m.rating === 'forced') return say('It was the only legal move.');
    const mate = mateIn(after, me);
    return say({
      brilliant: 'It gives up material, and it works.',
      great: 'Every other move was clearly weaker.',
      best: m.san === best ? 'This is the engine’s choice too.' : `Just as strong as ${best}.`,
      excellent: `Nearly as strong as ${best}.`,
      good: `${best} was a little better.`,
      tricky: `It sets a problem for the opponent. ${best} was objectively better.`,
    }[m.rating], mate && `${SIDE[me]} has mate in ${mate}.`);
  }
}

export const PHASES = ['opening', 'tactics', 'strategy', 'endgame'];
// Средняя точность ходов → значок, как у отдельного хода.
const GRADES = [[90, 'best'], [80, 'excellent'], [65, 'good'], [50, 'inaccuracy'], [35, 'mistake'], [-Infinity, 'blunder']];
/** Точность одного хода по формуле Lichess: потеря шансов в процентах → 0..100. */
function moveAccuracy(before, after, color) {
  const loss = (before - after) * 100 * (color === 'w' ? 1 : -1);
  return loss <= 0 ? 100 : Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 2.1669));
}
/** Острая позиция: сильный ход один (второй хуже на 10 % и больше) или лучший ход — взятие или шах. */
function sharp(spot, color) {
  const [best, second] = spot.lines;
  if (!best) return false;
  const chance = (share) => (color === 'w' ? share : 1 - share);
  if (second && chance(best.share) - chance(second.share) >= 0.1) return true;
  try {
    const m = new Chess(spot.fen).move(splitUci(best.uci));
    return !!m.captured || m.san.includes('+');
  } catch { return false; }
}
// Точность → примерный рейтинг: между точками — по прямой.
const RATING_BY_ACCURACY = [[0, 100], [40, 400], [55, 800], [70, 1200], [80, 1600], [88, 2000], [93, 2400], [97, 2800], [100, 3000]];
const roundRating = (acc) => (acc == null ? null : Math.round(ratingFor(acc) / 50) * 50);
function ratingFor(acc) {
  const i = RATING_BY_ACCURACY.findIndex(([a]) => a >= acc);
  if (i <= 0) return RATING_BY_ACCURACY[Math.max(0, i)][1];
  const [[a0, r0], [a1, r1]] = [RATING_BY_ACCURACY[i - 1], RATING_BY_ACCURACY[i]];
  return r0 + ((acc - a0) / (a1 - a0)) * (r1 - r0);
}

/**
 * Точность сторон в процентах по открытой формуле Lichess: потеря шансов на каждом ходу,
 * острые участки партии весят больше. shares — шансы белых в каждой позиции, first — кто ходил первым.
 */
export function accuracy(shares, first = 'w') {
  const win = shares.map((s) => s * 100);
  const size = Math.max(2, Math.min(8, Math.floor((win.length - 1) / 10)));
  const spread = (xs) => {
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    return Math.max(0.5, Math.min(12, Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length)));
  };
  const moves = { w: [], b: [] };
  for (let i = 1; i < win.length; i++) {
    const color = i % 2 ? first : other(first);
    const loss = (win[i - 1] - win[i]) * (color === 'w' ? 1 : -1);
    const from = Math.max(0, i + 1 - size);
    moves[color].push({
      value: loss <= 0 ? 100 : Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 2.1669)),
      weight: spread(win.slice(from, from + size)),
    });
  }
  const total = (list) => {
    if (!list.length) return null;
    const weighted = list.reduce((a, m) => a + m.value * m.weight, 0) / list.reduce((a, m) => a + m.weight, 0);
    const harmonic = list.length / list.reduce((a, m) => a + 1 / Math.max(1, m.value), 0);
    return (weighted + harmonic) / 2;
  };
  return { w: total(moves.w), b: total(moves.b) };
}

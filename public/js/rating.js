// Оценка качества хода: насколько он ухудшил шансы на победу по сравнению с лучшим.
import { Chess } from './chess.js';
import { inBook } from './book.js';
import { splitUci } from './game.js';

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

// Значки: собственный рисунок, белым по цветному кругу, поле 24×24.
const fill = (d) => `<path d="${d}" fill="#fff" stroke="#fff" stroke-width=".8" stroke-linejoin="round"/>`;
const draw = (d, w = 3) => `<path d="${d}" fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = (x) => fill(`M${x - 1.2} 16.4h2.4v2.2h-2.4z`);
const bang = (x) => fill(`M${x - 1.5} 5.4h3l-.5 8h-2z`) + dot(x);
const ask = (x) => draw(`M${x - 2.5} 8.3a2.6 2.6 0 1 1 4.1 2.2c-1.1.8-1.6 1.3-1.6 2.6`, 2.5) + dot(x);
const star = `M${Array.from({ length: 10 }, (_, i) => {
  const [r, a] = [i % 2 ? 3.3 : 7.4, (i * Math.PI) / 5];
  return `${(12 + r * Math.sin(a)).toFixed(2)} ${(12.4 - r * Math.cos(a)).toFixed(2)}`;
}).join('L')}Z`;

export const RATINGS = {
  brilliant: { icon: bang(8.7) + bang(15.3), label: 'Brilliant', color: '#1fb5a0' },
  great: { icon: bang(12), label: 'Great', color: '#6b93bf' },
  best: { icon: fill(star), label: 'Best', color: '#7cb049' },
  excellent: { icon: fill('M5.4 11h2.4v7H5.4z') + fill('M9.6 11.2l2.8-5.6c1.3-.5 2.4.5 2.2 1.9l-.5 2.8h3.7c1 0 1.6.8 1.4 1.7l-1.2 4.8c-.2.7-.8 1.2-1.5 1.2H9.6z'), label: 'Excellent', color: '#7cb049' },
  good: { icon: draw('M6.8 12.6l3.6 3.6 7-7.6'), label: 'Good', color: '#74905f' },
  book: { icon: fill('M11.2 8.2C9.6 7 7.4 6.6 5.2 6.7v9.8c2.2-.1 4.4.3 6 1.5z') + fill('M12.8 8.2c1.6-1.2 3.8-1.6 6-1.5v9.8c-2.2-.1-4.4.3-6 1.5z'), label: 'Book', color: '#cf9d76' },
  forced: { icon: fill('M5.6 10.3h6.2V6.8l6.6 5.2-6.6 5.2v-3.5H5.6z'), label: 'Forced', color: '#92aa87' },
  tricky: { icon: bang(8) + ask(15.4), label: 'Tricky', color: '#9a6fd8' },
  inaccuracy: { icon: ask(8.6) + bang(16), label: 'Inaccuracy', color: '#f0bd2c' },
  miss: { icon: draw('M7.6 7.6l8.8 8.8M16.4 7.6l-8.8 8.8', 3.4), label: 'Miss', color: '#f8705f' },
  missedWin: { icon: draw('M7 12h10', 3.4), label: 'Missed win', color: '#d4a51a' },
  mistake: { icon: ask(12), label: 'Mistake', color: '#f7994d' },
  blunder: { icon: ask(8) + ask(16.4), label: 'Blunder', color: '#f03e2c' },
};

export const ratingIcon = (r) => `<svg viewBox="0 0 24 24" aria-hidden="true">${r.icon}</svg>`;

const quick = new Map();
/** Оценки, которым движок не нужен: единственный ход и ход из книги дебютов. Об одном ходе спрашивают много раз. */
export function quickRating(fen, uci) {
  const key = `${fen}|${uci}`;
  if (!quick.has(key)) {
    if (quick.size > 2000) quick.clear();
    quick.set(key, findQuick(fen, uci));
  }
  return quick.get(key);
}

function findQuick(fen, uci) {
  const c = new Chess(fen);
  if (c.perft(1) === 1) return 'forced';
  c.move(splitUci(uci));
  return inBook(c.fen()) ? 'book' : null;
}

/** Ход отдаёт фигуру: соперник может взять её с выгодой хотя бы в две пешки. */
export function isSacrifice(fen, uci) {
  const c = new Chess(fen);
  const m = c.move(splitUci(uci));
  if (m.promotion || m.piece === 'p' || m.piece === 'k') return false;
  const gain = VALUE[m.captured] || 0;
  return c.moves({ verbose: true }).filter((r) => r.to === m.to).some((r) => {
    c.move(r);
    const recapture = c.moves({ verbose: true }).some((x) => x.to === m.to);
    c.undo();
    return VALUE[m.piece] - gain - (recapture ? VALUE[r.piece] : 0) >= 2;
  });
}

/** Чего стоит лучшее взятие стороны, чей сейчас ход: своя фигура под боем вычитается. */
function bestCapture(c) {
  return Math.max(0, ...c.moves({ verbose: true }).filter((m) => m.captured).map((m) => {
    c.move(m);
    const answered = c.moves({ verbose: true }).some((x) => x.to === m.to);
    c.undo();
    return VALUE[m.captured] - (answered ? VALUE[m.piece] : 0);
  }));
}

/** Сколько соперник выигрывает, взяв фигуру: минус то, что игрок тут же отыграет на этой или другой клетке. Пешки не в счёт. */
function exposed(c, except = null) {
  return Math.max(0, ...c.moves({ verbose: true }).filter((r) => r.captured && r.captured !== 'p' && r.to !== except).map((r) => {
    c.move(r);
    const back = c.moves({ verbose: true }).some((x) => x.to === r.to) ? VALUE[r.piece] : 0;
    const lost = VALUE[r.captured] - back;
    const net = lost < 2 ? lost : lost + back - Math.max(back, bestCapture(c));
    c.undo();
    return net;
  }));
}

/** Перевес стороны color по фигурам и пешкам. */
const balance = (c, color) => c.board().flat().reduce((sum, p) => sum + (p && p.type !== 'k' ? (p.color === color ? 1 : -1) * VALUE[p.type] : 0), 0);

const left = new Map();
/** Ход оставляет под боем другую фигуру, хотя её можно было спасти: иначе это не жертва, а потеря.
    Вернуть лишнюю фигуру — тоже не жертва: после взятия игрок должен остаться в минусе. */
export function leavesHanging(fen, uci) {
  const key = `${fen}|${uci}`;
  if (!left.has(key)) {
    if (left.size > 2000) left.clear();
    left.set(key, findHanging(fen, uci));
  }
  return left.get(key);
}

function findHanging(fen, uci) {
  const c = new Chess(fen);
  const m = c.move(splitUci(uci));
  if (m.promotion) return false;
  const price = exposed(c, m.to) - (VALUE[m.captured] || 0);
  if (price < 2 || balance(c, m.color) - exposed(c, m.to) >= 0) return false;
  c.undo();
  return c.moves({ verbose: true }).some((x) => {
    if (x.from + x.to === m.from + m.to) return false;
    c.move(x);
    const safer = exposed(c) - (VALUE[x.captured] || 0) <= price - 2;
    c.undo();
    return safer;
  });
}

/** Та же позиция, но снова ходит тот, кто только что сходил: так видно, чем он грозит. null — так нельзя (он дал шах). */
function again(c) {
  if (c.inCheck()) return null;
  const f = c.fen().split(' ');
  f[1] = f[1] === 'w' ? 'b' : 'w';
  f[3] = '-';
  try { return new Chess(f.join(' ')); } catch { return null; }
}
/** Чем грозит сторона, если бы ходила снова: мат одним ходом и сколько фигур можно выгодно взять. */
function threat(c) {
  const g = again(c);
  return g ? threatNow(g) : { mate: false, targets: 0 };
}
const tricks = new Map();
/** Ход жертвует фигуру или создаёт тактическую угрозу, которой до него не было: мат одним ходом или двойной удар.
    Нападение на одну фигуру — обычный ход: она просто уйдёт. */
export function setsProblem(fen, uci) {
  const key = `${fen}|${uci}`;
  if (!tricks.has(key)) {
    if (tricks.size > 2000) tricks.clear();
    tricks.set(key, findProblem(fen, uci));
  }
  return tricks.get(key);
}
function findProblem(fen, uci) {
  if (isSacrifice(fen, uci)) return true;
  const c = new Chess(fen);
  // Чем игрок грозил и до хода: такая угроза не новая. Под шахом грозить нечем.
  const before = c.inCheck() ? { mate: false, targets: 0 } : threatNow(c);
  const m = c.move(splitUci(uci));
  const now = threat(c);
  if (!(now.mate && !before.mate) && !(now.targets >= 2 && now.targets > before.targets)) return false;
  // Угрозу снимает простое взятие ходившей фигуры (вилку пешкой забрали) — задачи нет.
  return !c.moves({ verbose: true }).filter((r) => r.to === m.to).some((r) => {
    c.move(r);
    const left = threatNow(c);
    c.undo();
    return !left.mate && left.targets === 0;
  });
}
/** Угроза стороны, чей сейчас ход, без хода: мат одним ходом или выигрыш материала. */
function threatNow(c) {
  const moves = c.moves({ verbose: true });
  const mate = moves.some((m) => { c.move(m); const end = c.isCheckmate(); c.undo(); return end; });
  // Фигуры, взятие которых выгодно хотя бы на две пешки, даже если соперник отобьёт.
  const won = new Set(moves.filter((m) => m.captured && m.captured !== 'p').filter((m) => {
    c.move(m);
    const back = c.moves({ verbose: true }).some((x) => x.to === m.to) ? VALUE[m.piece] : 0;
    c.undo();
    return VALUE[m.captured] - back >= 2;
  }).map((m) => m.to));
  return { mate, targets: won.size };
}
/** Отступление: фигура уходит назад или из-под боя, ничего не взяв. */
function retreats(fen, uci) {
  const c = new Chess(fen);
  const from = uci.slice(0, 2);
  const fled = c.isAttacked(from, c.turn() === 'w' ? 'b' : 'w');
  const m = c.move(splitUci(uci));
  if (m.captured || m.piece === 'p') return false;
  return fled || (m.color === 'w' ? m.to[1] < m.from[1] : m.to[1] > m.from[1]);
}

/** Блестящий ход: после него шансы игрока не ниже sure, а без него победа ещё не обеспечена — у второго варианта меньше open. */
const BRILLIANT = { sure: 0.45, open: 0.95 };

/**
 * before: { share, lines: [{ uci, share }] } — анализ до хода (share — шансы белых, 0..1);
 * after — шансы белых после хода; нужен, только если хода нет среди подсказок;
 * prior — шансы белых до предыдущего хода соперника: null — хода не было, 'unknown' — ещё не посчитаны.
 * reply — лучший ответ соперника по движку (uci), если известен.
 * Возвращает null, если анализа не хватает.
 */
export function rateMove({ fen, uci, color, before, after, prior = null, recapture = false, reply = null }) {
  const chance = (share) => (color === 'w' ? share : 1 - share);
  const listed = before.lines.find((l) => l.uci === uci);
  if (!listed && after == null) return null;
  const best = chance(before.share);
  const got = chance(listed ? listed.share : after);
  const loss = best - got;
  const top = uci === before.lines[0].uci;
  const second = before.lines[1] ? chance(before.lines[1].share) : null;

  if ((top || loss <= 0.02) && second !== null) {
    if (got >= BRILLIANT.sure && second < BRILLIANT.open && (isSacrifice(fen, uci) || leavesHanging(fen, uci))) return 'brilliant';
    if (top && best - second >= 0.15 && !recapture) return 'great';
  }
  if (top || loss <= 0) return 'best';
  if (loss <= 0.02) return 'excellent';
  // Хитрый ход: не лучший (хороший или неточный), но ставит соперника перед задачей — жертва или новая угроза,
  // а лучший ход движка ничем таким не грозит. Размены, отступления и решённые позиции (там потеря фигуры
  // почти не меняет шансы) не в счёт. Если лучший ответ — просто забрать ходившую фигуру, это подарок, а не ловушка.
  const taken = reply && reply.slice(2, 4) === uci.slice(2, 4);
  if (loss <= 0.1 && best > 0.15 && best < 0.85 && !taken && !recapture && !retreats(fen, uci) && setsProblem(fen, uci) && !setsProblem(fen, before.lines[0].uci)) return 'tricky';
  if (loss <= 0.05) return 'good';
  if (loss <= 0.1) return 'inaccuracy';
  // Шанс упущен, но позиция ещё не хуже: это не зевок, а пропущенная возможность.
  if (got >= 0.4) {
    if (best >= 0.85 && got < 0.7) return 'missedWin';
    if (prior === 'unknown') return null;
    if (prior !== null && best - chance(prior) > 0.1) return 'miss';
  }
  if (loss <= 0.2) return 'mistake';
  return 'blunder';
}

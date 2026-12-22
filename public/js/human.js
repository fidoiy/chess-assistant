// Как бот выбирает ход: не лучший ход движка, а тот, что сыграл бы человек этого уровня. Без экрана и без движка.
import { inBook } from './book.js';
import { Chess } from './chess.js';

/**
 * count и depth — сколько ходов и как глубоко считает движок; sight — на сколько полуходов видит сам игрок.
 * tau — обычная неточность (чем больше, тем чаще ход слабее лучшего), slip — как часто просматривает ответ соперника,
 * habit — насколько тянет к естественным ходам, book — к знакомым дебютам, mate — как часто замечает мат в один ход.
 */
export const PLAYERS = {
  easy: { count: 24, depth: 8, sight: 1, tau: 0.04, slip: 0.16, habit: 1, book: 2, mate: 0.85 },
  medium: { count: 16, depth: 10, sight: 3, tau: 0.024, slip: 0.2, habit: 0.7, book: 2.5, mate: 0.95 },
  hard: { count: 10, depth: 12, sight: 4, tau: 0.016, slip: 0.16, habit: 0.4, book: 2.5, mate: 1 },
};

/** Как сегодня играется: у одного и того же человека партии бывают удачнее и слабее. */
export const newForm = (rnd = Math.random) => 0.75 + 0.5 * rnd();

/**
 * Характер на одну партию, всё от −1 до 1: attack — тянет ли к шахам и вперёд, trade — любит ли размены, pawns — любит ли
 * двигать пешки. period и phase — как внимание то собирается, то рассеивается по ходу партии (в полуходах).
 */
export function newStyle(rnd = Math.random) {
  const taste = () => rnd() * 2 - 1;
  return { attack: taste(), trade: taste(), pawns: taste(), period: 24 + 24 * rnd(), phase: 2 * Math.PI * rnd() };
}
const PLAIN = { attack: 0, trade: 0, pawns: 0 };

/**
 * Во сколько раз сейчас легче ошибиться, чем обычно. Внимание плавает, после потери играют нервно, в выигранной
 * позиции расслабляются, в длинной партии устают, без времени торопятся. now и scores — оценка сейчас и перед
 * прошлыми ходами в сотых пешки, в пользу бота; left — сколько у него на часах, мс (null — часов нет).
 */
export function strain({ style = PLAIN, now = 0, scores = [], ply = 0, left = null }) {
  let k = style.period ? 1 + 0.3 * Math.sin((2 * Math.PI * ply) / style.period + style.phase) : 1;
  const before = scores.slice(-2);
  if (before.length && Math.abs(now) < 600 && Math.max(...before) - now > 120) k *= 1.35;
  else if (now > 500) k *= 1.2;
  if (ply > 80) k *= 1.1;
  if (left !== null && left < 30_000) k *= left < 10_000 ? 1.7 : 1.35;
  return Math.min(k, 2.2);
}

/** Шансы по оценке (в пользу того, кто ходит). Шкала положе обычной: и в выигранной позиции человек бережёт фигуры. */
function chances({ type, value }) {
  if (type === 'mate') return value > 0 ? 1 - Math.min(value, 20) * 0.002 : Math.min(-value, 20) * 0.002;
  return 0.05 + 0.9 / (1 + Math.exp(-0.0028 * value));
}

/** Мат дальше, чем видит игрок, для него просто выигранная или проигранная позиция, но короткий мат всё же лучше. */
function felt(line, sight) {
  if (line.type !== 'mate' || 2 * Math.abs(line.value) - 1 <= sight + 2) return chances(line);
  const far = 0.06 - Math.min(Math.abs(line.value), 20) * 0.001;
  return line.value > 0 ? 0.9 + far : 0.1 - far;
}

/** Просмотрев ответ соперника, ошибаются заметно сильнее обычного. */
const SLIP = 4;

const WORTH = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const rank = (sq, color) => (color === 'w' ? +sq[1] : 9 - sq[1]);

/** Насколько ход бросается в глаза: взятия, шахи и развитие видят сразу, отступления и ходы с краю — реже. */
function appeal(m, last, opening, style, own) {
  const forward = rank(m.to, m.color) - rank(m.from, m.color);
  const home = rank(m.from, m.color) === 1;
  let a = 0;
  if (m.captured) a += last?.san.includes('x') && last.to === m.to ? 1.6 : WORTH[m.captured] >= WORTH[m.piece] ? 1 : 0.4;
  if (m.san.includes('+')) a += 0.5;
  if (m.isKingsideCastle() || m.isQueensideCastle()) a += 1.4;
  if (forward < 0 && !m.captured) a -= 0.5;
  a += 0.4 * style.attack * ((m.san.includes('+') ? 1 : 0) + Math.sign(forward));
  if (m.captured && WORTH[m.captured] === WORTH[m.piece]) a += 0.6 * style.trade;
  if (m.piece === 'p') a += 0.4 * style.pawns;
  // Туда и обратно без причины не ходят.
  if (own && !m.captured && m.from === own.to && m.to === own.from) a -= 1.5;
  if (opening) {
    if (own && !m.captured && m.from === own.to && m.piece !== 'p') a -= 0.6; // второй раз той же фигурой
    if ((m.piece === 'n' || m.piece === 'b') && home) a += 0.7;
    if (m.piece === 'n' && 'ah'.includes(m.to[0])) a -= 0.8;
    if (m.piece === 'p') a += 'de'.includes(m.to[0]) ? 0.5 : 'agh'.includes(m.to[0]) ? -0.4 : 0;
    if (m.piece === 'k' && !m.san.startsWith('O')) a -= 1.2;
    if (m.piece === 'r' && !m.captured) a -= 0.5;
  }
  return a;
}

/**
 * Ход бота. deep — ходы, посчитанные движком до конца, от лучшего к худшему; seen — они же на глубине, которую видит
 * игрок (null — движок её не отдал). last — прошлый ход соперника, own — прошлый ход бота, ply — сколько сделано
 * полуходов, form — newForm(), style — newStyle(), scores и left — как в strain().
 */
export function humanMove({ fen, deep, seen, level, form = 1, style = PLAIN, last = null, own = null, ply = 0, scores = [], left = null, rnd = Math.random }) {
  const p = PLAYERS[level];
  const chess = new Chess(fen);
  const legal = new Map(chess.moves({ verbose: true }).map((m) => [m.lan, m]));
  const mates = deep.filter((l) => l.type === 'mate' && l.value === 1);
  if (mates.length && rnd() < p.mate) return mates[Math.floor(rnd() * mates.length)].pv[0];
  const [top] = deep;
  const now = top.type === 'mate' ? Math.sign(top.value) * 10_000 : top.value;
  const loose = form * strain({ style, now, scores, ply, left });
  // Чем больше на доске взятий, тем легче что-то просмотреть; очевидный ответ на взятие не путают.
  const tension = Math.min(1.6, 0.6 + 0.15 * [...legal.values()].filter((m) => m.captured).length);
  const slipped = !!seen && rnd() < p.slip * loose * tension;
  const all = slipped ? seen : deep;
  // Сюда доходят, только если мата в один ход нет или его не заметили.
  const blind = all.filter((l) => !(l.type === 'mate' && l.value === 1));
  const lines = blind.length ? blind : all;
  // Расставленный эндшпиль тоже начинается с нулевого полухода, но это не дебют.
  const opening = ply < 24 && fen.split(' ')[0].replace(/[^a-z]/gi, '').length >= 24;
  const best = Math.max(...lines.map((l) => felt(l, p.sight)));
  const weights = lines.map((l) => {
    const m = legal.get(l.pv[0]);
    if (!m) return 0;
    const book = ply < 16 && inBook(m.after) ? p.book : 0;
    return Math.exp((felt(l, p.sight) - best) / (p.tau * loose * (slipped ? SLIP : 1)) + p.habit * appeal(m, last, opening, style, own) + book);
  });
  let r = rnd() * weights.reduce((a, b) => a + b, 0);
  const i = weights.findIndex((w) => (r -= w) < 0);
  return lines[i < 0 ? 0 : i].pv[0];
}

/**
 * Сколько бот думает над ходом, мс. Ответ на взятие, дебют и единственный ход — быстро, запутанная позиция — дольше.
 * left — сколько у него на часах; null — часов нет.
 */
export function thinkTime({ deep, last, ply, left = null, rnd = Math.random }) {
  const best = chances(deep[0]);
  const rivals = deep.filter((l) => best - chances(l) < 0.05).length;
  let ms = 600 + 250 * Math.min(rivals, 5) * rnd() + 500 * rnd();
  if (deep.length === 1 || ply < 8 || last?.san.includes('x')) ms *= 0.7;
  else if (rnd() < 0.12) ms += 1200; // иногда задумывается
  if (left !== null) ms = Math.min(ms, left / 40);
  return Math.max(500, Math.round(ms));
}

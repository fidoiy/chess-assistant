import test from 'node:test';
import assert from 'node:assert/strict';
import { humanMove, newForm, newStyle, PLAYERS, strain, thinkTime } from '../public/js/human.js';
import { LEVELS } from '../public/js/bot.js';
import { LineCollector } from '../public/js/uci.js';
import { START_FEN } from '../public/js/position.js';

/** Случайность, которая повторяется от запуска к запуску. */
const dice = (seed) => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const cp = (uci, value) => ({ type: 'cp', value, pv: [uci] });
const mate = (uci, value) => ({ type: 'mate', value, pv: [uci] });
const many = (n, options) => { const rnd = dice(7); return Array.from({ length: n }, () => humanMove({ rnd, ...options })); };
const part = (moves, uci) => moves.filter((m) => m === uci).length / moves.length;

const OPENING = [cp('e2e4', 30), cp('d2d4', 28), cp('g1f3', 25), cp('c2c4', 20), cp('h2h4', -40), cp('g2g4', -110)];

test('бот: у каждого уровня есть своя игра', () => assert.deepEqual(Object.keys(PLAYERS), Object.keys(LEVELS)));

test('бот: дебюты разные, странные первые ходы редки', () => {
  for (const level of Object.keys(PLAYERS)) {
    const got = many(400, { fen: START_FEN, deep: OPENING, seen: null, level });
    assert.ok(new Set(got).size >= 3, level);
    assert.ok(part(got, 'h2h4') + part(got, 'g2g4') < 0.03, level);
  }
});

test('бот: чем выше уровень, тем реже слабый ход', () => {
  const deep = [cp('a2a3', 60), cp('b2b3', 20), cp('h2h3', -30), cp('g2g3', -90)];
  const fen = '4k3/pppppppp/8/8/8/8/PPPPPPPP/4K3 w - - 0 30';
  const best = Object.keys(PLAYERS).map((level) => part(many(1500, { fen, deep, seen: null, level, ply: 58 }), 'a2a3'));
  assert.ok(best[0] < best[1] && best[1] < best[2], best.join());
  assert.ok(best[0] > 0.3 && best[2] < 1, best.join());
});

test('бот: иногда просматривает ответ соперника, на Easy чаще', () => {
  // Взятие пешки выглядит хорошо, но теряет ферзя
  const fen = '4k3/2p5/3p4/8/8/8/3Q4/4K3 w - - 0 30';
  const deep = [cp('d2e3', 700), cp('d2d6', -100)], seen = [cp('d2d6', 900), cp('d2e3', 700)];
  const [easy, medium, hard] = Object.keys(PLAYERS).map((level) => part(many(3000, { fen, deep, seen, level, ply: 58 }), 'd2d6'));
  assert.ok(easy > 0.03 && medium > 0.03 && hard < medium, [easy, medium, hard].join());
  assert.ok(Math.max(easy, medium) < 0.3, [easy, medium].join());
});

test('бот: мат в один ход Hard не пропускает, Easy — изредка', () => {
  const fen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 30';
  const deep = [mate('d1d8', 1), cp('d1d7', 500), cp('g1f1', 450)];
  assert.equal(part(many(300, { fen, deep, seen: null, level: 'hard', ply: 58 }), 'd1d8'), 1);
  const easy = part(many(1000, { fen, deep, seen: null, level: 'easy', ply: 58 }), 'd1d8');
  assert.ok(easy > 0.85 && easy < 1, String(easy));
});

test('бот: в расставленном эндшпиле король ходит свободно', () => {
  const got = many(400, { fen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', deep: [cp('e1d2', 200), cp('e2e4', 200)], seen: null, level: 'medium' });
  assert.ok(part(got, 'e1d2') > 0.35, String(part(got, 'e1d2')));
});

test('бот: единственный ход и превращение', () => {
  assert.equal(humanMove({ fen: '7k/P7/8/8/8/8/8/K7 w - - 0 1', deep: [cp('a7a8q', 900)], seen: null, level: 'easy', ply: 80 }), 'a7a8q');
});

test('бот: думает по-разному, но не дольше, чем позволяют часы', () => {
  const rnd = dice(3);
  const time = (o) => Array.from({ length: 300 }, () => thinkTime({ deep: OPENING, last: null, ply: 30, rnd, ...o }));
  const calm = time({});
  assert.ok(Math.min(...calm) >= 500 && Math.max(...calm) <= 3600);
  assert.ok(new Set(calm).size > 100);
  assert.ok(Math.max(...time({ left: 15_000 })) <= 500);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  assert.ok(mean(time({ last: { san: 'exd5', to: 'd5' } })) < mean(calm)); // на взятие отвечают быстрее
  for (let i = 0; i < 50; i++) { const f = newForm(); assert.ok(f >= 0.75 && f <= 1.25); }
});

test('движок: ходы на нужной глубине — только досчитанные', () => {
  const all = new LineCollector(2);
  const info = (depth, rank, uci) => ({ depth, rank, type: 'cp', value: 0, pv: [uci] });
  all.add(info(1, 1, 'e2e4')); all.add(info(1, 2, 'd2d4')); all.add(info(2, 1, 'e2e4'));
  assert.deepEqual(all.at(1).map((l) => l.pv[0]), ['e2e4', 'd2d4']);
  assert.equal(all.at(2), null);
  assert.equal(all.at(5), null);
});

test('бот: характер меняет выбор, но не силу хода', () => {
  // Равный размен слонов или спокойный ход
  const fen = '4k3/pppppppp/8/4b3/3B4/8/PPPPPPPP/4K3 w - - 0 30';
  const deep = [cp('d4e5', 20), cp('e1d1', 20), cp('d4c3', -600)];
  const trades = (trade) => many(500, { fen, deep, seen: null, level: 'easy', ply: 58, style: { attack: 0, trade, pawns: 0 } });
  assert.ok(part(trades(1), 'd4e5') > part(trades(-1), 'd4e5') + 0.05);
  assert.ok(part(trades(-1), 'd4c3') < 0.01);
  const rnd = dice(5);
  for (let i = 0; i < 50; i++) for (const k of ['attack', 'trade', 'pawns']) assert.ok(Math.abs(newStyle(rnd)[k]) <= 1);
});

test('бот: не ходит туда и обратно без причины', () => {
  const fen = '4k3/pppp4/8/8/8/5N2/PPPP4/4K3 w - - 0 30';
  const o = { fen, deep: [cp('f3g1', 20), cp('f3d4', 20), cp('f3h4', 20)], seen: null, ply: 58 };
  for (const level of Object.keys(PLAYERS)) {
    assert.ok(part(many(500, { ...o, level, own: { from: 'g1', to: 'f3' } }), 'f3g1') < part(many(500, { ...o, level }), 'f3g1') - 0.05, level);
  }
  // Если возвращаться нужно, он возвращается
  assert.ok(part(many(500, { ...o, level: 'hard', deep: [cp('f3g1', 300), cp('f3d4', 0)], own: { from: 'g1', to: 'f3' } }), 'f3g1') > 0.95);
});

test('бот: внимание плавает, без времени и после потери ошибок больше', () => {
  assert.equal(strain({}), 1);
  assert.ok(strain({ left: 5_000 }) > strain({ left: 20_000 }) && strain({ left: 20_000 }) > strain({ left: 60_000 }));
  assert.ok(strain({ now: -200, scores: [50, 30] }) > 1);
  assert.equal(strain({ now: 40, scores: [50, 30] }), 1);
  const style = newStyle(dice(9));
  const wave = Array.from({ length: 80 }, (_, ply) => strain({ style, ply }));
  assert.ok(Math.min(...wave) < 0.75 && Math.max(...wave) > 1.25 && Math.max(...wave) <= 2.2);
});

test('бот: дальний мат видит только сильный игрок', () => {
  const fen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 30';
  const deep = [mate('d1d7', 3), cp('d1d6', 900)];
  const [easy, , hard] = Object.keys(PLAYERS).map((level) => part(many(500, { fen, deep, seen: null, level, ply: 58 }), 'd1d7'));
  assert.ok(easy < 0.85 && hard > easy, [easy, hard].join());
});

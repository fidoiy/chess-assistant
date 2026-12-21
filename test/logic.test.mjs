import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { buildFen, checkFen, parseBoard, START_FEN } from '../public/js/position.js';
import { Game, lineToSan } from '../public/js/game.js';
import { formatScore, LineCollector, parseInfo, whiteScore } from '../public/js/uci.js';

test('расстановка и FEN взаимно обратимы', () => {
  const pieces = parseBoard(START_FEN.split(' ')[0]);
  assert.equal(Object.keys(pieces).length, 32);
  assert.equal(buildFen({ pieces, turn: 'w', castling: 'KQkq' }), START_FEN);
});

test('невозможные позиции отклоняются с объяснением', () => {
  const err = (fen) => checkFen(fen).error;
  assert.match(err('8/8/8/8/8/8/8/4K3 w - - 0 1'), /Add a black king/);
  assert.match(err('4k3/8/8/8/8/8/8/3KK3 w - - 0 1'), /more than one white king/);
  assert.match(err('P3k3/8/8/8/8/8/8/4K3 w - - 0 1'), /Pawns/);
  assert.match(err('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1'), /Black is in check/);
  assert.match(err('4k3/8/8/3Kk3/8/8/8/8 w - - 0 1'), /black king/);
  assert.match(err('8/8/8/3Kk3/8/8/8/8 w - - 0 1'), /in check|black king/);
  assert.match(err('ерунда'), /FEN/);
  assert.match(err('9/8/8/8/8/8/8/8 w'), /FEN/);
});

test('короткий FEN дополняется, лишняя рокировка убирается', () => {
  assert.equal(checkFen('4k3/8/8/8/8/8/8/4K2R b KQkq').fen, '4k3/8/8/8/8/8/8/4K2R b K - 0 1');
});

test('ходы, отмена, возврат и новая ветка', () => {
  const g = new Game();
  assert.ok(g.play('e2e4') && g.play('e7e5') && g.play('g1f3'));
  assert.equal(g.play('a1a5'), false);
  assert.deepEqual(g.moves.map((m) => m.san), ['e4', 'e5', 'Nf3']);
  g.goTo(1);
  assert.equal(g.turn, 'b');
  assert.ok(g.play('e7e5'));
  assert.ok(g.canRedo, 'тот же ход не стирает продолжение');
  g.goTo(1);
  g.play('c7c5');
  assert.deepEqual(g.uciMoves, ['e2e4', 'c7c5']);
  assert.equal(g.canRedo, false);
  const copy = g.serialize();
  assert.equal(new Game(copy.start, copy.moves, copy.cursor).fen, g.fen);
});

test('мат, пат, превращение, рокировка, взятие на проходе', () => {
  assert.equal(new Game(START_FEN, ['f2f3', 'e7e5', 'g2g4', 'd8h4']).status().title, 'Checkmate');
  assert.equal(new Game('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').status().title, 'Stalemate');
  const p = new Game('7k/P7/8/8/8/8/8/K7 w - - 0 1');
  assert.ok(p.play('a7a8n'));
  assert.equal(p.moves[0].san, 'a8=N');
  const c = new Game('4k3/8/8/8/8/8/8/4K2R w K - 0 1');
  c.play('e1g1');
  assert.equal(c.moves[0].san, 'O-O');
  const ep = new Game(START_FEN, ['e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6']);
  assert.equal(ep.moves[4].san, 'exd6');
});

test('оценка всегда с точки зрения белых', () => {
  const i = parseInfo('info depth 12 seldepth 18 multipv 1 score cp 35 nodes 1 nps 1 time 1 pv e7e5 g1f3');
  assert.equal(formatScore(whiteScore(i, 'b')), '−0.35');
  assert.equal(formatScore(whiteScore(i, 'w')), '+0.35');
  assert.equal(formatScore({ type: 'mate', value: 3 }), '+M3');
  assert.equal(parseInfo('info depth 12 multipv 1 score cp 35 upperbound nodes 1 pv e7e5'), null);
});

test('незаконченная итерация не смешивается с полной', () => {
  const c = new LineCollector(3);
  const add = (depth, rank, mv) => c.add({ depth, rank, pv: [mv] });
  add(10, 1, 'a'); add(10, 2, 'b'); add(10, 3, 'c'); add(11, 1, 'b');
  assert.deepEqual(c.best.map((l) => l.pv[0]), ['a', 'b', 'c']);
});

// Настоящий Stockfish, тот же файл, что и в браузере.
function ask(fen, count) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [new URL('../public/vendor/stockfish-19-lite-single.js', import.meta.url).pathname.replace(/^\/(\w:)/, '$1').replaceAll('%20', ' ')]);
    const col = new LineCollector(count);
    let buf = '';
    const t = setTimeout(() => { p.kill(); reject(new Error('timeout')); }, 30000);
    p.stdout.on('data', (d) => {
      buf += d;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const l of lines) {
        if (l === 'uciok') p.stdin.write(`setoption name MultiPV value ${count}\nposition fen ${fen}\ngo movetime 700\n`);
        const i = parseInfo(l);
        if (i) col.add(i);
        if (l.startsWith('bestmove')) { clearTimeout(t); p.kill(); resolve(col.best); }
      }
    });
    p.stdin.write('uci\n');
  });
}

const positions = {
  'начало': START_FEN,
  'миттельшпиль': 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 0 1',
  'эндшпиль, ход чёрных': '8/5k2/3p4/1p1Pp2p/pP2Pp1P/P4P1K/8/8 b - - 0 1',
  'много ферзей': '7k/8/8/8/QQQ5/8/8/4K3 w - - 0 1',
};
for (const [name, fen] of Object.entries(positions)) {
  test(`Stockfish даёт три разных легальных хода: ${name}`, async () => {
    const ok = checkFen(fen).fen;
    assert.ok(ok);
    const lines = await ask(ok, 3);
    assert.equal(lines.length, 3);
    assert.equal(new Set(lines.map((l) => l.pv[0])).size, 3);
    for (const l of lines) assert.equal(lineToSan(ok, l.pv, 1).length, 1);
  });
}
test('Stockfish находит мат в один ход', async () => {
  const fen = positions['миттельшпиль'];
  const [best] = await ask(fen, 3);
  assert.equal(lineToSan(fen, best.pv, 1)[0].san, 'Qxf7#');
});

test('качество хода: от лучшего до грубой ошибки', async () => {
  const { isSacrifice, rateMove } = await import('../public/js/rating.js');
  const before = { share: 0.55, lines: [{ uci: 'e2e4', share: 0.55 }, { uci: 'd2d4', share: 0.54 }, { uci: 'g1f3', share: 0.51 }] };
  const rate = (uci, after) => rateMove({ fen: START_FEN, uci, color: 'w', before, after });
  assert.equal(rate('e2e4'), 'best');
  assert.equal(rate('d2d4'), 'excellent');
  assert.equal(rate('g1f3'), 'good');
  assert.equal(rate('h2h4', 0.47), 'inaccuracy');
  assert.equal(rate('g2g4', 0.4), 'mistake');
  assert.equal(rate('f2f3', 0.2), 'blunder');
  assert.equal(rate('a2a3'), null, 'без анализа позиции после хода оценки нет');

  // У чёрных шансы считаются наоборот; единственный хороший ход — «!».
  const black = { share: 0.3, lines: [{ uci: 'e7e5', share: 0.3 }, { uci: 'c7c5', share: 0.6 }] };
  const fen = new Game(START_FEN, ['e2e4']).fen;
  assert.equal(rateMove({ fen, uci: 'e7e5', color: 'b', before: black }), 'great');
  assert.equal(rateMove({ fen, uci: 'c7c5', color: 'b', before: black }), 'blunder');

  // Жертва слона на h7 и обычный размен
  const greek = 'rnbq1rk1/pppn1ppp/4p3/3pP3/1b1P4/2NB1N2/PPP2PPP/R1BQK2R w KQ - 0 1';
  assert.equal(isSacrifice(greek, 'd3h7'), true);
  assert.equal(isSacrifice(START_FEN, 'g1f3'), false);
});

test('шах: король и все нападающие фигуры', () => {
  assert.equal(new Game().check, null);
  assert.deepEqual(new Game('4k3/8/8/8/8/8/8/4RK2 b - - 0 1').check, { king: 'e8', attackers: ['e1'] });
  const double = new Game('4k3/8/3N4/8/8/8/8/4RK2 b - - 0 1').check;
  assert.deepEqual([...double.attackers].sort(), ['d6', 'e1']);
});

test('книга дебютов и единственный ход оцениваются без движка', async () => {
  const { quickRating } = await import('../public/js/rating.js');
  assert.equal(quickRating(START_FEN, 'e2e4'), 'book');
  assert.equal(quickRating(START_FEN, 'a2a4'), null);
  assert.equal(quickRating(new Game(START_FEN, ['e2e4', 'c7c5']).fen, 'g1f3'), 'book');
  assert.equal(quickRating('k7/8/8/8/8/8/6q1/7K w - - 0 1', 'h1g2'), 'forced');
});

test('упущенная победа и упущенный шанс отличаются от зевка', async () => {
  const { rateMove } = await import('../public/js/rating.js');
  const rate = (best, after, prior) => rateMove({
    fen: START_FEN, uci: 'h2h4', color: 'w', after, prior, before: { share: best, lines: [{ uci: 'e2e4', share: best }] },
  });
  assert.equal(rate(0.95, 0.55), 'missedWin');
  assert.equal(rate(0.95, 0.1), 'blunder');
  assert.equal(rate(0.7, 0.5, 0.5), 'miss', 'соперник ошибся, а мы не воспользовались');
  assert.equal(rate(0.7, 0.55, 0.69), 'mistake');
  assert.equal(rate(0.7, 0.5, 'unknown'), null);
});

test('позиции партии известны без её повторного проигрывания', () => {
  const uci = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5'];
  const g = new Game(START_FEN, uci);
  for (let cursor = uci.length; cursor >= 0; cursor--) {
    g.goTo(cursor);
    for (let n = 0; n <= cursor; n++) assert.equal(g.fenAt(n), new Game(START_FEN, uci.slice(0, n)).fen);
    assert.equal(g.legalCount, g.chess.moves().length);
    assert.equal(g.keyAt(cursor), `${START_FEN}|${uci.slice(0, cursor).join(' ')}`);
  }
  // Посчитанное о позиции не переживает ход.
  assert.equal(g.status().over, false);
  for (const m of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) g.play(m);
  assert.equal(g.status().title, 'Checkmate');
  assert.equal(g.check.king, 'e1');
  assert.equal(g.legal('e1').length, 0);
  g.goTo(3);
  assert.equal(g.check, null);
});

test('страница загружает все модули сразу', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  for (const f of readdirSync(new URL('../public/js/', import.meta.url))) assert.ok(html.includes(`<link rel="modulepreload" href="js/${f}">`), f);
});

test('бот: тренер называет ход сильнее и хвалит за лучший', async () => {
  const { coach } = await import('../public/js/bot.js');
  const move = { san: 'g4', uci: 'g2g4', fen: START_FEN, rating: 'mistake' };
  const before = { lines: [{ uci: 'e2e4' }] };
  assert.deepEqual(coach(move, before), { title: 'g4 is a mistake', text: 'e4 was stronger. Go back a move to try again.' });
  assert.equal(coach(move, before, false).text, 'e4 was stronger.'); // на часах ход не вернуть
  assert.equal(coach({ ...move, san: 'e4', uci: 'e2e4', rating: 'best' }, before).title, 'e4 is the best move');
  assert.equal(coach({ ...move, rating: null }, before).text, 'Checking your move…');
  assert.equal(coach(null).title, 'Make your move');
});

test('бот: когда соглашается на ничью, предлагает её и сдаётся', async () => {
  const { botWish, judgeDraw } = await import('../public/js/bot.js');
  assert.equal(judgeDraw({ share: 0.5, plies: 4, men: 32 }).yes, false); // рано
  assert.equal(judgeDraw({ share: 0.1, plies: 4, men: 32 }).yes, true); // проигрывает
  assert.equal(judgeDraw({ share: 0.5, plies: 40, men: 24 }).yes, true); // равная
  assert.equal(judgeDraw({ share: 0.8, plies: 40, men: 24 }).yes, false); // выигрывает
  assert.equal(judgeDraw({ share: 0.5, plies: 0, men: 6 }).yes, true); // расставленный эндшпиль
  const lost = [-200, -1200, -1500, -10000];
  assert.equal(botWish({ scores: lost, level: 'hard', plies: 40 }), 'resign');
  assert.equal(botWish({ scores: lost, level: 'medium', plies: 40 }), 'resign');
  assert.equal(botWish({ scores: lost, level: 'easy', plies: 40 }), null);
  assert.equal(botWish({ scores: [-697, -605, -593], level: 'medium', plies: 40 }), null);
  assert.equal(botWish({ scores: [-690, -700, -690], level: 'hard', plies: 40 }), null); // без ферзя ещё играет
  assert.equal(botWish({ scores: [-745, -684, -729], level: 'medium', plies: 40 }), 'resign'); // без ферзя и ладьи
  const flat = [0, 10, -10, 5, 0, 0];
  assert.equal(botWish({ scores: flat, level: 'easy', plies: 60 }), 'draw');
  assert.equal(botWish({ scores: flat, level: 'easy', plies: 30 }), null);
});

test('блестящий ход: жертва другой фигуры, но не потеря и не возврат лишнего', async () => {
  const { leavesHanging, rateMove } = await import('../public/js/rating.js');
  const fischer = 'r3r1k1/pp3pbp/1qp3p1/2B5/2BP2b1/Q1n2N2/P4PPP/3R1K1R b - - 3 17';
  assert.equal(leavesHanging(fischer, 'g4e6'), true); // ферзь b6 остаётся под боем
  assert.equal(leavesHanging(fischer, 'b6a5'), false);
  // Чёрные возвращают лишнюю фигуру: обычный дебютный ход.
  assert.equal(leavesHanging('r1b1kb1r/ppp2ppp/2n5/3q4/3pn3/2N2N2/PPP2PPP/R1BQR1K1 b kq - 1 8', 'd5a5'), false);
  // Вилка: короля уводят, ладью не спасти.
  assert.equal(leavesHanging('4k3/8/8/8/8/8/2n5/R3K3 w - - 0 1', 'e1d2'), false);
  const rate = (got, second) => rateMove({ fen: fischer, uci: 'g4e6', color: 'b', before: { share: 1 - got, lines: [{ uci: 'g4e6', share: 1 - got }, { uci: 'b6a5', share: 1 - second }] } });
  assert.equal(rate(0.8, 0.5), 'brilliant');
  assert.notEqual(rate(0.4, 0.2), 'brilliant'); // после хода игрок хуже
  assert.notEqual(rate(0.99, 0.96), 'brilliant'); // победа и так обеспечена
});

test('хитрый ход: новая угроза или жертва, хотя движок предпочёл тихий ход', async () => {
  const { rateMove, setsProblem, RATINGS } = await import('../public/js/rating.js');
  const fen = '4k3/8/r3r3/8/8/3N4/8/7K w - - 0 1';
  assert.equal(setsProblem(fen, 'd3c5'), true); // конь бьёт сразу две ладьи
  assert.equal(setsProblem(fen, 'h1g1'), false);
  assert.equal(setsProblem('r3k3/8/8/8/8/8/4B3/4K3 w - - 0 1', 'e2f3'), false); // нападение на одну ладью — обычный ход
  const rate = (uci, loss) => rateMove({ fen, uci, color: 'w', before: { share: 0.7, lines: [{ uci: 'h1g1', share: 0.7 }, { uci, share: 0.7 - loss }] } });
  assert.equal(rate('d3c5', 0.04), 'tricky');
  assert.equal(rate('d3c5', 0.09), 'tricky'); // и неточность может быть хитрой
  assert.equal(rate('d3c5', 0.15), 'mistake'); // слишком дорого
  assert.equal(rate('d3f4', 0.04), 'good'); // ничем не грозит
  assert.equal(RATINGS.tricky.label, 'Tricky');
  // Ладья уходит из-под удара — это бегство, а не хитрость, даже если открывает угрозу.
  const fled = 'r1b1kbnr/pppp1Npp/8/8/2BnP3/8/PPPP1PqP/RNBQK2R w KQkq - 0 6';
  assert.equal(rateMove({ fen: fled, uci: 'h1f1', color: 'w', before: { share: 0.3, lines: [{ uci: 'd2d3', share: 0.3 }, { uci: 'h1f1', share: 0.26 }] } }), 'good');
  // Лучший ход и сам грозит — тогда хитрости нет.
  assert.equal(rateMove({ fen, uci: 'd3c5', color: 'w', before: { share: 0.7, lines: [{ uci: 'd3c5', share: 0.7 }, { uci: 'h1g1', share: 0.6 }] } }), 'best');
  // Вилку пешкой снимает простое взятие этой пешки (из партии на Lichess: 7...fxe4 8.Bxe4).
  assert.equal(setsProblem('rnb1kb1r/ppp1q1pp/3p4/5p2/4P3/3B1Q2/PPP2PPP/RNB1K1NR b KQkq - 2 7', 'f5e4'), false);
  // Партия уже решена: отданный слон почти не меняет шансы, но хитрости в этом нет (13...Be2 14.Nxe2).
  const lost = 'r3kbnr/pp6/2p2p2/6pp/2B1P1b1/2NNB3/PPP3PP/R4RK1 b kq - 0 13';
  assert.equal(setsProblem(lost, 'g4e2'), true);
  assert.notEqual(rateMove({ fen: lost, uci: 'g4e2', color: 'b', before: { share: 0.88, lines: [{ uci: 'h5h4', share: 0.88 }, { uci: 'g4e2', share: 0.91 }] } }), 'tricky');
  // Лучший ответ — забрать фигуру: это подарок, а не ловушка, даже если позиция не решена.
  const even = { share: 0.6, lines: [{ uci: 'h5h4', share: 0.6 }, { uci: 'g4e2', share: 0.64 }] };
  assert.equal(rateMove({ fen: lost, uci: 'g4e2', color: 'b', before: even, reply: 'h1h2' }), 'tricky');
  assert.equal(rateMove({ fen: lost, uci: 'g4e2', color: 'b', before: even, reply: 'c3e2' }), 'good');
});

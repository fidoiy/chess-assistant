import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { fromLichess, fromPgn, lichessId, loadGame, readInput } from '../public/js/import.js';
import { START_FEN } from '../public/js/position.js';
import { accuracy, Review } from '../public/js/review.js';
import { soundOf } from '../public/js/sound.js';

const PGN = '[White "Anna"]\n[Black "Boris"]\n[Result "0-1"]\n\n1. f3 {[%clk 0:03:00]} e5 2. g4 Qh4# 0-1';
const line = (value, pv, type = 'cp') => ({ depth: 14, type, value, pv: pv.split(' ') });

test('загрузка: ссылки Lichess', () => {
  assert.equal(lichessId('https://lichess.org/q7ZvsdUF'), 'q7ZvsdUF');
  assert.equal(lichessId(' lichess.org/q7ZvsdUF/black#12 '), 'q7ZvsdUF');
  assert.equal(lichessId('https://lichess.org/q7ZvsdUFabcd'), 'q7ZvsdUF');
  for (const bad of ['https://lichess.org/analysis', 'https://lichess.org/training', 'https://example.com/q7ZvsdUF', PGN]) assert.equal(lichessId(bad), null);
});

test('загрузка: PGN с часами и с заданной позиции', () => {
  const g = fromPgn(PGN);
  assert.deepEqual(g.moves, ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
  assert.deepEqual([g.white, g.black, g.result], ['Anna', 'Boris', '0–1']);
  const mid = fromPgn('[SetUp "1"]\n[FEN "4k3/4P3/8/8/8/8/8/4K2R w K - 0 1"]\n[Result "1-0"]\n\n1. O-O Kxe7 1-0');
  assert.deepEqual(mid.moves, ['e1g1', 'e8e7']);
  assert.match(mid.start, /^4k3\/4P3/);
});

test('загрузка: незавершённые партии и варианты не разбираются', () => {
  assert.throws(() => fromPgn('[Result "*"]\n\n1. e4 e5 *'), /not finished/);
  assert.throws(() => fromPgn('[White "A"]\n\n1. e4 e5 2. Nf3'), /not finished/);
  assert.throws(() => fromPgn('ерунда'), /Could not read/);
  assert.throws(() => fromPgn('[Variant "Atomic"]\n[Result "1-0"]\n\n1. e4 e5 1-0'), /variants/);
  assert.throws(() => fromLichess({ status: 'started', variant: 'standard', moves: 'e4' }), /not finished/);
});

test('загрузка: ответы Lichess', async () => {
  const game = { status: 'resign', variant: 'standard', winner: 'white', moves: 'e4 e5 Nf3', players: { white: { user: { name: 'Anna' } }, black: { aiLevel: 3 } } };
  const g = await loadGame('https://lichess.org/q7ZvsdUF', async (url) => {
    assert.match(url, /^https:\/\/lichess\.org\/game\/export\/q7ZvsdUF\?/);
    return { ok: true, status: 200, json: async () => game };
  });
  assert.deepEqual([g.moves.length, g.white, g.black, g.result], [3, 'Anna', 'Stockfish level 3', '1–0']);
  await assert.rejects(loadGame('lichess.org/q7ZvsdUF', async () => ({ status: 404 })), /no public game/);
  await assert.rejects(loadGame('lichess.org/q7ZvsdUF', async () => { throw new TypeError(); }), /connection/);
  await assert.rejects(loadGame('https://www.chess.com/game/live/1'), /PGN/);
});

test('загрузка: формат определяется сам', async () => {
  const moves = (t) => readInput(t).moves.join(' ');
  assert.equal(readInput('  \n'), null);
  for (const t of ['e4 e5 Nf3', '1.e4 e5 2.Nf3', '1. e4 e5 2. ♘f3', 'e2e4 e7e5 g1f3', '1. e4 (1. d4 d5) e5 $1 {x} 2. Nf3']) assert.equal(moves(t), 'e2e4 e7e5 g1f3', t);
  assert.match(moves('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. 0-0'), /e1g1$/);
  assert.match(moves('1. d4 d5 2. Nc3 Nc6 3. Bf4 Bf5 4. Qd2 Qd7 5. 0-0-0 0-0-0'), /e1c1 e8c8$/);
  const fen = '4k3/8/8/8/8/8/8/4K2R w K - 0 1';
  for (const t of [fen, `https://www.chess.com/analysis?fen=${encodeURIComponent(fen)}`, `https://lichess.org/analysis/${fen.replaceAll(' ', '_')}`, `https://lichess.org/editor/${fen.replaceAll(' ', '_')}?color=white`]) assert.equal(readInput(t).fen, fen, t);
  assert.equal(readInput('[Event "1"]\n[White "Anna"]\n[Result "1-0"]\n\n1. e4 1-0\n\n[Event "2"]\n[White "Boris"]\n[Result "0-1"]\n\n1. d4 0-1').white, 'Anna');
  assert.match(readInput('https://lichess.org/embed/game/q7ZvsdUF?theme=auto').load, /q7ZvsdUF/);
  for (const t of ['Смотри: https://lichess.org/q7ZvsdUF.', '<https://lichess.org/q7ZvsdUF>', 'Anna vs Boris\nlichess.org/q7ZvsdUF']) assert.match(readInput(t).load, /export\/q7ZvsdUF\?/, t);
  assert.equal(moves('[Site "https://lichess.org/q7ZvsdUF"]\n[Result "1-0"]\n\n1. e4 1-0'), 'e2e4', 'ссылка в заголовке PGN — не ссылка');
  assert.equal(readInput('https://lichess.org/study/abcdefgh/ijklmnop').load, 'https://lichess.org/api/study/abcdefgh/ijklmnop.pgn');
  for (const [t, e] of [['https://example.com/x', /no game to open/], ['https://www.chess.com/game/live/1', /Share/], ['e2e4 e7e4', /e7e4 is not possible/], ['привет', /Could not read/], ['8/8/8/8/8/8/8/4K3 w - - 0 1', /black king/]]) assert.throws(() => readInput(t), e, t);
  assert.equal(moves('1. e4 { [%eval 0.2] } { Inaccuracy. } { [%clk 0:01] } e5 2. Nf3'), 'e2e4 e7e5 g1f3', 'несколько комментариев подряд');
  assert.equal(moves('[Event "The \\"Traxler\\" Gambit"]\n[Result "1-0"]\n\n1. e4 e5 1-0'), 'e2e4 e7e5', 'кавычки в заголовке');
  assert.throws(() => readInput('[Variant "Crazyhouse"]\n[Result "1-0"]\n\n1. e4 P@e6 1-0'), /variants/);
  assert.throws(() => readInput('[White "A"]\n[Result "1-0"]\n\n1-0'), /no moves/);
  const study = await loadGame('lichess.org/study/abcdefgh', async () => ({ ok: true, status: 200, text: async () => '[Event "Глава"]\n[Result "*"]\n\n1. e4 e5 *' }));
  assert.equal(study.moves.length, 2, 'глава студии — разбор, результат не нужен');
});

test('разбор: зевок под мат, счёт ходов и пояснения', () => {
  const r = new Review(fromPgn(PGN));
  assert.deepEqual([r.missing, r.done, r.spots.length], [0, 1, 5]); // мат движку не нужен
  r.remember(0, [line(30, 'e2e4 e7e5'), line(28, 'd2d4')]);
  r.remember(1, [line(90, 'e7e5'), line(80, 'd7d5')]);   // ход чёрных: плюс — в их пользу
  r.remember(2, [line(-80, 'b1c3 d7d5'), line(-95, 'e2e4')]);
  assert.equal(r.accuracy, undefined);
  r.remember(3, [line(1, 'd8h4', 'mate'), line(90, 'd7d5')]);
  assert.equal(r.missing, -1);
  assert.equal(r.moves[2].rating, 'blunder');
  assert.equal(r.counts().blunder.w, 1);
  assert.ok(r.accuracy.w < r.accuracy.b);
  assert.equal(r.comment(3).title, 'g4 is a blunder');
  assert.equal(r.comment(3).text, 'Nc3 was stronger. Now Black has mate in 1, starting with Qh4#.');
  assert.equal(r.comment(4).text, 'Checkmate. Black wins.');
  assert.equal(r.scoreText(4), '0–1');
  assert.equal(r.headline(), 'Checkmate. Black wins. The biggest swing was 2. g4.');
  // Части партии: все ходы — в дебюте; у белых зевок, у чёрных всё точно. Эндшпиля не было.
  const phases = r.phases();
  assert.equal(phases.opening.b.grade, 'best');
  assert.ok(['inaccuracy', 'mistake', 'blunder'].includes(phases.opening.w.grade), phases.opening.w.grade);
  assert.ok(phases.opening.w.rating < phases.opening.b.rating);
  assert.deepEqual(phases.endgame, { w: null, b: null });
  const elo = r.gameRating();
  assert.ok(elo.w < elo.b && elo.w % 50 === 0, JSON.stringify(elo));
});

test('разбор: оценка хода и проценты в пояснении из одного подсчёта', () => {
  const r = new Review({ start: START_FEN, moves: ['a2a4'] });
  r.remember(0, [line(40, 'e2e4'), line(30, 'a2a4')]); // бегло второй вариант казался почти равным
  r.remember(1, [line(250, 'd7d5')]);                  // а на деле он плох
  assert.notEqual(r.moves[0].rating, 'excellent');
  assert.match(r.comment(1).text, /White’s win chance fell from 54% to 28%/);
});

test('точность: без ошибок 100, зевок снижает только свою сторону', () => {
  const calm = accuracy(Array(21).fill(0.5));
  assert.deepEqual([calm.w, calm.b], [100, 100]);
  const shares = Array(21).fill(0.5).fill(0.1, 11);
  const bad = accuracy(shares);
  assert.ok(bad.w < 90 && bad.w > 20);
  assert.equal(bad.b, 100);
  assert.equal(accuracy(shares, 'b').w, 100, 'партия началась с хода чёрных');
  assert.deepEqual(accuracy([0.5, 0.5]), { w: 100, b: null });
});

test('звуки: у каждого события свой, файлы короткие и не перегружены', async () => {
  assert.deepEqual(['e4', 'exd5', 'O-O', 'O-O-O', 'Bxf7+', 'O-O+', 'Qh4#'].map((s) => soundOf(s)),
    ['move', 'capture', 'castle', 'castle', 'check', 'check', 'win']);
  assert.equal(soundOf('Qh4#', true, false), 'lose');
  assert.equal(soundOf('Kb6', true), 'draw');
  const dir = new URL('../public/sounds/', import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.wav'));
  assert.deepEqual(files.sort(), ['capture.wav', 'castle.wav', 'check.wav', 'draw.wav', 'end.wav', 'flag.wav', 'lose.wav', 'lowtime.wav', 'move.wav', 'resign.wav', 'win.wav']);
  for (const f of files) {
    const data = await readFile(new URL(f, dir));
    const samples = Array.from({ length: (data.length - 44) / 2 }, (_, i) => data.readInt16LE(44 + i * 2) / 32768);
    const peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(peak > 0.4 && peak < 0.9, f);
    assert.ok(samples.length < 44100 * 1.3 && Math.abs(samples.at(-1)) < 0.001, f);
  }
});

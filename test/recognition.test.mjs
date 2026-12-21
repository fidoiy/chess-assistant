import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Chess } from '../public/js/chess.js';
import { parseBoard } from '../public/js/position.js';
import { build } from '../tools/build-extension.mjs';
import '../extension/recognition/routes.js';

test('синхронизация: страницы анализа, студии и компьютер имеют режим analysis', () => {
  const mode = globalThis.ChessRecognitionMode;
  for (const url of ['https://lichess.org/analysis', 'https://lichess.org/analysis/standard/x', 'https://lichess.org/study/abc/def',
    'https://www.chess.com/analysis?tab=analysis', 'https://chess.com/analysis/game/live/1', 'https://www.chess.com/play/computer',
    'https://www.chess.com/game/computer/1']) assert.equal(mode(url), 'analysis', url);
});

test('синхронизация: страницы живых партий имеют отдельный режим live, а не analysis', () => {
  const mode = globalThis.ChessRecognitionMode;
  for (const url of ['https://lichess.org/AbCdEfGh', 'https://lichess.org/AbCdEfGhIjKl', 'https://lichess.org/AbCdEfGh/black',
    'https://www.chess.com/game/live/1', 'https://www.chess.com/game/1', 'https://www.chess.com/play/online',
    'https://www.chess.com/live/game/1']) assert.equal(mode(url), 'live', url);
});

test('синхронизация: неподдерживаемые страницы и посторонние домены отклоняются', () => {
  const mode = globalThis.ChessRecognitionMode;
  for (const url of ['https://lichess.org/', 'https://lichess.org/tv', 'https://lichess.org/training', 'https://lichess.org/practice',
    'https://www.chess.com/game/daily/1', 'http://lichess.org/analysis', 'https://example.com/analysis',
    'https://lichess.org.evil.com/analysis', '', undefined]) assert.equal(mode(url), null, String(url));
});

test('синхронизация: позиция по фигурам, записи ходов и FEN', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'chess-'));
  try {
    await build(dir);
    await writeFile(join(dir, 'package.json'), '{"type":"module"}');
    const { reconcile } = await import(pathToFileURL(join(dir, 'recognition/state.js')));
    const pieces = (c) => parseBoard(c.fen().split(' ')[0]);
    for (const [fen, moves] of [[undefined, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'O-O']], [undefined, ['e4', 'a6', 'e5', 'd5', 'exd6']],
      ['4k3/P7/8/8/8/8/8/4K3 w - - 0 1', ['a8=Q+']]]) {
      const c = new Chess(fen);
      const history = [];
      for (const san of moves) {
        const before = c.fen();
        history.push(c.move(san).san);
        assert.equal(reconcile(before, pieces(c)).fen, c.fen());
        if (!fen) assert.equal(reconcile(null, pieces(c), history).fen, c.fen());
      }
      assert.equal(reconcile(null, pieces(c), [], c.fen()).fen, c.fen());
    }
    const c = new Chess();
    c.move('e4');
    assert.equal(reconcile(null, pieces(c)).fen, undefined); // чей ход, неизвестно: не выдумываем
    // Доска на canvas (chess.com с анимацией фигур): позиция только по записи, с учётом выбранного хода.
    const game = new Chess();
    for (const san of ['e4', 'e5', 'Nf3']) game.move(san);
    const drawn = reconcile(null, null, ['e4', 'e5', 'Nf3']);
    assert.equal(drawn.fen, game.fen());
    assert.deepEqual(drawn.line, ['e2e4', 'e7e5', 'g1f3']);
    const back = reconcile(null, null, ['e4', 'e5', 'Nf3'], null, 1);
    assert.deepEqual([back.fen, back.moves], [c.fen(), ['e2e4']]);
    assert.equal(reconcile(null, null, []).fen, new Chess().fen());
    assert.equal(reconcile(null, null, ['e4', 'Ke7??x']).fen, undefined);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('новая партия: отличается от шагов по старой и от доски в лобби', async () => {
  const dir = await build(join(await mkdtemp(join(tmpdir(), 'chess-ext-')), 'extension'));
  try {
    const { isBotGame, isNewGame, isNextMove, isOtherGame } = await import(pathToFileURL(join(dir, 'recognition/state.js')));
    const { START_FEN } = await import('../public/js/position.js');
    const now = (path, session, total, start = START_FEN) => ({ url: `https://www.chess.com${path}`, start, session, total });
    const old = { session: 1, total: 60 };
    assert.equal(isNewGame(now('/game/2', 2, 0), old), true); // открылась новая партия
    assert.equal(isNewGame(now('/game/1', 1, 0), old), true); // реванш на той же странице
    assert.equal(isNewGame(now('/game/1', 1, 60), old), false); // шаг назад по старой
    assert.equal(isNewGame(now('/game/7', 2, 45), old), false); // архивная партия
    assert.equal(isNewGame(now('/play/online', 2, 0), old), false); // лобби
    assert.equal(isNewGame(now('/play/computer', 2, 1), { session: 2, total: 0 }), true); // первый ход
    assert.equal(isNewGame(now('/game/1', 1, 2), { session: 1, total: 1 }), false); // разбор открыли уже во время партии
    assert.equal(isNewGame(now('/analysis', 2, 1), old), false);
    // Другая партия, начало которой пропустили
    const known = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4'];
    assert.equal(isOtherGame(['d2d4', 'd7d5', 'c2c4'], known), true); // другие ходы
    assert.equal(isOtherGame(known.slice(0, 2), known), true); // то же начало, запись стала короче
    assert.equal(isOtherGame(known.slice(0, 3), known), false); // возврат хода
    assert.equal(isOtherGame([...known, 'f8c5'], known), false); // продолжение
    assert.equal(isOtherGame([], known), false);
    assert.equal(isOtherGame(known, []), false);
    // В ней сделан ход: партия идёт
    assert.equal(isNextMove([...known, 'f8c5'], known), true);
    assert.equal(isNextMove(known, known), false);
    assert.equal(isNextMove(known.slice(0, 3), known), false); // возврат хода
    assert.equal(isNextMove(['d2d4', ...known], known), false);
    assert.equal(isNextMove(known, []), false);
    assert.equal(isNextMove(undefined, known), false);
    // Партия с компьютером: Chess.com — по адресу, Lichess — по имени соперника
    assert.equal(isBotGame('https://www.chess.com/play/computer', false), true);
    assert.equal(isBotGame('https://www.chess.com/game/computer/2', false), true);
    assert.equal(isBotGame('https://www.chess.com/game/live/1', false), false);
    assert.equal(isBotGame('https://lichess.org/abcdefgh', true), true);
    assert.equal(isBotGame('https://lichess.org/abcdefgh', false), false);
  } finally { await rm(join(dir, '..'), { recursive: true, force: true }); }
});

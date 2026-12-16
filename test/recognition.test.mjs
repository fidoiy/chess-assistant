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

test('синхронизация: анализ, студии и компьютер, но не партии с людьми', () => {
  const mode = globalThis.ChessRecognitionMode;
  for (const url of ['https://lichess.org/analysis', 'https://lichess.org/analysis/standard/x', 'https://lichess.org/study/abc/def',
    'https://www.chess.com/analysis?tab=analysis', 'https://chess.com/analysis/game/live/1', 'https://www.chess.com/play/computer']) assert.equal(mode(url), 'analysis', url);
  for (const url of ['https://lichess.org/', 'https://lichess.org/AbCdEfGh', 'https://lichess.org/AbCdEfGhIjKl', 'https://lichess.org/tv',
    'https://www.chess.com/game/live/1', 'https://www.chess.com/game/1', 'https://www.chess.com/play/online', 'https://www.chess.com/game/daily/1',
    'https://example.com/analysis', 'https://lichess.org.evil.com/analysis', '', undefined]) assert.equal(mode(url), null, String(url));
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
  } finally { await rm(dir, { recursive: true, force: true }); }
});

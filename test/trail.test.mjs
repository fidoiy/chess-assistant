import test from 'node:test';
import assert from 'node:assert/strict';
import { dotOwner } from '../public/js/trail.js';

// Пешка e2: ход 2 — на e4 (точки a–e), ход 3 — на e3 (точки a–c), общий участок a–c.
const long = new Set(['a', 'b', 'c', 'd', 'e']);
const short = new Set(['a', 'b', 'c']);

test('общий участок с коротким ходом — цвета короткого хода', () => {
  const sets = [null, long, short];
  for (let n = 0; n < 4; n++) assert.equal(dotOwner(sets, [1, 2], n), 2);
});

test('линии просто пересекаются — цвета чередуются', () => {
  const sets = [new Set(['a', 'x']), new Set(['a', 'y'])];
  assert.deepEqual([0, 1, 2, 3].map((n) => dotOwner(sets, [0, 1], n)), [0, 1, 0, 1]);
});

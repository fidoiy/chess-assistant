import test from 'node:test';
import assert from 'node:assert/strict';
import { hintBand, pickHints } from '../public/js/level.js';

// Ходы от лучшего к худшему; score — оценка для белых в сотых пешки, ходят белые.
const line = (uci, cp) => ({ uci, score: { type: 'cp', value: cp } });
const LINES = [line('e2e4', 40), line('d2d4', 35), line('g1f3', 30), line('c2c4', 20), line('b1c3', 0), line('a2a3', -40), line('f2f3', -120), line('g2g4', -400)];

test('уровень подсказок: соперник +100…250', () => {
  assert.deepEqual(hintBand(1200), [1300, 1450]);
  assert.deepEqual(hintBand(400), [500, 650]);
  assert.equal(hintBand(null), null);
  assert.equal(hintBand(0), null);
});

test('подсказки — не больше трёх, от сильной к слабой, без зевков', () => {
  for (let seed = 0; seed < 50; seed++) {
    const got = pickHints(LINES, 'w', [550, 700], `pos${seed}`);
    assert.ok(got.length >= 1 && got.length <= 3);
    const order = got.map((l) => LINES.indexOf(l));
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
    assert.ok(!got.some((l) => l.uci === 'g2g4' || l.uci === 'f2f3'), 'зевок в подсказках');
  }
});

test('одна и та же позиция — те же подсказки', () => {
  assert.deepEqual(pickHints(LINES, 'w', [1350, 1500], 'x'), pickHints(LINES, 'w', [1350, 1500], 'x'));
});

test('слабее уровень — чаще подсказки не три лучших хода движка', () => {
  const top = (band) => Array.from({ length: 300 }, (_, i) => pickHints(LINES, 'w', band, `p${i}`))
    .filter((got) => got.map((l) => l.uci).join() === 'e2e4,d2d4,g1f3').length;
  assert.ok(top([550, 700]) < top([1850, 2000]));
});

test('за чёрных потеря считается с их стороны', () => {
  // Ходят чёрные: для них лучший ход — с самой низкой оценкой для белых.
  const black = [line('e7e5', -30), line('d7d5', -25), line('h7h5', 300)];
  for (let seed = 0; seed < 30; seed++) assert.ok(!pickHints(black, 'b', [1350, 1500], `b${seed}`).some((l) => l.uci === 'h7h5'));
});

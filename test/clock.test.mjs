import test from 'node:test';
import assert from 'node:assert/strict';
import { canMate, Clock, CONTROLS, formatClock, LOW } from '../public/js/clock.js';

test('часы: идёт время того, чей ход; после хода — прибавка и очередь соперника', () => {
  const c = new Clock('3+2');
  assert.equal(c.running, false);
  assert.equal(c.remaining('w', 0), 180_000);
  c.run('w', 1000);
  assert.equal(c.remaining('w', 11_000), 170_000);
  assert.equal(c.remaining('b', 11_000), 180_000); // у соперника время стоит
  c.press(11_000);
  assert.equal(c.turn, 'b');
  assert.equal(c.remaining('w', 50_000), 172_000); // 170 с + 2 с прибавки, дальше не тикает
  assert.equal(c.remaining('b', 15_000), 176_000);
  c.press(15_000);
  assert.equal(c.remaining('b', 99_000), 178_000);
});

test('часы без прибавки и остановка', () => {
  const c = new Clock(5);
  c.run('w', 0);
  c.press(4000);
  assert.equal(c.remaining('w', 4000), CONTROLS[5].base - 4000);
  c.stop(6000);
  assert.equal(c.running, false);
  assert.equal(c.remaining('b', 60_000), CONTROLS[5].base - 2000); // стоящие часы не тикают
  c.run('b', 60_000);
  assert.equal(c.remaining('b', 61_000), CONTROLS[5].base - 3000);
});

test('флаг: у кого кончилось время; кончившемуся прибавка не положена', () => {
  const c = new Clock('3+2', { left: { w: 1500, b: 90_000 }, turn: 'w' });
  c.run('w', 0);
  assert.equal(c.flag(1000), null);
  assert.equal(c.flag(1500), 'w');
  assert.equal(c.remaining('w', 9000), 0);
  c.press(9000);
  assert.equal(c.remaining('w', 9000), 0);
});

test('часы сохраняются и восстанавливаются стоящими', () => {
  const c = new Clock(10);
  c.run('w', 0);
  const saved = JSON.parse(JSON.stringify(c.snapshot(30_000)));
  const back = new Clock(10, saved);
  assert.equal(back.running, false);
  assert.equal(back.remaining('w', 1e9), 570_000);
  assert.equal(back.turn, 'w');
  assert.equal(new Clock(10, { left: { w: 'x' } }).remaining('w', 0), 600_000); // повреждённые данные — с начала
});

test('формат времени: минуты, а под конец десятые', () => {
  assert.equal(formatClock(180_000), '3:00');
  assert.equal(formatClock(61_999), '1:01');
  assert.equal(formatClock(LOW), '0:20');
  assert.equal(formatClock(LOW - 1), '0:19.9');
  assert.equal(formatClock(14_350), '0:14.3');
  assert.equal(formatClock(450), '0:00.4');
  assert.equal(formatClock(0), '0:00');
  assert.equal(formatClock(-5), '0:00');
});

test('флаг при нехватке материала у соперника — ничья', () => {
  assert.equal(canMate({ e1: 'wK', e8: 'bK', a7: 'bP' }, 'w'), false); // голый король
  assert.equal(canMate({ e1: 'wK', c1: 'wB', e8: 'bK' }, 'w'), false); // слон против голого короля
  assert.equal(canMate({ e1: 'wK', b1: 'wN', e8: 'bK', a7: 'bP' }, 'w'), true); // есть чем закрыться
  assert.equal(canMate({ e1: 'wK', a2: 'wP', e8: 'bK' }, 'w'), true);
  assert.equal(canMate({ e1: 'wK', b1: 'wN', g1: 'wN', e8: 'bK' }, 'w'), true);
  assert.equal(canMate({ e1: 'wK', e8: 'bK', d8: 'bQ' }, 'b'), true);
});

test('первый ход, пока часы стоят, прибавки не даёт', () => {
  const c = new Clock('3+2');
  c.press(5000);
  assert.equal(c.remaining('w', 5000), 180_000);
  assert.equal(c.turn, 'b');
  assert.equal(c.running, false);
});

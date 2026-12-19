/* Шахматные часы для партии с ботом. Время — в миллисекундах; now — performance.now(). */

/** Контроль времени: base — на всю партию, inc — прибавка за каждый сделанный ход. */
export const CONTROLS = {
  '3+2': { base: 180_000, inc: 2_000 },
  5: { base: 300_000, inc: 0 },
  10: { base: 600_000, inc: 0 },
};
/** Меньше этого — часы красные и показывают десятые. */
export const LOW = 20_000;

export class Clock {
  /** saved — { left: { w, b }, turn } из toJSON: после перезагрузки часы стоят, пока их не запустят. */
  constructor(control, saved = null) {
    const { base, inc } = CONTROLS[control];
    this.control = control;
    this.inc = inc;
    const ok = (v) => Number.isFinite(v) && v >= 0;
    this.left = ok(saved?.left?.w) && ok(saved?.left?.b) ? { w: saved.left.w, b: saved.left.b } : { w: base, b: base };
    this.turn = saved?.turn === 'b' ? 'b' : 'w';
    this.since = null; // когда пошло время стороны turn; null — часы стоят
  }

  get running() { return this.since !== null; }

  /** Сколько осталось у стороны прямо сейчас. */
  remaining(color, now) {
    const spent = this.running && color === this.turn ? now - this.since : 0;
    return Math.max(0, this.left[color] - spent);
  }

  /** Пустить время стороны color (если шло время другой — остановить его). */
  run(color, now) {
    if (this.running && this.turn === color) return;
    this.stop(now);
    this.turn = color;
    this.since = now;
  }

  stop(now) {
    if (!this.running) return;
    this.left[this.turn] = this.remaining(this.turn, now);
    this.since = null;
  }

  /** Сторона turn сделала ход: её время останавливается, она получает прибавку, пошло время соперника. */
  press(now) {
    const mover = this.turn;
    const was = this.running;
    this.stop(now);
    if (was && this.left[mover] > 0) this.left[mover] += this.inc; // первый ход, пока часы стоят, — без прибавки
    this.turn = mover === 'w' ? 'b' : 'w';
    if (was) this.since = now;
  }

  /** У кого кончилось время; null — ни у кого. */
  flag(now) {
    for (const c of ['w', 'b']) if (this.remaining(c, now) <= 0) return c;
    return null;
  }

  toJSON() { return { left: { ...this.left }, turn: this.turn }; }
  /** Состояние на момент now — для сохранения идущих часов. */
  snapshot(now) { return { left: { w: this.remaining('w', now), b: this.remaining('b', now) }, turn: this.turn }; }
}

/** 3:00, 0:45, а меньше 20 секунд — с десятыми: 0:14.3. */
export function formatClock(ms) {
  if (ms <= 0) return '0:00';
  if (ms < LOW) {
    const tenths = Math.floor(ms / 100);
    return `0:${String(Math.floor(tenths / 10)).padStart(2, '0')}.${tenths % 10}`;
  }
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Может ли сторона winner поставить мат хоть как-то (иначе флаг соперника — ничья).
    pieces — { e1: 'wK', … }. Голый король не матует; король с одной лёгкой фигурой — только если у соперника есть чем закрыться. */
export function canMate(pieces, winner) {
  const own = Object.values(pieces).filter((p) => p[0] === winner && p[1] !== 'K').map((p) => p[1]);
  if (!own.length) return false;
  if (own.length > 1 || !['B', 'N'].includes(own[0])) return true;
  return Object.values(pieces).some((p) => p[0] !== winner && p[1] !== 'K');
}

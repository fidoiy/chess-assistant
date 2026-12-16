// Партия: начальная позиция + список ходов + указатель текущего хода.
import { Chess } from './chess.js';
import { START_FEN } from './position.js';

export const splitUci = (uci) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

export class Game {
  constructor(start = START_FEN, uciMoves = [], cursor = uciMoves.length) {
    this.start = start;
    this.moves = []; // { uci, san, from, to, color, fen — позиция до хода, path — все ходы по этот включительно }
    this.cursor = 0;
    this.known = {}; // посчитанное о текущей позиции: правила на доске проверяются много раз за одну отрисовку
    this.chess = new Chess(start);
    for (const uci of uciMoves) if (!this.play(uci)) break;
    this.goTo(Math.min(cursor, this.moves.length));
  }

  get fen() { return this.chess.fen(); }
  get turn() { return this.chess.turn(); }
  get last() { return this.moves[this.cursor - 1] || null; }
  get canUndo() { return this.cursor > 0; }
  get canRedo() { return this.cursor < this.moves.length; }
  /** Ходы от начальной позиции до текущей: движок видит повторения. */
  get uciMoves() { return this.moves.slice(0, this.cursor).map((m) => m.uci); }

  /** Позиция после первых n ходов, без проигрывания партии заново. */
  fenAt(n) { return n === this.cursor ? this.fen : this.moves[n].fen; }
  /** Ключ этой же позиции вместе с ходами, которые к ней привели. */
  keyAt(n) { return `${this.start}|${n ? this.moves[n - 1].path : ''}`; }

  once(name, count) {
    if (!(name in this.known)) this.known[name] = count();
    return this.known[name];
  }

  /** Шах: клетка короля и клетки нападающих на него фигур; null — шаха нет. */
  get check() { return this.once('check', () => this.findCheck()); }

  findCheck() {
    const c = this.chess;
    if (!c.isCheck()) return null;
    const [king] = c.findPiece({ type: 'k', color: c.turn() });
    return { king, attackers: c.attackers(king, c.turn() === 'w' ? 'b' : 'w') };
  }

  legal(from) {
    return this.once(`legal ${from}`, () => this.chess.moves({ verbose: true, square: from }));
  }
  /** Сколько всего ходов. Считать намного дешевле, чем описывать каждый. */
  get legalCount() { return this.once('count', () => this.chess.perft(1)); }

  /** Делает ход; ходы после указателя отбрасываются. false — ход невозможен. */
  play(uci) {
    let m;
    try { m = this.chess.move(splitUci(uci)); } catch { return false; }
    this.known = {};
    const step = m.from + m.to + (m.promotion || '');
    const path = this.cursor ? `${this.moves[this.cursor - 1].path} ${step}` : step;
    const next = { uci: step, san: m.san, from: m.from, to: m.to, color: m.color, fen: m.before, path };
    // Совпал с уже записанным ходом — просто идём вперёд по партии.
    if (this.moves[this.cursor]?.uci !== next.uci) {
      this.moves.length = this.cursor;
      this.moves.push(next);
    }
    this.cursor++;
    return true;
  }

  goTo(n) {
    const target = Math.max(0, Math.min(n, this.moves.length));
    if (target !== this.cursor) this.known = {};
    while (this.cursor > target) { this.chess.undo(); this.cursor--; }
    while (this.cursor < target) this.chess.move(splitUci(this.moves[this.cursor++].uci));
  }

  /** Состояние: over — ходов больше нет, note — партия формально ничейная. */
  status() { return this.once('status', () => this.findStatus()); }

  findStatus() {
    const c = this.chess;
    if (c.isCheckmate()) return { over: true, title: 'Checkmate', note: c.turn() === 'w' ? 'Black wins' : 'White wins' };
    if (c.isStalemate()) return { over: true, title: 'Stalemate', note: 'Draw: no legal moves' };
    if (c.isInsufficientMaterial()) return { over: true, title: 'Draw', note: 'Not enough pieces to checkmate' };
    if (c.isThreefoldRepetition()) return { over: false, note: 'Threefold repetition: a draw can be claimed' };
    if (c.isDrawByFiftyMoves()) return { over: false, note: 'Fifty-move rule: a draw can be claimed' };
    return { over: false, note: '' };
  }

  serialize() {
    return { start: this.start, moves: this.moves.map((m) => m.uci), cursor: this.cursor };
  }
}

/** Вариант движка (UCI) -> SAN с номерами ходов. */
export function lineToSan(fen, pv, limit = 5) {
  const c = new Chess(fen);
  const out = [];
  for (const uci of pv.slice(0, limit)) {
    const n = c.moveNumber();
    const white = c.turn() === 'w';
    let m;
    try { m = c.move(splitUci(uci)); } catch { break; }
    out.push({ san: m.san, num: white ? `${n}.` : out.length ? '' : `${n}…` });
  }
  return out;
}

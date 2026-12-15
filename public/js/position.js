// Работа с позицией в редакторе: расстановка <-> FEN, проверка корректности.
import { Chess } from './chess.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const FILES = 'abcdefgh';

/** 'wK' / 'bP' -> символ FEN */
const toChar = (code) => (code[0] === 'w' ? code[1] : code[1].toLowerCase());
const toCode = (ch) => (ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase();

/** Первое поле FEN -> { e1: 'wK', ... } */
export function parseBoard(boardField) {
  const pieces = {};
  boardField.split('/').forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) f += Number(ch);
      else pieces[FILES[f++] + (8 - r)] = toCode(ch);
    }
  });
  return pieces;
}

export function boardField(pieces) {
  const rows = [];
  for (let rank = 8; rank >= 1; rank--) {
    let row = '';
    let empty = 0;
    for (const file of FILES) {
      const code = pieces[file + rank];
      if (!code) { empty++; continue; }
      if (empty) row += empty;
      empty = 0;
      row += toChar(code);
    }
    rows.push(row + (empty || ''));
  }
  return rows.join('/');
}

const CASTLING = { K: ['e1', 'wK', 'h1', 'wR'], Q: ['e1', 'wK', 'a1', 'wR'], k: ['e8', 'bK', 'h8', 'bR'], q: ['e8', 'bK', 'a8', 'bR'] };

/** Рокировка возможна, только если король и ладья стоят на исходных полях. */
export function castlingPossible(pieces, right) {
  const [ks, k, rs, r] = CASTLING[right];
  return pieces[ks] === k && pieces[rs] === r;
}

export function cleanCastling(pieces, castling) {
  return [...'KQkq'].filter((c) => castling.includes(c) && castlingPossible(pieces, c)).join('') || '-';
}

export function buildFen({ pieces, turn, castling }) {
  return `${boardField(pieces)} ${turn} ${cleanCastling(pieces, castling)} - 0 1`;
}

/** Возвращает { fen } либо { error } с понятным объяснением. */
export function checkFen(input) {
  const f = input.trim().split(/\s+/);
  const bad = { error: 'This is not a valid FEN. Check the string.' };
  const rows = (f[0] || '').split('/');
  if (rows.length !== 8) return bad;
  for (const row of rows) {
    if (!/^[1-8kqrbnpKQRBNP]+$/.test(row)) return bad;
    if ([...row].reduce((n, c) => n + (Number(c) || 1), 0) !== 8) return bad;
  }
  const turn = f[1] || 'w';
  if (turn !== 'w' && turn !== 'b') return bad;

  const pieces = parseBoard(f[0]);
  const list = Object.entries(pieces);
  const count = (code) => list.filter(([, p]) => p === code).length;
  for (const [c, whose] of [['w', 'white'], ['b', 'black']]) {
    const kings = count(c + 'K');
    if (kings === 0) return { error: `Add a ${whose} king.` };
    if (kings > 1) return { error: `There is more than one ${whose} king.` };
  }
  if (list.some(([sq, p]) => p[1] === 'P' && /[18]/.test(sq[1]))) {
    return { error: 'Pawns cannot stand on the first or last rank.' };
  }
  for (const [c, whose] of [['w', 'White'], ['b', 'Black']]) {
    if (count(c + 'P') > 8) return { error: `${whose} has more than eight pawns.` };
    if (list.filter(([, p]) => p[0] === c).length > 16) return { error: `${whose} has more than sixteen pieces.` };
  }

  const castling = cleanCastling(pieces, f[2] || '-');
  const num = (v, min) => (/^\d+$/.test(v || '') ? Math.max(min, Number(v)) : min);
  const tail = `${num(f[4], 0)} ${num(f[5], 1)}`;
  const make = (t, ep) => new Chess(`${f[0]} ${t} ${castling} ${ep} ${tail}`);
  try {
    if (make(turn === 'w' ? 'b' : 'w', '-').isCheck()) {
      return {
        error: turn === 'w'
          ? 'Black is in check, but it is White’s turn. Change the side to move or the position.'
          : 'White is in check, but it is Black’s turn. Change the side to move or the position.',
      };
    }
    let chess;
    try { chess = make(turn, f[3] || '-'); } catch { chess = make(turn, '-'); }
    return { fen: chess.fen() };
  } catch {
    return bad;
  }
}

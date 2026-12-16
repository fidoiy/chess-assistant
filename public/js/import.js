// Чтение партии из чего угодно: ссылка, PGN, FEN или просто список ходов.
import { Chess } from './chess.js';
import { splitUci } from './game.js';
import { checkFen, START_FEN } from './position.js';

const ONGOING = 'This game is not finished yet. Come back when it is over.';
const UNREADABLE = 'Could not read this. Paste a link, a PGN, a FEN or a list of moves.';
const VARIANT = 'Only standard chess is supported, not variants.';
const CHESSCOM = 'Chess.com links can’t be opened here. In the finished game choose Share, then PGN, and paste the text.';
const LINK = 'This link has no game to open. Try a Lichess game or study link, or paste the PGN.';

const uci = (m) => m.from + m.to + (m.promotion || '');
const fail = (text) => { throw new Error(text); };
const known = (v) => (v && v !== '?' ? v : null);

/** lichess.org/q7ZvsdUF, …/q7ZvsdUF/black, …/q7ZvsdUFabcd (ссылка игрока), …/embed/game/q7ZvsdUF -> q7ZvsdUF */
export function lichessId(text) {
  const m = text.trim().match(/^(?:https?:\/\/)?(?:www\.)?lichess\.org\/(?:embed\/(?:game\/)?|game\/export\/)?([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:[/?#.]\S*)?$/);
  return m && !/^(analysis|training|practice|features|learning)$/.test(m[1]) ? m[1] : null;
}

/** Глава студии: lichess.org/study/abcdefgh/ijklmnop. Без главы Lichess отдаёт все, берём первую. */
function studyPath(text) {
  const m = text.trim().match(/^(?:https?:\/\/)?(?:www\.)?lichess\.org\/study\/(?:embed\/)?([A-Za-z0-9]{8})(?:\/([A-Za-z0-9]{8}))?(?:[/?#.]\S*)?$/);
  return m && [m[1], m[2]].filter(Boolean).join('/');
}

/** FEN внутри ссылки на доску анализа любого сайта: ?fen=… или …/analysis/standard/rnbq… */
function fenInLink(link) {
  let text = link;
  try { text = decodeURIComponent(link); } catch { /* одиночный знак % */ }
  const m = text.match(/(?<![a-z0-9])(?:[1-8kqrbnp]+\/){7}[1-8kqrbnp]+(?:[ _+][wb](?:[ _+][-KQkq]+)?(?:[ _+][-a-h1-8]+)?(?:[ _+]\d+){0,2})?/i);
  return m && m[0].replace(/[_+]/g, ' ');
}

const position = (text) => {
  const r = checkFen(text);
  return r.error ? fail(r.error) : { fen: r.fen };
};

export function fromLichess(g) {
  if (g.status === 'created' || g.status === 'started') fail(ONGOING);
  if (!['standard', 'fromPosition'].includes(g.variant)) fail(VARIANT);
  const start = g.initialFen || START_FEN;
  const c = new Chess(start);
  const name = (p) => p?.user?.name || (p?.aiLevel ? `Stockfish level ${p.aiLevel}` : 'Anonymous');
  for (const san of (g.moves || '').split(' ').filter(Boolean)) c.move(san);
  const moves = c.history({ verbose: true }).map(uci);
  if (!moves.length) fail('This game has no moves.');
  const aborted = g.status === 'aborted' || g.status === 'noStart';
  return {
    start, moves, white: name(g.players?.white), black: name(g.players?.black),
    result: g.winner ? (g.winner === 'white' ? '1–0' : '0–1') : aborted ? '' : '½–½',
  };
}

/** study — глава студии: это разбор, а не идущая партия, результата у неё может не быть. */
export function fromPgn(text, { study = false } = {}) {
  // В файле бывает много партий: берём первую.
  const first = text.trim().split(/\n\s*\n(?=\s*\[Event )/)[0];
  const variant = first.match(/^\s*\[Variant "([^"]*)"/m)?.[1];
  if (variant && !/^(standard|chess|from position)$/i.test(variant)) fail(VARIANT);
  // Комментарии не нужны, а два подряд и кавычки \" в заголовке (так пишет Lichess) библиотека не читает.
  const head = first.match(/^(?:\s*\[[^\n]*\]\s*(?:\n|$))*/)[0];
  const pgn = head.replace(/\\"/g, "'") + first.slice(head.length).replace(/\{[^}]*\}/g, ' ');
  const c = new Chess();
  try { c.loadPgn(pgn); } catch { fail(UNREADABLE); }
  const h = c.getHeaders();
  const moves = c.history({ verbose: true });
  if (!moves.length) return h.FEN ? position(h.FEN) : fail(head ? 'This game has no moves.' : UNREADABLE);
  const result = { '1-0': '1–0', '0-1': '0–1', '1/2-1/2': '½–½' }[h.Result] || '';
  // Голый список ходов разбираем как есть, а запись партии с сайта обязана быть завершённой.
  const open = /^\s*\[/.test(pgn) || /\*\s*$/.test(pgn);
  if (!result && open && !study && !c.isGameOver()) fail(ONGOING);
  return { start: moves[0].before, moves: moves.map(uci), white: known(h.White) || 'White', black: known(h.Black) || 'Black', result };
}

/** e2e4 e7e5 g1f3 — запись движков */
function fromUci(text) {
  const c = new Chess();
  for (const m of text.trim().toLowerCase().split(/[\s,]+/)) {
    try { c.move(splitUci(m)); } catch { fail(`The move ${m} is not possible here.`); }
  }
  return { start: START_FEN, moves: c.history({ verbose: true }).map(uci), white: 'White', black: 'Black', result: '' };
}

/** Приводит к обычной записи: фигурки ♘ вместо букв, рокировка нулями, типографские кавычки. */
const tidy = (text) => text.replace(/\r/g, '').replace(/[♔♕♖♗♘♚♛♜♝♞]/g, (s) => 'KQRBNKQRBN'['♔♕♖♗♘♚♛♜♝♞'.indexOf(s)])
  .replace(/[♙♟]/g, '').replace(/\b0-0(-0)?\b/g, (_, long) => (long ? 'O-O-O' : 'O-O')).replace(/[“”]/g, '"').trim();

/** Ссылка внутри сообщения («Посмотри партию: https://…») важнее слов вокруг. Запись партии со ссылкой в заголовке не трогаем. */
function linkIn(text) {
  if (/^\s*\[/.test(text) || /(^|\s)1\.\s*\S/.test(text)) return text;
  const links = text.match(/(?:https?:\/\/)?(?:www\.)?(?:lichess\.org|chess\.com)\/[^\s<>"]+/gi);
  return links ? links[0].replace(/[).,;:!?\]]+$/, '') : text;
}

/**
 * Что вставили. { load } — нужно скачать, { fen } — позиция, { moves… } — партия.
 * null — пусто; непонятный текст — ошибка с объяснением.
 */
export function readInput(raw) {
  const text = linkIn(tidy(raw));
  if (!text) return null;
  if (/^(https?:\/\/|www\.|lichess\.org|chess\.com)\S+$/i.test(text)) {
    const id = lichessId(text);
    if (id) return { load: `https://lichess.org/game/export/${id}?clocks=false&evals=false`, what: 'Lichess game', json: true };
    const study = studyPath(text);
    if (study) return { load: `https://lichess.org/api/study/${study}.pgn`, what: 'Lichess study' };
    const fen = fenInLink(text);
    if (fen) return position(fen);
    return fail(/chess\.com\//i.test(text) ? CHESSCOM : LINK);
  }
  if (/^([1-8kqrbnp]+\/){7}[1-8kqrbnp]+(\s|$)/i.test(text)) return position(text);
  if (/^[a-h][1-8][a-h][1-8][qrbn]?([\s,]+[a-h][1-8][a-h][1-8][qrbn]?)*$/i.test(text)) return fromUci(text);
  return fromPgn(text);
}

/** Партия или позиция; ссылка при этом скачивается. */
export async function loadGame(text, get = (...a) => fetch(...a)) {
  const found = readInput(text) || fail(UNREADABLE);
  if (!found.load) return found;
  let r;
  try {
    r = await get(found.load, found.json && { headers: { Accept: 'application/json' } });
  } catch { fail('Could not reach Lichess. Check your connection.'); }
  if (r.status === 404 || r.status === 403) fail('Lichess has no public game at this link.');
  if (r.status === 429) fail('Lichess asks to slow down. Try again in a minute.');
  if (!r.ok) fail(`Lichess answered with an error (${r.status}).`);
  return found.json ? fromLichess(await r.json()) : fromPgn(tidy(await r.text()), { study: true });
}

import { Board, calm, pieceName, pieceUrl, slideTime } from './board.js';
import { readBook } from './book.js';
import { Engine } from './engine.js';
import { Game, lineToSan } from './game.js';
import { drawMoveList } from './movelist.js';
import { quickRating, ratingIcon, RATINGS, rateMove } from './rating.js';
import { Reviewer } from './reviewer.js';
import { buildFen, castlingPossible, checkFen, cleanCastling, parseBoard, START_FEN } from './position.js';
import { playSound, soundOf } from './sound.js';
import { formatScore, whiteScore, whiteShare } from './uci.js';

const $ = (id) => document.getElementById(id);
const HINTS = 3;
let following = false;
let externalSession = null;
let externalPlacement = null;
let manualState = null;
let analysisEpoch = 0;
const canAnalyze = () => !externalPlacement && !reviewer.on && !edit;
const inExtension = !!globalThis.chrome?.runtime?.id;
// В расширении ходы подсказываем только своей стороне; оценка позиции остаётся всегда.
const canHint = () => canAnalyze() && (!inExtension || game.turn === side);
let deferredSync = null;

/* ---------- Сохранение на этом устройстве ---------- */
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* приватный режим */ } },
};

function loadGame() {
  const s = store.get('game');
  try { if (s) return new Game(checkFen(s.start).fen, s.moves, s.cursor); } catch { /* повреждённые данные */ }
  return new Game();
}

let game = loadGame();
let side = store.get('side') === 'b' ? 'b' : 'w';
let movetime = [1000, 3000, 8000].includes(store.get('time')) ? store.get('time') : 1000;
let selected = null;
let lines = null;    // готовые подсказки для текущей позиции
let edit = null;     // { pieces, turn, castling, tool, initial } в режиме расстановки
let asking = false;  // открыт выбор фигуры для превращения
let previous = null; // партия до нажатия «Restart»
let shown = null;    // подсказки, которые уже появились на экране
const cache = new Map();
const evals = new Map(); // анализ каждой встреченной позиции: по нему оцениваются сделанные ходы
let played = null;       // только что сделанный ход: его оценка появляется с подписью

/* ---------- Доска ---------- */
const canGrab = (sq) => !following && !reviewer?.on && (edit
  ? !!edit.pieces[sq]
  : !asking && board.pieces[sq]?.[0] === game.turn && !game.status().over);

const board = new Board($('board'), {
  grab: canGrab,
  lift: (sq) => { if (!edit) { selected = sq; draw(); } },
  tap: (sq) => { if (!reviewer.on) (edit ? tapEdit : tapPlay)(sq); },
  drop: (from, to, code) => (edit ? dropEdit(from, to, code, to) : dropPlay(from, to)),
});

const engine = new Engine({ onFail: showFailure });
const reviewer = new Reviewer({
  board, setEval,
  onClose: () => {
    if (deferredSync) { const apply = deferredSync; deferredSync = null; apply(); if (!following) { think(); draw(); } }
    else { think(); draw(); }
  },
  onPosition: (fen, view) => {
    // A position explicitly selected in Game Review is a local analysis position.
    deferredSync = null; following = false; externalSession = null; externalPlacement = null; manualState = null;
    previous = game.moves.length ? game : null; // прежнюю партию вернёт Restore
    game = new Game(fen);
    side = view;
    store.set('side', side);
    for (const i of $('side').querySelectorAll('input')) i.checked = i.value === side;
    positionChanged();
    scrollTo({ top: 0 });
  },
});

/* ---------- Игра ---------- */
function tapPlay(sq) {
  if (asking || following) return;
  if (selected && selected !== sq && game.legal(selected).some((m) => m.to === sq)) {
    tryMove(selected, sq);
    return;
  }
  selected = sq !== selected && canGrab(sq) ? sq : null;
  draw();
}

function dropPlay(from, to) {
  if (following) return;
  if (to && game.legal(from).some((m) => m.to === to)) tryMove(from, to, to);
  else { selected = null; draw(); }
}

// dropped — клетка, куда фигуру уже донесли мышью: её не нужно двигать повторно
async function tryMove(from, to, dropped) {
  const options = game.legal(from).filter((m) => m.to === to);
  let promotion = '';
  if (options.some((m) => m.promotion)) {
    asking = true;
    promotion = await board.askPromotion(game.turn);
    asking = false;
    if (!promotion) { selected = null; draw(); return; }
  }
  play(from + to + promotion, dropped);
}

function play(uci, dropped) {
  if (asking || following || !game.play(uci)) return;
  previous = null;
  played = game.last;
  moveSound(dropped);
  positionChanged({ capture: true, dropped });
}

/** Стук в момент, когда фигура встаёт на клетку; донесённая мышью уже стоит. */
function moveSound(dropped) {
  const { san, from, to } = game.last;
  const ride = dropped || calm.matches ? 0 : slideTime(from.charCodeAt(0) - to.charCodeAt(0), from[1] - to[1]);
  playSound(soundOf(san, game.status().over), ride * .8);
}

function jump(n) {
  if (following || edit || asking || n === game.cursor || n < 0 || n > game.moves.length) return;
  const forward = n === game.cursor + 1;
  game.goTo(n);
  if (forward) moveSound();
  positionChanged();
}

function positionChanged(motion) {
  selected = null;
  if (!following) store.set('game', game.serialize());
  rateKnown(); // restore classifications for synchronized as well as local moves
  think();
  draw(motion);
}

/* ---------- Анализ: ровно три лучших хода ---------- */
function think() {
  const epoch = ++analysisEpoch;
  lines = null;
  $('play').className = 'panel';
  if (!canAnalyze()) { engine.cancel(); return; }
  const status = game.status();
  if (status.over) {
    engine.cancel();
    evals.set(posKey(game.cursor), { share: overShare(status), lines: [] });
    rateMoves();
    return;
  }

  const key = `${movetime}|${game.start}|${game.uciMoves.join(' ')}`;
  if (cache.has(key)) {
    engine.cancel(); lines = cache.get(key);
    const rated = lines.map(l => ({uci:l.uci, share:whiteShare(l.score)}));
    if (rated.length) evals.set(posKey(game.cursor), {share:rated[0].share, lines:rated});
    rateMoves(); return;
  }

  const { fen, turn } = game;
  const pos = posKey(game.cursor);
  $('play').classList.add('busy');
  $('tagText').textContent = 'Analyzing';
  engine.analyze({
    fen: game.start,
    moves: game.uciMoves,
    count: Math.min(HINTS, game.legalCount),
    movetime,
    onProgress: (depth) => { if (epoch === analysisEpoch && canAnalyze()) $('tagText').textContent = `Depth ${depth}…`; },
    onDone: (raw) => {
      if (epoch !== analysisEpoch || !canAnalyze() || game.fen !== fen || !raw.length) return;
      lines = raw.map((i) => ({
        uci: i.pv[0],
        from: i.pv[0].slice(0, 2),
        to: i.pv[0].slice(2, 4),
        depth: i.depth,
        score: whiteScore(i, turn),
        san: lineToSan(fen, i.pv),
      }));
      if (cache.size > 300) cache.delete(cache.keys().next().value);
      cache.set(key, lines);
      remember(pos, raw, turn);
      $('play').className = 'panel';
      drawHints();
      rateMoves();
    },
  });
}

/* ---------- Оценка сделанных ходов ---------- */
const posKey = (n) => game.keyAt(n);
const overShare = (status) => (status.title === 'Checkmate' ? (game.turn === 'w' ? 0 : 1) : 0.5);

function remember(pos, raw, turn) {
  if (evals.size > 2000) evals.clear();
  const rated = raw.map((i) => ({ uci: i.pv[0], share: whiteShare(whiteScore(i, turn)) }));
  evals.set(pos, { share: rated[0].share, lines: rated });
}

/** Оценивает ходы, для которых анализ уже есть. Возвращает номер позиции, которой не хватает. */
function rateKnown() {
  let missing = null;
  for (let i = game.cursor - 1; i >= 0; i--) {
    const m = game.moves[i];
    if (m.rating) continue;
    const { fen } = m;
    m.rating = quickRating(fen, m.uci);
    if (m.rating) continue;
    const before = evals.get(posKey(i));
    const after = evals.get(posKey(i + 1));
    if (before) {
      m.rating = rateMove({
        fen, uci: m.uci, color: m.color, before, after: after?.share,
        prior: i ? evals.get(posKey(i - 1))?.share ?? 'unknown' : null,
        recapture: game.moves[i - 1]?.to === m.to,
      });
    }
    if (!m.rating && missing === null) {
      const scored = after || before?.lines.some((l) => l.uci === m.uci);
      missing = !before ? i : scored ? i - 1 : i + 1;
    }
  }
  return missing;
}

/** Обновляет значки, а недостающий анализ досчитывает в фоне. */
function rateMoves() {
  if (!canAnalyze()) return;
  const missing = rateKnown();
  drawMoves();
  drawBadge();
  if (missing === null || missing < 0) return;
  const epoch = analysisEpoch;
  const past = new Game(game.fenAt(missing));
  const pos = posKey(missing);
  engine.analyze({
    fen: game.start, moves: game.moves.slice(0, missing).map((m) => m.uci), count: Math.min(HINTS, past.legalCount), movetime: 500,
    onProgress() {},
    onDone: (raw) => {
      if (epoch !== analysisEpoch || !canAnalyze() || !raw.length) return;
      remember(pos, raw, past.turn); rateMoves();
    },
  });
}

function drawBadge() {
  const m = game.last;
  if (!m?.rating) { board.badge(null); return; }
  board.badge({ sq: m.to, ...RATINGS[m.rating], icon: ratingIcon(RATINGS[m.rating]) }, m === played);
  if (m === played) played = null;
}

/* ---------- Отрисовка ---------- */
function draw(motion = {}) {
  if (externalPlacement) {
    board.render({pieces: externalPlacement.pieces || parseBoard(game.fen.split(' ')[0]), side, selected:null, targets:[]});
    board.arrows([]); $('hints').textContent='';
    // Keep a verified history during transient DOM animations; avoid clearing the
    // move list behind drawMoveList's render cache.
    if (externalSession !== null) { drawMoves(); drawBadge(); }
    else { drawMoveList($('moves'), {start: START_FEN, moves: [], cursor: 0, onJump: jump}); board.badge(null); }
    for (const id of ['start','undo','redo','restart']) $(id).disabled=true;
    $('tagText').textContent='Waiting for verified position';
    $('alert').hidden=true; $('note').hidden=true; setTitle('Board synchronization');
    if (externalSession === null) {
      $('oddsW').textContent = $('oddsB').textContent = '–';
      $('eval').style.setProperty('--w', 0.5);
    }
    $('eval').classList.toggle('flip', side === 'b');
    $('eval').title = 'Waiting for verified position'; $('eval').setAttribute('aria-label', 'Waiting for verified position');
    return;
  }
  if (edit) { drawEditor(); return; }
  const pieces = parseBoard(game.fen.split(' ')[0]);
  board.render({
    pieces, side, motion, selected,
    last: game.last,
    check: game.check?.king,
    attackers: game.check?.attackers,
    targets: selected ? game.legal(selected).map((m) => m.to) : [],
  });
  drawHints();
  drawMoves();
  drawBadge();
  $('start').disabled = following || !game.canUndo;
  $('undo').disabled = following || !game.canUndo;
  $('redo').disabled = following || !game.canRedo;
  $('restart').disabled = following || (!previous && !game.moves.length && game.start === START_FEN);
  $('restartText').textContent = previous ? 'Restore' : 'Restart';
}

function drawHints() {
  const status = game.status();
  const notes = status.note ? [status.note] : [];
  const box = $('hints');
  const visible = canHint() ? lines : null;
  const fresh = visible !== shown;
  shown = visible;
  box.textContent = '';
  box.classList.toggle('fresh', !!visible && fresh);
  box.classList.toggle('top', game.turn !== side); // подсказки стоят у стороны того, кто ходит
  setTitle(status.title || (game.turn === 'w' ? 'White moves' : 'Black moves'));

  if (status.over) {
    $('tagText').textContent = 'Game over';
    setEval(overShare(status), status.note);
  } else if (lines?.length) {
    $('tagText').textContent = `Depth ${lines[0].depth}`;
    if (visible) visible.forEach((l, i) => box.append(hintCard(l, i)));
    if (visible && lines.length < HINTS) {
      notes.push(`Only ${lines.length === 1 ? 'one legal move' : 'two legal moves'} in this position`);
    }
    const score = formatScore(lines[0].score);
    setEval(whiteShare(lines[0].score), `Evaluation ${score}. Plus favors White, minus favors Black`);
  } else if (canHint()) {
    for (let i = 1; i <= Math.min(HINTS, game.legalCount); i++) {
      box.insertAdjacentHTML('beforeend', `<div class="hint hint--wait n${i}"><span class="hint__n">${i}</span><b></b></div>`);
    }
  }
  if (!status.over && !lines?.length) {
    const known = evals.get(posKey(game.cursor));
    if (known) setEval(known.share, 'Cached evaluation');
    // Keep the previous valid percentage during a brief recalculation.
  }
  $('alert').hidden = !game.check || status.over;
  // Игрок взял фигуру: остаются только её лучшие клетки, без линий.
  const marks = (visible || []).map((l, rank) => ({ ...l, rank }));
  board.arrows(selected ? marks.filter((m) => m.from === selected) : marks, fresh && !selected, !!selected);
  $('note').hidden = !notes.length;
  $('note').textContent = notes.join('. ');
}

function setTitle(text) {
  const h = $('title');
  if (h.textContent === text) return;
  h.textContent = text;
  if (!calm.matches) h.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 350, easing: 'cubic-bezier(.2,.7,.2,1)' });
}

function hintCard(line, i) {
  const [first, ...rest] = line.san;
  const score = formatScore(line.score);
  const b = document.createElement('button');
  b.className = `hint n${i + 1}`;
  b.setAttribute('aria-label', `Option ${i + 1}: ${first.san}, evaluation ${score}`);
  b.innerHTML = `<span class="hint__n">${i + 1}</span>`
    + `<span class="hint__san${first.san.length > 5 ? ' long' : ''}">${first.san}</span>`
    + `<span class="hint__score">${score}</span>`;
  b.onclick = () => play(line.uci);
  // Продолжение варианта показываем в строке статуса, чтобы не загромождать полоску.
  const tag = $('tagText');
  const status = tag.textContent;
  const tail = rest.map(m => (m.num ? `${m.num} ${m.san}` : m.san)).join(' ');
  const full = `${first.num} ${first.san} ${tail}`.trim();
  const on = () => { board.highlight(i); tag.textContent = full; };
  const off = () => { board.highlight(null); if (tag.textContent === full) tag.textContent = status; };
  b.onpointerenter = (e) => { if (e.pointerType === 'mouse') on(); };
  b.onpointerleave = off;
  b.onfocus = () => { if (b.matches(':focus-visible')) on(); };
  b.onblur = off;
  return b;
}

function setEval(share, label, view = side) {
  const el = $('eval');
  el.classList.toggle('flip', view === 'b');
  el.style.setProperty('--w', share);
  const white = Math.round(share * 100);
  $('oddsW').textContent = `${white}%`;
  $('oddsB').textContent = `${100 - white}%`;
  const text = `Win chance: White ${white}%, Black ${100 - white}%. ${label}`;
  el.setAttribute('aria-label', text);
  el.title = text;
}

function drawMoves() {
  drawMoveList($('moves'), { start: game.start, moves: game.moves, cursor: game.cursor, onJump: jump });
}

function showFailure() {
  if (edit || !canAnalyze()) return;
  if (reviewer.on) return; // у разбора свои движки, а этот перезапустится при возврате к игре
  lines = null;
  $('play').className = 'panel failed';
  $('tagText').textContent = 'Engine not responding';
  $('hints').textContent = '';
  $('note').hidden = false;
  $('note').textContent = 'Analysis did not start. Check your connection and try again.';
  const b = document.createElement('button');
  b.className = 'pill';
  b.textContent = 'Try again';
  b.onclick = () => { think(); draw(); };
  $('note').append(b);
}

/* ---------- Редактор позиции ---------- */
const RIGHTS = { w: ['K', 'Q'], b: ['k', 'q'] };

function openEditor() {
  if (asking || following) return;
  engine.cancel();
  const [placement, turn, castling] = game.fen.split(' ');
  edit = { pieces: parseBoard(placement), turn, castling, tool: null };
  edit.initial = buildFen(edit);
  selected = null;
  showEditor(true);
  board.arrows([]);
  board.badge(null);
  drawEditor();
}

function closeEditor() {
  edit = null;
  selected = null;
  $('board').classList.remove('erasing');
  showEditor(false);
  think();
  draw();
}

function showEditor(on) {
  $('play').hidden = on;
  $('hints').hidden = on;
  $('editor').hidden = !on;
  $('eval').classList.toggle('off', on);
  $('error').textContent = '';
}

function drawEditor(dropped) {
  board.render({ pieces: edit.pieces, side, selected, motion: { dropped } });
  const { tool } = edit;
  const erasing = tool === 'erase';
  setHelp(erasing ? 'Erasing is on. Tap any piece on the board to remove it.'
    : tool ? `Tap a square to place a ${pieceName(tool)}.`
      : selected ? 'Now tap the square to move it to.'
        : 'Pick a piece above, then tap a square. You can also drag pieces.', erasing ? 'erase' : tool || selected ? 'on' : '');
  $('board').classList.toggle('erasing', erasing);
  $('erase').textContent = erasing ? 'Stop erasing' : 'Erase';
  for (const b of $('palette').children) b.setAttribute('aria-pressed', edit.tool === b.dataset.code);
  $('erase').setAttribute('aria-pressed', edit.tool === 'erase');
  for (const i of $('turn').querySelectorAll('input')) i.checked = i.value === edit.turn;
  for (const i of $('castling').querySelectorAll('input')) {
    const rights = RIGHTS[i.name.at(-1)].filter((r) => castlingPossible(edit.pieces, r));
    i.disabled = !rights.length;
    i.checked = rights.some((r) => edit.castling.includes(r)) === (i.value === 'yes');
  }
}

/** Подсказка под кнопками: что сейчас сделает нажатие на доску. */
function setHelp(text, mode) {
  const h = $('help');
  if (h.textContent === text) return;
  h.textContent = text;
  h.className = `help ${mode}`;
  if (mode && !calm.matches) h.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 250, easing: 'cubic-bezier(.2,.7,.2,1)' });
}

/** Позицию изменили на доске. */
function changed(patch = {}, dropped) {
  Object.assign(edit, patch);
  edit.castling = cleanCastling(edit.pieces, edit.castling);
  selected = null;
  $('error').textContent = '';
  drawEditor(dropped);
}

function tapEdit(sq) {
  const { pieces, tool } = edit;
  if (!tool) {
    if (selected && selected !== sq) { dropEdit(selected, sq, pieces[selected]); return; }
    selected = selected !== sq && pieces[sq] ? sq : null;
    drawEditor();
    return;
  }
  if (tool === 'erase' || pieces[sq] === tool) delete pieces[sq];
  else pieces[sq] = tool;
  changed();
}

function dropEdit(from, to, code, dropped) {
  if (from) delete edit.pieces[from];
  if (to) edit.pieces[to] = code;
  changed({}, dropped);
}

function setTool(tool) {
  edit.tool = edit.tool === tool ? null : tool;
  selected = null;
  drawEditor();
}

for (const code of ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP']) {
  const b = document.createElement('button');
  b.dataset.code = code;
  b.style.backgroundImage = pieceUrl(code);
  b.setAttribute('aria-label', pieceName(code));
  b.addEventListener('pointerdown', (e) => { if (e.button === 0) board.startDrag(e, code, null, () => setTool(code)); });
  b.addEventListener('click', (e) => { if (e.detail === 0) setTool(code); });
  $('palette').append(b);
}

$('openReview').onclick = () => {
  if (asking || edit || reviewer.on) return;
  selected = null;
  ++analysisEpoch; engine.cancel();
  reviewer.open(game.moves.length && (!externalPlacement || externalSession !== null) ? { start: game.start, moves: game.moves.map((m) => m.uci) } : null, side);
};
$('edit').onclick = openEditor;
$('cancel').onclick = closeEditor;
$('erase').onclick = () => setTool('erase');
$('setStart').onclick = () => changed({ pieces: parseBoard(START_FEN.split(' ')[0]), turn: 'w', castling: 'KQkq' });
$('setKings').onclick = () => changed({ pieces: { e1: 'wK', e8: 'bK' }, castling: '-' });
$('turn').onchange = (e) => changed({ turn: e.target.value });
$('castling').onchange = (e) => {
  const rights = RIGHTS[e.target.name.at(-1)];
  const rest = [...edit.castling].filter((c) => !rights.includes(c));
  changed({ castling: [...rest, ...(e.target.value === 'yes' ? rights : [])].join('') }); // невозможное уберёт cleanCastling
};
$('done').onclick = () => {
  const r = checkFen(buildFen(edit));
  if (r.error) { $('error').textContent = r.error; return; }
  if (buildFen(edit) !== edit.initial) { // ничего не меняли — партия остаётся
    game = new Game(r.fen);
    previous = null;
    store.set('game', game.serialize());
  }
  closeEditor();
  scrollTo({ top: 0 });
};

/* ---------- Управление ---------- */
$('start').onclick = () => jump(0);
$('undo').onclick = () => jump(game.cursor - 1);
$('redo').onclick = () => jump(game.cursor + 1);
$('restart').onclick = () => {
  if (asking || following) return;
  [game, previous] = previous ? [previous, null] : [new Game(), game];
  positionChanged();
};
for (const i of $('side').querySelectorAll('input')) i.checked = i.value === side;
$('side').onchange = (e) => {
  if (following) { for (const i of $('side').querySelectorAll('input')) i.checked = i.value === side; return; }
  if (reviewer.on) return;
  side = e.target.value; store.set('side', side); think(); draw();
};
for (const i of $('time').querySelectorAll('input')) i.checked = Number(i.value) === movetime;
$('time').onchange = (e) => { movetime = Number(e.target.value); store.set('time', movetime); if (!reviewer.on) { think(); draw(); } };

const root = document.documentElement;
const syncTheme = () => {
  $('theme').setAttribute('aria-checked', root.dataset.theme === 'dark');
  document.querySelector('meta[name=theme-color]').content = root.dataset.theme === 'dark' ? '#0a0a0a' : '#f1f1ef';
};
let fading = null;
$('theme').onclick = () => {
  const swap = () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.theme = root.dataset.theme; } catch { /* приватный режим */ }
    syncTheme();
  };
  if (!document.startViewTransition || calm.matches) { swap(); return; }
  root.classList.add('theming'); // см. style.css
  const fade = document.startViewTransition(swap);
  fading = fade;
  fade.ready.catch(() => {}); // прервана новым нажатием
  fade.finished.finally(() => { if (fading === fade) root.classList.remove('theming'); });
};
// Пока браузер снимает кадр для перехода, нажатие достаётся всей странице: возвращаем его переключателю.
root.addEventListener('click', (e) => {
  if (e.target !== root || !root.classList.contains('theming')) return;
  const b = $('theme').getBoundingClientRect();
  if (e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom) $('theme').click();
});
syncTheme();

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (reviewer.on) { reviewer.key(e); return; }
  if (following) return;
  if (edit || asking || e.target.closest('input')) return;
  if (e.key === 'Home') { e.preventDefault(); jump(0); }
  else if (e.key === 'ArrowLeft') jump(game.cursor - 1);
  else if (e.key === 'ArrowRight') jump(game.cursor + 1);
  else if (['1', '2', '3'].includes(e.key) && shown?.[e.key - 1]) play(shown[e.key - 1].uci);
  else if (e.key === 'Escape' && selected) { selected = null; draw(); }
});

think();
draw();
setTimeout(readBook, 500);


// Synchronization is deliberately separate from the original HTML, CSS and Board renderer.
function beginFollowing() {
  if (following) return;
  manualState = {game, side, previous};
  following = true;
  if (edit) { edit = null; selected = null; $('board').classList.remove('erasing'); showEditor(false); }
  engine.cancel();
}
function setExternalSide(orientation) {
  if (orientation === 'w' || orientation === 'b') side = orientation;
  for (const i of $('side').querySelectorAll('input')) i.checked = i.value === side;
}
function applyPosition(result, orientation, session) {
  const wasFollowing = following;
  beginFollowing();
  const same = wasFollowing && externalSession === session;
  externalSession = session;
  externalPlacement = null;
  ++analysisEpoch; engine.cancel();
  const before = game.fen;
  const nextMove = same && before !== result.fen ? game.legal().find(m => m.after === result.fen) : null;
  let advanced = false;
  if (result.start && Array.isArray(result.moves)) {
    const current = game.uciMoves;
    if (same && game.start === result.start && result.moves.length === current.length + 1 && current.every((m,i)=>m===result.moves[i])) {
      advanced = game.play(result.moves.at(-1));
    } else if (!same || game.start !== result.start || current.join(' ') !== result.moves.join(' ')) {
      game = new Game(result.start, result.moves);
    }
  } else if (!same || before !== result.fen) {
    if (nextMove) advanced = game.play(nextMove.from + nextMove.to + (nextMove.promotion || ''));
    if (!advanced) game = new Game(result.fen);
  }
  if (game.fen !== result.fen) { game = new Game(result.fen); advanced = false; }
  setExternalSide(orientation);
  previous = null;
  played = advanced ? game.last : null;
  if (advanced) moveSound();
  positionChanged(advanced ? {capture:true} : undefined);
}
function applyUnavailable(data) {
  if (data) {
    beginFollowing(); externalPlacement = data; setExternalSide(data.orientation);
    ++analysisEpoch; engine.cancel(); lines = null; selected = null; draw();
  } else if (following) {
    ++analysisEpoch; engine.cancel(); following = false; externalPlacement = null; externalSession = null;
    if (manualState) { ({game,side,previous} = manualState); manualState = null; }
    setExternalSide(side); selected = null; played = null; think(); draw();
  }
}
// Review owns the existing board and evaluation bar until it is closed.
// Keep only the latest external snapshot; never overwrite a review frame.
function dispatchSync(apply) {
  if (reviewer.on) { deferredSync = apply; return; }
  apply();
}
// Only the extension has this module; the site runs without it.
if (inExtension) {
  import('../recognition/panel.js').then(({ connectRecognition }) => connectRecognition(
    (...args) => dispatchSync(() => applyPosition(...args)),
    (data) => dispatchSync(() => applyUnavailable(data)),
  ));
}

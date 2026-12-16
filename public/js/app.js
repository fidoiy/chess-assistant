import { Board, calm, pieceName, pieceUrl, slideTime } from './board.js';
import { Engine } from './engine.js';
import { Game, lineToSan } from './game.js';
import { quickRating, ratingIcon, RATINGS, rateMove } from './rating.js';
import { buildFen, castlingPossible, checkFen, cleanCastling, parseBoard, START_FEN } from './position.js';
import { playSound } from './sound.js';
import { formatScore, whiteScore, whiteShare } from './uci.js';

const $ = (id) => document.getElementById(id);
const HINTS = 3;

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
let edit = null;     // { pieces, turn, castling, tool, initial, pasted } в режиме расстановки
let asking = false;  // открыт выбор фигуры для превращения
let previous = null; // партия до нажатия «Restart»
let scrolledTo = null; // позиция, к которой прокручен список ходов
let shown = null;    // подсказки, которые уже появились на экране
const cache = new Map();
const evals = new Map(); // анализ каждой встреченной позиции: по нему оцениваются сделанные ходы
let played = null;       // только что сделанный ход: его оценка появляется с подписью

/* ---------- Доска ---------- */
const canGrab = (sq) => (edit
  ? !!edit.pieces[sq]
  : !asking && board.pieces[sq]?.[0] === game.turn && !game.status().over);

const board = new Board($('board'), {
  grab: canGrab,
  lift: (sq) => { if (!edit) { selected = sq; draw(); } },
  tap: (sq) => (edit ? tapEdit(sq) : tapPlay(sq)),
  drop: (from, to, code) => (edit ? dropEdit(from, to, code, to) : dropPlay(from, to)),
});

const engine = new Engine({ onFail: showFailure });

/* ---------- Игра ---------- */
function tapPlay(sq) {
  if (asking) return;
  if (selected && selected !== sq && game.legal(selected).some((m) => m.to === sq)) {
    tryMove(selected, sq);
    return;
  }
  selected = sq !== selected && canGrab(sq) ? sq : null;
  draw();
}

function dropPlay(from, to) {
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
  if (asking || !game.play(uci)) return;
  previous = null;
  played = game.last;
  moveSound(dropped);
  positionChanged({ capture: true, dropped });
}

/** Стук в момент, когда фигура встаёт на клетку; донесённая мышью уже стоит. */
function moveSound(dropped) {
  const { san, from, to } = game.last;
  const ride = dropped || calm.matches ? 0 : slideTime(from.charCodeAt(0) - to.charCodeAt(0), from[1] - to[1]);
  playSound(san.includes('x') ? 'capture' : 'move', ride * .8);
}

function jump(n) {
  if (edit || asking || n === game.cursor || n < 0 || n > game.moves.length) return;
  const forward = n === game.cursor + 1;
  game.goTo(n);
  if (forward) moveSound();
  positionChanged();
}

function positionChanged(motion) {
  selected = null;
  store.set('game', game.serialize());
  rateKnown(); // предложенный ход уже оценён, ждать движок не нужно
  think();
  draw(motion);
}

/* ---------- Анализ: ровно три лучших хода ---------- */
function think() {
  lines = null;
  $('play').className = 'panel';
  const status = game.status();
  if (status.over) {
    engine.cancel();
    evals.set(posKey(game.cursor), { share: overShare(status), lines: [] });
    rateMoves();
    return;
  }

  const key = `${movetime}|${game.start}|${game.uciMoves.join(' ')}`;
  if (cache.has(key)) { engine.cancel(); lines = cache.get(key); rateMoves(); return; }

  const { fen, turn } = game;
  const pos = posKey(game.cursor);
  $('play').classList.add('busy');
  $('tagText').textContent = 'Analyzing';
  engine.analyze({
    fen: game.start,
    moves: game.uciMoves,
    count: Math.min(HINTS, game.legal().length),
    movetime,
    onProgress: (depth) => { $('tagText').textContent = `Depth ${depth}…`; },
    onDone: (raw) => {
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
const posKey = (n) => `${game.start}|${game.moves.slice(0, n).map((m) => m.uci).join(' ')}`;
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
    const { fen } = new Game(game.start, game.moves.slice(0, i).map((x) => x.uci));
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
  const missing = rateKnown();
  if (edit) return;
  drawMoves();
  drawBadge();
  if (missing === null) return;
  const past = new Game(game.start, game.moves.slice(0, missing).map((x) => x.uci));
  const pos = posKey(missing);
  engine.analyze({
    fen: past.start, moves: past.uciMoves, count: Math.min(HINTS, past.legal().length), movetime: 500,
    onProgress() {},
    onDone: (raw) => { remember(pos, raw, past.turn); rateMoves(); },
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
  $('start').disabled = !game.canUndo;
  $('undo').disabled = !game.canUndo;
  $('redo').disabled = !game.canRedo;
  $('restart').disabled = !previous && !game.moves.length && game.start === START_FEN;
  $('restartText').textContent = previous ? 'Restore' : 'Restart';
}

function drawHints() {
  const status = game.status();
  const notes = status.note ? [status.note] : [];
  const box = $('hints');
  const fresh = lines !== shown;
  shown = lines;
  box.textContent = '';
  box.classList.toggle('fresh', !!lines && fresh);
  box.classList.toggle('top', game.turn !== side); // подсказки стоят у стороны того, кто ходит
  setTitle(status.title || (game.turn === 'w' ? 'White moves' : 'Black moves'));

  if (status.over) {
    $('tagText').textContent = 'Game over';
    setEval(overShare(status), status.note);
  } else if (lines) {
    $('tagText').textContent = `Depth ${lines[0].depth}`;
    lines.forEach((l, i) => box.append(hintCard(l, i)));
    if (lines.length < HINTS) {
      notes.push(`Only ${lines.length === 1 ? 'one legal move' : 'two legal moves'} in this position`);
    }
    const score = formatScore(lines[0].score);
    setEval(whiteShare(lines[0].score), `Evaluation ${score}. Plus favors White, minus favors Black`);
  } else {
    for (let i = 1; i <= Math.min(HINTS, game.legal().length); i++) {
      box.insertAdjacentHTML('beforeend', `<div class="hint hint--wait n${i}"><span class="hint__n">${i}</span><b></b></div>`);
    }
  }
  $('alert').hidden = !game.check || status.over;
  // Игрок взял фигуру: остаются только её лучшие клетки, без линий.
  const marks = (lines || []).map((l, rank) => ({ ...l, rank }));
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
  const tail = rest.map((m) => (m.num ? `${m.num} ${m.san}` : m.san)).join(' ');
  b.innerHTML = `<span class="hint__n">${i + 1}</span>`
    + `<span class="hint__san${first.san.length > 5 ? ' long' : ''}">${first.san}</span>`
    + `<span class="hint__score">${score}</span>`;
  b.onclick = () => play(line.uci);
  // Продолжение варианта показываем в строке статуса, чтобы не загромождать полоску.
  const tag = $('tagText');
  const status = tag.textContent;
  const full = `${first.num} ${first.san} ${tail}`.trim();
  const on = () => { board.highlight(i); tag.textContent = full; };
  const off = () => { board.highlight(null); if (tag.textContent === full) tag.textContent = status; };
  b.onpointerenter = (e) => { if (e.pointerType === 'mouse') on(); };
  b.onpointerleave = off;
  b.onfocus = () => { if (b.matches(':focus-visible')) on(); };
  b.onblur = off;
  return b;
}

function setEval(share, label) {
  const el = $('eval');
  el.classList.toggle('flip', side === 'b');
  el.style.setProperty('--w', share);
  const white = Math.round(share * 100);
  $('oddsW').textContent = `${white}%`;
  $('oddsB').textContent = `${100 - white}%`;
  const text = `Win chance: White ${white}%, Black ${100 - white}%. ${label}`;
  el.setAttribute('aria-label', text);
  el.title = text;
}

/** Запись партии как на бланке: номер, ход белых, ход чёрных. */
function drawMoves() {
  const box = $('moves');
  const kept = box.scrollTop;
  box.textContent = '';
  let num = Number(game.start.split(' ')[5]);
  let row = null;
  game.moves.forEach((m, i) => {
    if (!row || m.color === 'w') {
      row = document.createElement('li');
      row.innerHTML = `<i>${num}</i>${m.color === 'b' ? '<span>…</span>' : ''}`;
      box.append(row);
    }
    const n = i + 1;
    const b = document.createElement('button');
    b.textContent = m.san;
    if (m.rating) {
      const r = RATINGS[m.rating];
      b.title = r.label;
      b.insertAdjacentHTML('beforeend', `<em style="background:${r.color}">${ratingIcon(r)}</em>`);
    }
    if (n === game.cursor) b.setAttribute('aria-current', 'true');
    if (n > game.cursor) b.className = 'future';
    b.onclick = () => jump(n);
    row.append(b);
    if (m.color === 'b') num++;
  });
  // К текущему ходу прокручиваем, только когда он сменился: оценка в фоне не должна сбивать прокрутку.
  const key = posKey(game.cursor);
  if (key === scrolledTo) { box.scrollTop = kept; return; }
  scrolledTo = key;
  const cur = box.querySelector('[aria-current]');
  if (!cur) box.scrollTop = 0;
  else if (box.scrollHeight > box.clientHeight) {
    box.scrollTop = cur.parentNode.offsetTop - box.firstChild.offsetTop - box.clientHeight / 2;
  }
}

function showFailure() {
  if (edit) return;
  lines = null;
  $('play').className = 'panel failed';
  $('tagText').textContent = 'Engine not responding';
  $('hints').textContent = '';
  $('note').hidden = false;
  $('note').textContent = 'Analysis did not start. Check your connection and try again. If you run the site on your computer, open it with start.bat, not as a file.';
  const b = document.createElement('button');
  b.className = 'pill';
  b.textContent = 'Try again';
  b.onclick = () => { think(); draw(); };
  $('note').append(b);
}

/* ---------- Редактор позиции ---------- */
function openEditor() {
  if (asking) return;
  engine.cancel();
  const [placement, turn, castling] = game.fen.split(' ');
  edit = { pieces: parseBoard(placement), turn, castling, tool: null, pasted: null };
  edit.initial = buildFen(edit);
  selected = null;
  showEditor(true);
  board.arrows([]);
  board.badge(null);
  drawEditor();
  $('fen').value = edit.initial;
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
    i.disabled = !castlingPossible(edit.pieces, i.value);
    i.checked = !i.disabled && edit.castling.includes(i.value);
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

/** Позицию изменили на доске: обновляем FEN, забываем вставленную строку. */
function changed(patch = {}, dropped) {
  Object.assign(edit, patch);
  edit.castling = cleanCastling(edit.pieces, edit.castling);
  edit.pasted = null;
  selected = null;
  $('error').textContent = '';
  $('fen').value = buildFen(edit);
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

$('edit').onclick = openEditor;
$('cancel').onclick = closeEditor;
$('erase').onclick = () => setTool('erase');
$('setStart').onclick = () => changed({ pieces: parseBoard(START_FEN.split(' ')[0]), turn: 'w', castling: 'KQkq' });
$('setKings').onclick = () => changed({ pieces: { e1: 'wK', e8: 'bK' }, castling: '-' });
$('turn').onchange = (e) => changed({ turn: e.target.value });
$('castling').onchange = (e) => {
  const c = e.target.value;
  changed({ castling: e.target.checked ? edit.castling + c : edit.castling.replace(c, '') });
};
$('fen').oninput = () => {
  const r = checkFen($('fen').value);
  $('error').textContent = r.error || '';
  if (!r.fen) return;
  const [placement, turn, castling] = r.fen.split(' ');
  // pasted хранит и взятие на проходе, и счётчики ходов
  Object.assign(edit, { pieces: parseBoard(placement), turn, castling, pasted: r.fen });
  selected = null;
  drawEditor();
};
$('fen').onfocus = (e) => e.target.select();
$('fen').onkeydown = (e) => { if (e.key === 'Enter') $('done').click(); };
$('copy').onclick = async () => {
  let ok = true;
  try { await navigator.clipboard.writeText($('fen').value); } catch {
    $('fen').select(); // без HTTPS (телефон в локальной сети) работает только старый способ
    ok = document.execCommand('copy');
  }
  $('copy').textContent = ok ? 'Copied' : 'Failed';
  setTimeout(() => { $('copy').textContent = 'Copy'; }, 1500);
};
$('done').onclick = () => {
  const r = checkFen($('fen').value);
  if (r.error) { $('error').textContent = r.error; return; }
  if (edit.pasted || buildFen(edit) !== edit.initial) { // ничего не меняли — партия остаётся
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
  if (asking) return;
  [game, previous] = previous ? [previous, null] : [new Game(), game];
  positionChanged();
};
for (const i of $('side').querySelectorAll('input')) i.checked = i.value === side;
$('side').onchange = (e) => { side = e.target.value; store.set('side', side); draw(); };
for (const i of $('time').querySelectorAll('input')) i.checked = Number(i.value) === movetime;
$('time').onchange = (e) => { movetime = Number(e.target.value); store.set('time', movetime); think(); draw(); };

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
  if (edit || asking || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input')) return;
  if (e.key === 'Home') { e.preventDefault(); jump(0); }
  else if (e.key === 'ArrowLeft') jump(game.cursor - 1);
  else if (e.key === 'ArrowRight') jump(game.cursor + 1);
  else if (['1', '2', '3'].includes(e.key) && lines?.[e.key - 1]) play(lines[e.key - 1].uci);
  else if (e.key === 'Escape' && selected) { selected = null; draw(); }
});

think();
draw();

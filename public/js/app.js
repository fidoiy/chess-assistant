import { Board, calm, pieceName, pieceUrl, slideTime } from './board.js';
import { readBook } from './book.js';
import { canMate, Clock, CONTROLS, formatClock, LOW } from './clock.js';
import { botWish, coach, judgeDraw, LEVELS } from './bot.js';
import { Engine, EnginePool } from './engine.js';
import { Game, lineToSan } from './game.js';
import { trimIcons } from './icons.js';
import { drawMoveList, sanHtml } from './movelist.js';
import { quickRating, ratingIcon, RATINGS, rateMove } from './rating.js';
import { LIMIT, Reviewer } from './reviewer.js';
import { buildFen, castlingPossible, checkFen, cleanCastling, parseBoard, START_FEN } from './position.js';
import { humanMove, newForm, newStyle, PLAYERS, thinkTime } from './human.js';
import { hintBand, hintGame, pickHints } from './level.js';
import { lament, salute, stopSalute } from './salute.js';
import { playSound, soundOf } from './sound.js';
import './tip.js';
import { formatScore, whiteScore, whiteShare } from './uci.js';

const $ = (id) => document.getElementById(id);
const HINTS = 3;

// Safari на iPhone показывает нажатое состояние кнопок (:active) только если на странице слушают касания.
document.addEventListener('touchstart', () => {}, { passive: true });
let following = false;
/** Итог партии со страницы { result, reason, loser, key }: key — ходы, после которых сайт его объявил. */
let pageEnd = null;
let pagePlaying = false; // на странице идёт партия: разбор — когда она кончится
let pageRating = null; // рейтинг соперника со страницы, а если его нет — свой: по нему уровень подсказок
/** Уровень подсказок [от, до] в расширении, когда страница показала рейтинг; null — подсказки в полную силу. */
const band = () => (inExtension && following ? hintBand(pageRating) : null);
/** Сколько ходов считает движок: под уровень нужен выбор шире трёх лучших. */
const PICK_FROM = 8;
let externalSession = null;
let externalPlacement = null;
let manualState = null;
let analysisEpoch = 0;
const canAnalyze = () => !externalPlacement && !reviewer.on && !edit;
const inExtension = !!globalThis.chrome?.runtime?.id;
/** Партия со страницы целиком, { start, moves, side, session }: для разбора, когда сайт показывает другой ход
    или адрес сменился, а доска ещё не появилась. Вышли из партии — забыта. */
let followed = null;
// В расширении ходы подсказываем только своей стороне; оценка позиции остаётся всегда.
const canHint = () => canAnalyze() && (bot ? bot.hinted && !botTurn() : !inExtension || game.turn === side);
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

function loadBot() {
  const s = store.get('bot');
  if (inExtension || !s?.on) return null;
  let parked = null;
  try { if (s.parked) parked = new Game(s.parked.start, s.parked.moves, s.parked.cursor); } catch { /* повреждённые данные */ }
  const end = typeof s.end?.title === 'string' ? { title: s.end.title, note: String(s.end.note), share: Number(s.end.share) } : null;
  if (end && ['w', 'b'].includes(s.end.flag)) end.flag = s.end.flag;
  const taste = botTaste(s);
  return { ...taste, hinted: false, parked, ...freshTalk(), end, ...timer(s.control, s.clock) };
}
/** Часы партии: control — ключ CONTROLS, иначе часов нет; clockDone — партия кончилась, часы больше не пойдут. */
function timer(control, saved = null) {
  const on = typeof control === 'string' && Object.hasOwn(CONTROLS, control);
  return { control: on ? control : null, clock: on ? new Clock(control, saved) : null, clockDone: on && !!saved?.done, lowWarned: false };
}
/** Разговор с ботом в одной партии: end — итог без мата (сдача, ничья), said — реплика, scores — оценки бота,
    asked и offered — на каком полуходе о ничьей просил игрок и предлагал бот, form — как боту сегодня играется,
    style — его характер в этой партии. */
function freshTalk() { return { end: null, said: null, pondering: false, scores: [], asked: null, offered: -Infinity, form: newForm(), style: newStyle() }; }
const botTaste = (s) => ({ learn: s?.learn !== false, level: Object.hasOwn(LEVELS, s?.level) ? s.level : 'easy' });

let game = loadGame();
let side = store.get('side') === 'b' ? 'b' : 'w';
let bot = loadBot(); // { learn, level, hinted, parked — партия, отложенная на время игры с ботом, и freshTalk }; null — бота нет
let movetime = [1000, 3000, 5000].includes(store.get('time')) ? store.get('time') : store.get('time') > 5000 ? 5000 : 1000; // раньше было 8 с
let selected = null;
let lines = null;    // готовые подсказки для текущей позиции
let edit = null;     // { pieces, turn, castling, tool, initial } в режиме расстановки
let asking = false;  // открыт выбор фигуры для превращения
let previous = null; // партия до нажатия «Restart»
let view = null;     // номер прошлой позиции, которую смотрят во время игры; сама партия стоит на game.cursor
let failed = false;  // движок не ответил: сообщение с Try again остаётся до нового анализа
let shown = null;    // подсказки, которые уже появились на экране
let hinting = store.get('hintGame'); // партия со страницы и её зерно: от него зависит выбор подсказок под уровень
const cache = new Map();
const evals = new Map(); // анализ каждой встреченной позиции: по нему оцениваются сделанные ходы
let played = null;       // только что сделанный ход: его оценка появляется с подписью

/* ---------- Доска ---------- */
const canGrab = (sq) => !following && view === null && !reviewer?.on && (edit
  ? !!edit.pieces[sq]
  : !asking && !botTurn() && board.pieces[sq]?.[0] === game.turn && !status().over);
/** Партию заканчивают и правила, и договорённость с ботом. */
const status = () => (bot?.end ? { over: true, ...bot.end } : pageOver() || game.status());

/** Сторону выбирают перед партией с ботом, дальше она не меняется. game.side — за кого игрок играет эту партию:
    Restore может вернуть прежнюю, сыгранную за другую сторону. */
function showSide() { for (const i of $('side').querySelectorAll('input')) i.checked = i.value === side; }
function keepSide() {
  if (!bot) return;
  game.side ||= side;
  if (game.side === side) return;
  setSide(game.side);
}
function setSide(value) { side = value; store.set('side', side); showSide(); }
keepSide();

const board = new Board($('board'), {
  grab: canGrab,
  lift: (sq) => { if (!edit) { selected = sq; draw(); } },
  tap: (sq) => { if (!reviewer.on) (edit ? tapEdit : tapPlay)(sq); },
  drop: (from, to, code) => (edit ? dropEdit(from, to, code, to) : dropPlay(from, to)),
  sketch: () => !inExtension && !edit,
});

const engine = new Engine({ onFail: showFailure });
const rater = new EnginePool({ onFail: () => { rating = null; rateMoves(); } }); // значки всей партии сразу, см. rateGame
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
    if (bot) { bot.on = false; saveBot(); bot = null; } // просили лучшие ходы, а не партию
    game = new Game(fen);
    side = view;
    store.set('side', side);
    showSide();
    positionChanged();
    scrollTo({ top: 0 });
  },
});

/* ---------- Игра ---------- */
function tapPlay(sq) {
  if (asking || following || view !== null) return;
  if (selected && selected !== sq && game.legal(selected).some((m) => m.to === sq)) {
    tryMove(selected, sq);
    return;
  }
  selected = sq !== selected && canGrab(sq) ? sq : null;
  draw();
}

function dropPlay(from, to) {
  if (following) return;
  if (view !== null) { selected = null; draw(); return; } // пока фигуру несли, на доске открыли прошлый ход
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
  if (asking || following || bot?.end) return;
  if (ticking() && bot.clock.flag(performance.now())) { tickClock(); return; } // время вышло раньше хода
  if (!game.play(uci)) return;
  stopAuto();
  if (bot?.clock && !bot.clockDone) { bot.clock.press(performance.now()); saveBot(); }
  previous = null;
  played = game.last;
  moveSound(dropped);
  positionChanged({ capture: true, dropped });
  celebrate();
}

/** Мат на доске: свой — салют, чужой — тусклые бумажки. */
function celebrate() {
  if (game.last.san.endsWith('#')) (game.last.color === side ? salute : lament)($('board'), 200);
}

/** Стук в момент, когда фигура встаёт на клетку; донесённая мышью уже стоит. */
function moveSound(dropped, move = game.last) {
  const { san, from, to, color } = move;
  const ride = dropped || calm.matches ? 0 : slideTime(from.charCodeAt(0) - to.charCodeAt(0), from[1] - to[1]);
  playSound(soundOf(san, move === game.last && status().over, color === side), ride * .8);
}

/** Партия идёт — на сайте шахмат или на часах с ботом: ходы можно только смотреть, менять их нельзя. */
const watching = () => following || ticking();
/** Показать позицию после n ходов, не трогая партию. Последняя — это уже сама партия. */
function look(n) {
  if (n < 0 || n > game.cursor || n === (view ?? game.cursor)) return;
  const forward = n === (view ?? game.cursor) + 1;
  view = n === game.cursor ? null : n;
  selected = null;
  peek = '';
  if (forward) moveSound(false, game.moves[n - 1]);
  if (view === null) showTag(tagNow, true);
  draw();
}

function jump(to) {
  if (edit || asking || (externalPlacement && view === null)) return;
  if (watching()) { look(to); return; }
  // С ботом останавливаемся там, где ходит игрок: иначе бот сразу пойдёт сам.
  const n = bot && to >= 0 && to < game.moves.length && turnAt(to) !== side ? to + 1 : to;
  if (n === game.cursor || n < 0 || n > game.moves.length) return;
  const forward = n === game.cursor + 1;
  game.goTo(n);
  if (bot) bot.scores = []; // оценки были для другого продолжения
  if (forward) moveSound();
  positionChanged();
}

/* ---------- Просмотр партии сам собой ---------- */
let auto = null;
function stopAuto() {
  if (!auto) return;
  clearInterval(auto);
  auto = null;
  drawAuto();
}
/** Ход за ходом до конца; с последней позиции — сначала. */
function startAuto() {
  if (stepTo(1) === null) jump(0);
  auto = setInterval(() => {
    const n = edit || asking || reviewer.on ? null : stepTo(1);
    if (n !== null) jump(n);
    if (n === null || stepTo(1) === null) stopAuto();
  }, 900);
  drawAuto();
}
function drawAuto() {
  const b = $('auto');
  b.classList.toggle('on', !!auto);
  b.setAttribute('aria-label', auto ? 'Pause' : 'Play');
}
/** Последняя позиция: в идущей партии — текущая. */
const lastMove = () => jump(watching() ? game.cursor : game.moves.length);

/** keep — позиция та же, и прошлый ход, который смотрят, остаётся на доске. */
function positionChanged(motion, keep = null) {
  if (view !== null) motion = undefined; // на доске была другая позиция: это не один ход
  view = keep;
  selected = null;
  stopSalute();
  if (bot) { bot.hinted = false; hush(); }
  if (!following) store.set('game', game.serialize());
  if (!practice()) rateKnown(); // restore classifications for synchronized as well as local moves
  think();
  draw(motion);
}

/* ---------- Анализ: ровно три лучших хода ---------- */
function think() {
  const epoch = ++analysisEpoch;
  lines = null;
  failed = false;
  $('play').className = 'panel';
  if (!canAnalyze()) { engine.cancel(); return; }
  rateGame();
  if (status().over) {
    engine.cancel();
    if (game.status().over) evals.set(posKey(game.cursor), { share: overShare(game.status()), lines: [] });
    rateMoves();
    return;
  }

  if (practice()) { engine.cancel(); if (botTurn()) moveBot(); return; }

  // С ботом не заставляем ждать, а единственный ход и обдумывать незачем.
  const time = game.legalCount === 1 ? 500 : bot ? 1000 : movetime;
  const key = `${time}|${band()}|${game.start}|${game.uciMoves.join(' ')}`;
  if (cache.has(key)) {
    engine.cancel(); lines = cache.get(key);
    const rated = lines.map(l => ({uci:l.uci, share:whiteShare(l.score)}));
    if (rated.length) evals.set(posKey(game.cursor), {share:rated[0].share, lines:rated});
    rateMoves(); if (botTurn()) moveBot(); return;
  }

  const { fen, turn } = game;
  const pos = posKey(game.cursor);
  const current = () => epoch === analysisEpoch && canAnalyze() && game.fen === fen;
  const toLines = (raw) => raw.map((i) => ({
    uci: i.pv[0],
    from: i.pv[0].slice(0, 2),
    to: i.pv[0].slice(2, 4),
    depth: i.depth,
    score: whiteScore(i, turn),
    san: lineToSan(fen, i.pv),
  }));
  // Ходы показываем один раз, когда движок досчитал: при 3 и 5 с они не появляются раньше и не меняются на глазах.
  $('play').classList.add('busy');
  setTag('Analyzing');
  engine.analyze({
    fen: game.start,
    moves: game.uciMoves,
    count: Math.min(band() ? PICK_FROM : HINTS, game.legalCount),
    movetime: time,
    onProgress: (depth) => {
      if (current()) setTag(`Depth ${depth}…`);
    },
    onDone: (raw) => {
      if (!current() || !raw.length) return;
      lines = toLines(raw);
      if (cache.size > 300) cache.delete(cache.keys().next().value);
      cache.set(key, lines);
      remember(pos, raw, turn);
      $('play').className = 'panel';
      drawHints();
      rateMoves();
      if (botTurn()) moveBot();
    },
  });
}

/* ---------- Бот ---------- */
const practice = () => !!bot && !bot.learn;
const botTurn = () => !!bot && game.turn !== side;
const turnAt = (n) => game.fenAt(n).split(' ')[1];
/** Куда ведут Previous move и Next move. С ботом без часов — на целый ход, к позиции, где снова ходит игрок; null — некуда. */
function stepTo(dir) {
  if (watching()) {
    const to = (view ?? game.cursor) + dir;
    return to < 0 || to > game.cursor ? null : to;
  }
  const total = game.moves.length;
  let n = game.cursor + dir;
  if (bot && n >= 0 && n < total && turnAt(n) !== side) n += dir;
  return n < 0 || n > total ? null : n;
}

function saveBot() {
  const clock = bot.clock && { ...bot.clock.snapshot(performance.now()), done: bot.clockDone };
  store.set('bot', { on: bot.on !== false, learn: bot.learn, level: bot.level, parked: bot.parked?.serialize(), end: bot.end, control: bot.control, clock });
}

/* ---------- Часы ---------- */
/** Часы идут, пока партия не кончилась; ходы в это время только смотрят (см. look). */
const ticking = () => !!bot?.clock && !bot.clockDone && !status().over;
/** Новые часы для новой партии: первой ходит та сторона, что и на доске. */
function resetClock(control = bot.control) {
  Object.assign(bot, timer(control));
  if (bot.clock) bot.clock.turn = game.turn;
}
let ticker = null;
/** Пустить время того, чей ход. Стоят до первого хода и пока бот думает о ничьей; в другой вкладке идут дальше. */
function syncClock() {
  const c = bot?.clock;
  if (c) {
    const now = performance.now();
    if (!bot.clockDone && status().over) { c.stop(now); bot.clockDone = true; saveBot(); }
    if (ticking() && game.moves.length && !bot.pondering) c.run(game.turn, now);
    else c.stop(now);
  }
  const live = !!c?.running;
  if (live !== !!ticker) { clearInterval(ticker); ticker = live ? setInterval(tickClock, 100) : null; }
  drawClock();
}
function tickClock() {
  const now = performance.now();
  const loser = ticking() && bot.clock.flag(now);
  if (loser) { timeUp(loser); return; }
  // Своё время на исходе — один раз за партию тихий сигнал
  if (!bot.lowWarned && bot.clock.running && bot.clock.turn === side && bot.clock.remaining(side, now) < LOW) {
    bot.lowWarned = true;
    playSound('lowtime');
  }
  drawClock();
}
/** Флаг: победа сопернику, а если ему нечем поставить мат — ничья. */
function timeUp(loser) {
  const winner = loser === 'w' ? 'b' : 'w';
  const sound = loser === side ? 'flag' : undefined; // у игрока кончилось время — звонок часов
  if (!canMate(parseBoard(game.fen.split(' ')[0]), winner)) finish({ title: 'Draw', note: 'Time out, not enough pieces to win', share: 0.5, flag: loser }, undefined, sound);
  else finish({ title: `${SIDES[winner]} wins`, note: loser === side ? 'You ran out of time' : 'The bot ran out of time', share: winner === 'w' ? 1 : 0, flag: loser }, loser !== side, sound);
  for (const el of clockEls(loser === side ? 'You' : 'Bot')) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
}
const clockEls = (who) => [$(`clock${who}`), $(`strip${who}`)];
function drawClock() {
  const c = bot?.clock;
  $('clocks').hidden = !c;
  $('board').parentElement.classList.toggle('timed', !!c && !reviewer.on);
  if (!c) return;
  const now = performance.now();
  const live = ticking();
  const { base } = CONTROLS[bot.control];
  const over = status().over;
  for (const [who, color] of [['Bot', side === 'w' ? 'b' : 'w'], ['You', side]]) {
    const ms = c.remaining(color, now);
    const text = formatClock(ms);
    for (const el of clockEls(who)) {
      const img = el.querySelector('img');
      if (img.getAttribute('src') !== `pieces/${color}K.svg`) img.src = `pieces/${color}K.svg`;
      const b = el.querySelector('b');
      if (b.textContent !== text) b.textContent = text;
      if (!el.querySelector('.ring')) el.insertAdjacentHTML('afterbegin', '<svg class="ring" aria-hidden="true"><rect pathLength="100"/><rect pathLength="100"/></svg>');
      const ring = el.querySelector('.ring rect + rect'); // рамка убывает вместе со временем
      ring.style.strokeDashoffset = 100 - Math.min(100, (100 * Math.max(0, ms)) / base);
      ring.style.opacity = ms > 0 ? '' : '0'; // у пустой линии остаётся круглый конец — точка
      el.classList.toggle('on', live && game.turn === color);
      el.classList.toggle('low', ms < LOW);
      el.classList.toggle('out', bot.end?.flag === color);
      el.classList.toggle('done', over); // партия кончилась — рамки убывания больше не нужны
    }
  }
}

/** Выбор идёт на месте нижних кнопок. botSetup — все настройки партии с ботом сразу (режим, уровень, сторона, часы),
    Start её начинает; New game открывает их снова. null — выбора нет. */
let choosing = null;
const TALK = ['resignAsk', 'drawAsk']; // вопросы во время партии с ботом стоят на том же месте
/** Вопрос над кнопками выбора. Ничью предлагает сам бот — его слова уже на экране. */
const ASK = { botSetup: 'Practice with a bot', resignAsk: 'Resign this game?' };
function choose(step) {
  const fits = step === 'botSetup' ? !bot || status().over : !!bot === TALK.includes(step);
  if (step && (!fits || asking || following || edit || reviewer.on)) return;
  choosing = step;
  if (step === 'botSetup') fillSetup();
  drawBot();
  const box = $(step || 'setup');
  (box.querySelector('.main') || box.querySelector('button:not([hidden])')).focus({ preventScroll: true });
}

/* ---------- Настройки партии с ботом ---------- */
const SETUP = ['botMode', 'botLevel', 'botSide', 'botClock'];
const picked = (name) => $(`${name}Line`).querySelector(':checked')?.value;
/** Прошлый выбор; сторону — ту, за которую играли. */
function fillSetup() {
  const saved = store.get('practice') || {};
  const want = { botMode: saved.mode, botLevel: saved.level, botSide: side, botClock: saved.control };
  for (const name of SETUP) {
    const inputs = [...$(`${name}Line`).querySelectorAll('input')];
    (inputs.find((i) => i.value === want[name]) || inputs[0]).checked = true;
  }
}
function startSetup() {
  if (asking || following || choosing !== 'botSetup') return;
  const learn = picked('botMode') === 'learn';
  const level = picked('botLevel');
  const control = picked('botClock'); // часы можно и в учёбе
  store.set('practice', { mode: picked('botMode'), level, control });
  setSide(picked('botSide'));
  choosing = null;
  if (bot) newBotGame(control, learn, level); else startBot(level, learn, control);
  choose(null);
}

function startBot(level, learn, control = null) {
  if (asking || following || edit || reviewer.on || bot) return;
  const used = game.moves.length || game.start !== START_FEN;
  bot = { learn, level, hinted: false, parked: used ? game : null, ...freshTalk() };
  game = new Game(game.start); // расставленную позицию тоже можно разыграть с ботом
  resetClock(control);
  keepSide();
  previous = null;
  saveBot();
  positionChanged();
}

function stopBot() {
  if (asking || !bot) return;
  const { parked } = bot;
  bot.on = false;
  saveBot();
  bot = null;
  // Сыгранная партия остаётся на доске, прежнюю вернёт Restore.
  if (game.moves.length) previous = parked;
  else if (parked) game = parked;
  positionChanged();
}

function moveBot() {
  const epoch = analysisEpoch;
  const began = performance.now();
  const { count, depth, sight } = PLAYERS[bot.level];
  const { fen, last, cursor: ply } = game;
  const answer = (deep, all) => {
    const [best] = deep;
    const left = bot.clock ? bot.clock.remaining(game.turn, performance.now()) : null;
    const { level, form, style, scores } = bot;
    const uci = humanMove({ fen, deep, seen: all.at(sight), level, form, style, last, own: game.moves[ply - 2], ply, scores, left });
    const pause = thinkTime({ deep, last, ply, left });
    setTimeout(() => {
      if (epoch !== analysisEpoch || !canAnalyze() || !botTurn()) return;
      const score = best.type === 'mate' ? Math.sign(best.value) * 10_000 : best.value;
      bot.scores.push(score);
      const wish = botWish({ scores: bot.scores, level: bot.level, plies: game.moves.length });
      if (wish === 'resign') { finish({ title: 'Bot resigned', note: side === 'w' ? 'White wins' : 'Black wins', share: side === 'w' ? 1 : 0 }, true); return; }
      play(uci);
      // Предлагает ничью сам: в долгой ровной партии или при повторении, если ему не лучше.
      const claim = game.status().note && score <= 0;
      if (status().over || !(wish === 'draw' || claim) || game.cursor - bot.offered < 20) return;
      bot.offered = game.cursor;
      bot.said = { title: 'Bot offers a draw', text: 'Accept it, or just make your move to play on.' };
      choosing = 'drawAsk';
      drawBot();
    }, Math.max(0, pause - (performance.now() - began))); // мгновенный ответ сбивает с толку
  };
  engine.analyze({
    fen: game.start, moves: game.uciMoves, count: Math.min(count, game.legalCount), depth, movetime: 1000,
    onProgress() {},
    onDone: (deep, all) => { if (epoch === analysisEpoch && botTurn()) answer(deep, all); },
  });
}

/** Реплики и предложение ничьей относятся к одной позиции: любой ход их снимает. Вопрос о сдаче ответ бота переживает. */
function hush() {
  bot.said = null;
  bot.pondering = false;
  if (choosing === 'drawAsk' || (choosing === 'resignAsk' && status().over)) choosing = null;
}

/** Партия кончилась без мата. won — победил ли игрок; у ничьей его нет. sound — свой звук вместо обычного. */
function finish(end, won, sound) {
  bot.end = end;
  stopAuto();
  view = null;
  hush();
  bot.hinted = false;
  selected = null;
  saveBot();
  playSound(sound || (won === undefined ? 'draw' : won ? 'win' : 'resign'));
  think();
  draw();
  if (won !== undefined) (won ? salute : lament)($('board'));
}

/** Просить снова можно через три своих хода; повторение и правило 50 ходов — в любой момент. */
const canAskDraw = () => !botTurn() && !bot.pondering
  && (!!game.status().note || bot.asked === null || game.cursor < bot.asked || game.cursor >= bot.asked + 6);

function askDraw() {
  if (!bot || status().over || asking || !canAskDraw()) return;
  const claim = game.status().note;
  if (claim) { finish({ title: 'Draw', note: claim.split(':')[0], share: 0.5 }); return; }
  const epoch = ++analysisEpoch;
  const began = performance.now();
  bot.asked = game.cursor;
  bot.pondering = true;
  bot.said = { title: 'Draw offered', text: 'The bot is thinking about it…' };
  draw();
  engine.analyze({
    fen: game.start, moves: game.uciMoves, count: 1, movetime: 600, // в полную силу: решение честное на любом уровне
    onProgress() {},
    onDone: (raw) => setTimeout(() => {
      if (epoch !== analysisEpoch || !bot || !canAnalyze()) return;
      const white = whiteShare(whiteScore(raw[0], game.turn));
      const answer = judgeDraw({ share: side === 'w' ? 1 - white : white, plies: game.cursor, men: Object.keys(parseBoard(game.fen.split(' ')[0])).length });
      if (answer.yes) { finish({ title: 'Draw', note: 'By agreement', share: 0.5 }); return; }
      bot.pondering = false;
      bot.said = { title: 'Draw declined', text: answer.text };
      if (bot.learn) think(); // вернуть прерванный анализ
      draw();
    }, Math.max(0, 900 - (performance.now() - began))),
  });
}

function newBotGame(control = bot?.control, learn = bot?.learn, level = bot?.level) {
  if (asking || !bot) return;
  previous = game.moves.length ? game : null;
  game = new Game(game.start);
  keepSide();
  Object.assign(bot, freshTalk(), { learn, level });
  resetClock(control);
  saveBot();
  positionChanged();
}

function drawBot() {
  const { over } = status();
  if (choosing === 'botSetup' && bot && !over) choosing = null; // вернулись в партию — настройки прежние
  $('ask').hidden = !ASK[choosing];
  $('ask').textContent = ASK[choosing] || '';
  const setting = !!choosing && !TALK.includes(choosing); // настраиваем партию: прочие настройки не отвлекают
  $('prefs').hidden = !!bot || setting; // сторону выбирают до партии, время нужно только подсказкам
  // Следим за доской на странице: кто внизу, за того и играем — выбирать сторону не нужно.
  $('prefs').classList.toggle('single', following);
  $('setup').hidden = !!choosing;
  for (const id of ['botSetup', ...TALK]) $(id).hidden = choosing !== id;
  for (const id of ['bot', 'botStop']) $(id).hidden = !bot;
  $('botHint').hidden = !bot?.learn || over;
  for (const id of ['botDraw', 'botResign']) $(id).hidden = !bot || over;
  $('botNew').hidden = !bot || !over;
  // Разбор — после партии; в расширении — только когда есть ходы
  $('openReview').hidden = (!!bot && !over) || (following && pagePlaying) || (inExtension && !gameToReview());
  for (const id of ['playBot', 'edit']) $(id).hidden = !!bot;
  $('eval').classList.toggle('off', practice());
  if (!bot) return;
  $('botCoach').hidden = !bot.learn && !bot.said;
  $('botDraw').disabled = !canAskDraw();
  $('botDraw').title = canAskDraw() || botTurn() || bot.pondering ? 'Offer the bot a draw' : 'You can ask again in a few moves';
  $('botHint').disabled = botTurn();
  $('botHint').setAttribute('aria-pressed', bot.hinted);
  drawCoach();
}

/** Слова о последнем ходе игрока; реплика бота важнее. */
function drawCoach() {
  if (bot?.said) {
    $('botIcon').innerHTML = '';
    $('botTitle').textContent = bot.said.title;
    $('botText').textContent = bot.said.text;
    return;
  }
  if (!bot?.learn) return;
  const n = game.last?.color === side ? game.cursor : game.cursor - 1;
  const m = game.moves[n - 1]?.color === side ? game.moves[n - 1] : null;
  const said = coach(m, m && evals.get(posKey(n - 1)), !ticking());
  const r = m && RATINGS[m.rating];
  $('botIcon').innerHTML = r ? `<em style="background:${r.color}">${ratingIcon(r)}</em>` : '';
  if (m) $('botTitle').innerHTML = sanHtml(m.san, m.color) + said.title.slice(m.san.length);
  else $('botTitle').textContent = said.title;
  $('botText').textContent = said.text;
}

/* ---------- Оценка сделанных ходов ---------- */
const posKey = (n) => game.keyAt(n);
const overShare = (status) => status.share ?? (status.title === 'Checkmate' ? (game.turn === 'w' ? 0 : 1) : 0.5);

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
        recapture: game.moves[i - 1]?.to === m.to, reply: after?.lines[0]?.uci,
      });
    }
    if (!m.rating && missing === null) {
      const scored = after || before?.lines.some((l) => l.uci === m.uci);
      missing = !before ? i : scored ? i - 1 : i + 1;
    }
  }
  return missing;
}

let rating = null; // позиции, которые сейчас считает rater
/** Партию открыли целиком: её ходы оценивают несколько движков сразу и с тем же запасом, что в Game Review.
    Один-два новых хода оценит и основной движок. */
function rateGame() {
  if (!canAnalyze() || practice()) return;
  rateKnown();
  const need = new Map();
  for (let i = 0; i < game.cursor; i++) {
    if (game.moves[i].rating) continue;
    for (const n of [i - 1, i, i + 1]) if (n >= 0 && !evals.has(posKey(n))) need.set(posKey(n), n);
  }
  if (rating && [...need.keys()].every((key) => rating.has(key))) return; // уже считаются
  if (need.size < 4) { stopRating(); return; }
  const mine = rating = new Set(need.keys());
  const uci = game.uciMoves;
  const jobs = [];
  for (const [key, n] of need) {
    const past = new Game(game.fenAt(n));
    if (!past.legalCount) { evals.set(key, { share: n === game.cursor ? overShare(game.status()) : 0.5, lines: [] }); mine.delete(key); continue; }
    jobs.push({
      fen: game.start, moves: uci.slice(0, n), count: Math.min(2, past.legalCount), ...LIMIT,
      onDone: (raw) => {
        if (rating !== mine) return;
        if (raw.length && !evals.has(key)) remember(key, raw, past.turn);
        mine.delete(key);
        if (!mine.size) { stopRating(); rateMoves(); return; }
        mine.frame ||= requestAnimationFrame(() => { mine.frame = 0; if (rating === mine && canAnalyze()) { rateKnown(); drawMoves(); drawBadge(); } });
      },
    });
  }
  rater.run(jobs.reverse()); // последние ходы видны первыми
}
function stopRating() { if (rating) { rating = null; rater.close(); } }

/** Обновляет значки, а недостающий анализ досчитывает в фоне. */
function rateMoves() {
  if (!canAnalyze() || practice()) return;
  const missing = rateKnown();
  drawMoves();
  drawBadge();
  drawCoach();
  if (missing === null || missing < 0 || rating) return;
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
  const m = view === null ? game.last : game.moves[view - 1];
  if (!m?.rating || practice()) { board.badge(null); return; }
  board.badge({ sq: m.to, ...RATINGS[m.rating], icon: ratingIcon(RATINGS[m.rating]) }, m === played);
  if (m === played) played = null;
}

/* ---------- Отрисовка ---------- */
function draw(motion = {}) {
  if (externalPlacement && view === null) {
    board.render({pieces: externalPlacement.pieces || parseBoard(game.fen.split(' ')[0]), side, selected:null, targets:[]});
    board.arrows([]); $('hints').textContent='';
    // Keep a verified history during transient DOM animations; avoid clearing the
    // move list behind drawMoveList's render cache.
    if (externalSession !== null) { drawMoves(); drawBadge(); }
    else { drawMoveList($('moves'), {start: START_FEN, moves: [], cursor: 0, onJump: jump}); board.badge(null); }
    for (const id of ['start','undo','auto','redo','end','restart']) $(id).disabled=true;
    showTag('Waiting for verified position');
    $('alert').hidden=true; $('note').hidden=true; setTitle('Board synchronization');
    if (externalSession === null) {
      $('oddsW').textContent = $('oddsB').textContent = '–';
      $('eval').style.setProperty('--w', 0.5);
    }
    $('eval').classList.toggle('flip', side === 'b');
    $('eval').title = 'Waiting for verified position'; $('eval').setAttribute('aria-label', 'Waiting for verified position');
    drawBot(); // кнопки под доской тоже знают, что позиция ещё не проверена (разбора нет)
    return;
  }
  if (edit) { drawEditor(); return; }
  const past = view === null ? null : new Game(game.fenAt(view));
  const { fen, check } = past || game;
  const last = past ? game.moves[view - 1] : game.last;
  const pieces = parseBoard(fen.split(' ')[0]);
  board.render({
    pieces, side, motion, selected, last,
    check: check?.king,
    mate: !!last?.san.endsWith('#'),
    flagged: !past && bot?.end?.flag && game.cursor === game.moves.length ? Object.keys(pieces).find((sq) => pieces[sq] === `${bot.end.flag}K`) : null,
    attackers: check?.attackers,
    targets: selected ? game.legal(selected).map((m) => m.to) : [],
  });
  drawBot();
  drawHints();
  drawMoves();
  drawBadge();
  $('start').disabled = (view ?? game.cursor) === 0;
  $('undo').disabled = stepTo(-1) === null;
  $('redo').disabled = $('end').disabled = stepTo(1) === null;
  $('auto').disabled = !(watching() ? game.cursor : game.moves.length);
  $('restart').disabled = watching() || // идущую партию не переигрывают
    (!previous && !game.moves.length && game.start === START_FEN);
  $('restart').dataset.tip = previous ? 'Restore' : 'Restart';
  $('restart').setAttribute('aria-label', $('restart').dataset.tip);
  $('restart').classList.toggle('back', !!previous);
  syncClock();
}

/** Смотрят прошлый ход: подсказки относятся к текущей позиции, поэтому их нет. */
function drawPast() {
  shown = null;
  $('hints').textContent = '';
  board.arrows([]);
  $('alert').hidden = true;
  $('note').hidden = true;
  showTag('Viewing an earlier move');
  const known = evals.get(posKey(view));
  if (known) setEval(known.share, 'Evaluation of this position');
}

/** quiet — ходы той же позиции уточнились: показываем новые без анимации, а если сменились только оценки, меняем цифры. */
function drawHints(quiet = false) {
  if (view !== null) { drawPast(); return; }
  if (failed) { showFailure(); return; }
  const state = status();
  const notes = state.note ? [state.note] : [];
  const box = $('hints');
  const level = band();
  // Под уровень — три хода, которые сыграл бы игрок этого уровня; иначе — три лучших хода движка.
  const visible = !canHint() || !lines ? null : level ? pickHints(lines, game.turn, level, `${hinting?.seed}|${game.fen}|${level}`) : lines.slice(0, HINTS);
  // Уточнились только оценки — ходы не появляются заново.
  const same = (a, b) => a === b || (!!a && !!b && a.length === b.length && a.every((l, i) => l.uci === b[i].uci));
  const changed = !same(visible, shown);
  const fresh = changed && !(quiet && shown);
  const cards = [...box.querySelectorAll('button.hint')];
  const inPlace = quiet && !changed && !!visible && cards.length === visible.length;
  shown = visible;
  if (!inPlace) { box.textContent = ''; peek = ''; }
  if (!inPlace) box.classList.toggle('fresh', !!visible && fresh);
  box.classList.toggle('top', game.turn !== side); // подсказки стоят у стороны того, кто ходит
  setTitle(state.title || (game.turn === 'w' ? 'White moves' : 'Black moves'));

  if (state.over) {
    showTag('Game over');
    setEval(overShare(state), state.note);
  } else if (lines?.length) {
    setTag(`Depth ${lines[0].depth}`);
    if (inPlace) visible.forEach((l, i) => cards[i].update(l));
    else if (visible) visible.forEach((l, i) => box.append(hintCard(l, i)));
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
  if (!state.over && !lines?.length) {
    if (bot) setTag('');
    const known = evals.get(posKey(game.cursor));
    if (known) setEval(known.share, 'Cached evaluation');
    // Keep the previous valid percentage during a brief recalculation.
  }
  $('alert').hidden = !game.check || state.over;
  // Игрок взял фигуру: остаются только её лучшие клетки, без линий.
  const marks = (visible || []).map((l, rank) => ({ ...l, rank }));
  if (!inPlace) board.arrows(selected ? marks.filter((m) => m.from === selected) : marks, fresh && !selected, !!selected);
  $('note').hidden = !notes.length;
  $('note').textContent = notes.join('. ');
}

/** Строка состояния: с ботом важно, чья очередь, а не глубина анализа. */
let tagNow = '';
let peek = ''; // под курсором подсказка: вместо состояния — её продолжение
function setTag(text) {
  tagNow = bot ? (botTurn() ? 'Bot is thinking' : 'Your move') : text;
  if (view === null) showTag(peek || tagNow, !peek);
}
/** withLevel — рядом плашка с уровнем подсказок, если он есть; длинному продолжению хода и сообщениям она мешала бы. */
function showTag(text, withLevel = false) {
  const level = withLevel ? band() : null;
  $('tagText').textContent = text;
  $('hintLevel').textContent = level ? `Hints ${level[0]}–${level[1]}` : '';
  $('hintLevel').hidden = $('levelDot').hidden = !level;
}

function setTitle(text) {
  const h = $('title');
  if (h.textContent === text) return;
  h.textContent = text;
  if (!calm.matches) h.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 350, easing: 'cubic-bezier(.2,.7,.2,1)' });
}

function hintCard(line, i) {
  const [first] = line.san;
  const b = document.createElement('button');
  b.className = `hint n${i + 1}`;
  b.innerHTML = `<span class="hint__n">${i + 1}</span>`
    + `<span class="hint__line"><span class="hint__san${first.san.length > 5 ? ' long' : ''}">${first.san}</span>`
    + '<span class="hint__score"></span></span>';
  b.onclick = () => play(line.uci);
  // Продолжение варианта показываем в строке статуса, чтобы не загромождать полоску.
  let full = '';
  /** Тот же ход посчитан глубже: новая оценка и продолжение. */
  b.update = ({ san, score }) => {
    const text = formatScore(score);
    b.querySelector('.hint__score').textContent = text;
    b.setAttribute('aria-label', `Move ${i + 1}: ${first.san}, evaluation ${text}`);
    const next = san.map((m, n) => (n && !m.num ? m.san : `${m.num} ${m.san}`)).join(' ');
    if (peek && peek === full) showTag(peek = next);
    full = next;
  };
  b.update(line);
  const on = () => { board.highlight(i); showTag(peek = full); };
  const off = () => { board.highlight(null); if (peek === full) { peek = ''; showTag(tagNow, true); } };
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
  drawMoveList($('moves'), { start: game.start, moves: game.moves, cursor: view ?? game.cursor, onJump: jump });
}

function showFailure() {
  if (edit || !canAnalyze()) return;
  if (reviewer.on) return; // у разбора свои движки, а этот перезапустится при возврате к игре
  lines = null;
  failed = true;
  $('play').className = 'panel failed';
  if (view !== null) return; // скажем, когда вернутся к партии
  showTag('Engine not responding');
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
  engine.cancel(); stopRating();
  const [placement, turn, castling] = game.fen.split(' ');
  edit = { pieces: parseBoard(placement), turn, castling, tool: null };
  edit.initial = buildFen(edit);
  selected = null;
  showEditor(true);
  board.clearSketch();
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
  $('eraseText').textContent = erasing ? 'Stop erasing' : 'Erase';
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
  stopRating(); // у разбора свои движки
  if (selected || view !== null) { selected = view = null; draw(); } // выделение не должно остаться под разбором
  ++analysisEpoch; engine.cancel();
  $('eval').classList.remove('off');
  const found = gameToReview();
  reviewer.open(found && { start: found.start, moves: found.moves }, found?.side || side);
  drawClock(); // у разбора своя шкала у доски
};
$('playBot').onclick = () => choose('botSetup');
$('botCancel').onclick = () => choose(null);
$('botStart').onclick = startSetup;
for (const el of [...clockEls('Bot'), ...clockEls('You')]) el.addEventListener('animationend', () => el.classList.remove('shake'));
// Из другой вкладки вернулись: часы сразу показывают, сколько прошло (и замечают флаг); при уходе время сохраняется.
document.addEventListener('visibilitychange', () => { if (!bot?.clock) return; syncClock(); saveBot(); });
addEventListener('pagehide', () => { if (bot?.clock) saveBot(); });
$('botStop').onclick = stopBot;
$('botNew').onclick = () => choose('botSetup');
$('botDraw').onclick = askDraw;
$('botResign').onclick = () => choose('resignAsk');
$('resignNo').onclick = () => choose(null);
$('resignYes').onclick = () => finish({ title: 'You resigned', note: side === 'w' ? 'Black wins' : 'White wins', share: side === 'w' ? 0 : 1 }, false);
$('drawYes').onclick = () => finish({ title: 'Draw', note: 'By agreement', share: 0.5 });
$('drawNo').onclick = () => { bot.said = null; choose(null); };
$('botHint').onclick = () => { bot.hinted = !bot.hinted; selected = view = null; draw(); };
$('edit').onclick = openEditor;
// На телефоне кнопка «Show best moves» закреплена внизу: строку, до которой дошли клавишей Tab, не оставляем под ней.
$('editor').addEventListener('focusin', (e) => {
  const bar = document.querySelector('#editor .row--go');
  if (bar.contains(e.target) || getComputedStyle(bar).position !== 'sticky') return;
  const r = (e.target.closest('label, .line') || e.target).getBoundingClientRect(), g = bar.getBoundingClientRect();
  if (r.right <= g.left || r.left >= g.right) return; // в альбомной ориентации доска стоит сбоку от кнопки
  const over = r.bottom - g.top + 8;
  if (over > 0) scrollBy({ top: over, behavior: 'instant' });
});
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
$('undo').onclick = () => jump(stepTo(-1) ?? game.cursor);
$('redo').onclick = () => jump(stepTo(1) ?? game.cursor);
$('end').onclick = lastMove;
$('auto').onclick = () => (auto ? stopAuto() : startAuto());
// Любое другое действие останавливает показ
for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, (e) => {
  const own = e.target.closest?.('#auto') && (e.type === 'pointerdown' || e.key === 'Enter' || e.key === ' '); // это нажатие самой кнопки
  if (!own) stopAuto();
}, true);
$('restart').onclick = () => {
  if (asking || following) return;
  [game, previous] = previous ? [previous, null] : [new Game(bot ? game.start : START_FEN), game];
  if (bot) { keepSide(); Object.assign(bot, freshTalk()); resetClock(); saveBot(); }
  positionChanged();
};
showSide();
$('side').onchange = (e) => {
  if (following || bot) { showSide(); return; }
  if (reviewer.on) return;
  setSide(e.target.value);
  selected = null; think(); draw();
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
  if (edit || asking || e.target.closest('input')) return;
  if (e.key === 'Home') { e.preventDefault(); jump(0); }
  else if (e.key === 'End') { e.preventDefault(); lastMove(); }
  else if (e.key === 'ArrowLeft') $('undo').click();
  else if (e.key === 'ArrowRight') $('redo').click();
  else if (following) return; // остальное — только для своей партии
  else if (['1', '2', '3'].includes(e.key) && shown?.[e.key - 1]) play(shown[e.key - 1].uci);
  else if (e.key === 'Escape' && choosing) choose(null);
  else if (e.key === 'Escape' && selected) { selected = null; draw(); }
});

trimIcons();
think();
draw();
setTimeout(readBook, 500);


// Synchronization is deliberately separate from the original HTML, CSS and Board renderer.
const SIDES = { w: 'White', b: 'Black' };
const DRAWN = { agreement: 'By agreement', repetition: 'By repetition', material: 'Not enough pieces to checkmate',
  fifty: 'Fifty-move rule', timeout: 'Time out, not enough pieces to win', stalemate: 'Draw: no legal moves' };
/** Партию закончил сайт — сдачей, временем, ничьей или уходом: итог стоит на её последнем ходу. Мат и пат доска видит сама. */
function pageOver() {
  if (!following || !pageEnd || game.cursor !== game.moves.length || game.uciMoves.join(' ') !== pageEnd.key) return null;
  if (game.status().over) return null;
  const { result, reason, loser } = pageEnd;
  if (reason === 'abort') return { over: true, title: 'Game aborted', note: 'No result', share: 0.5 };
  const winner = result === '1-0' ? 'w' : result === '0-1' ? 'b' : null;
  if (!winner) return { over: true, title: reason === 'stalemate' ? 'Stalemate' : 'Draw', note: DRAWN[reason] || 'Game drawn', share: 0.5 };
  const note = `${SIDES[winner]} wins`, share = winner === 'w' ? 1 : 0;
  const title = reason === 'resign' ? `${SIDES[loser || (winner === 'w' ? 'b' : 'w')]} resigned`
    : { timeout: 'Time out', abandon: 'Game abandoned', checkmate: 'Checkmate' }[reason] || 'Game over';
  return { over: true, title, note, share };
}
/** Что сайт сказал о конце партии. Окно итога закрыли — он остаётся, пока на странице та же партия. */
function readPageEnd(result, info) {
  const key = (result.line || game.uciMoves).join(' ');
  const ended = info?.ended;
  if (ended) pageEnd = ended.reason || pageEnd?.key !== key ? { ...ended, key } : { ...pageEnd, result: ended.result || pageEnd.result };
  else if (pageEnd?.key !== key) pageEnd = null;
  const moves = result.line || game.uciMoves;
  const whole = result.line && result.line.join(' ') !== game.uciMoves.join(' ') ? new Game(START_FEN, result.line) : game;
  pagePlaying = !!info?.game && moves.length > 0 && pageEnd?.key !== key && !whole.status().over;
}
function beginFollowing() {
  if (following) return;
  manualState = {game, side, previous};
  view = null;
  following = true;
  if (edit) { edit = null; selected = null; $('board').classList.remove('erasing'); showEditor(false); }
  engine.cancel();
}
function setExternalSide(orientation) {
  if (orientation === 'w' || orientation === 'b') side = orientation;
  showSide();
}
function rememberGame(result, session) {
  const moves = result.line || game.uciMoves;
  if (moves.length) followed = { start: result.line ? START_FEN : game.start, moves, side, session };
  else if (inExtension || (!result.start && followed?.session !== session)) followed = null; // вышли из партии или другая, ходы которой неизвестны
}
/** Что разбирать: партию со страницы, иначе партию на доске, а если она пуста — последнюю со страницы. */
function gameToReview() {
  const own = !following && game.moves.length;
  if (followed && !own && (!following || !externalPlacement || externalSession === followed.session)) return followed;
  return game.moves.length && (!externalPlacement || externalSession !== null) ? { start: game.start, moves: game.moves.map((m) => m.uci), side } : null;
}
function applyPosition(result, orientation, session, info) {
  const wasFollowing = following;
  beginFollowing();
  const same = wasFollowing && externalSession === session;
  externalSession = session;
  externalPlacement = null;
  ++analysisEpoch; engine.cancel();
  const before = game.fen;
  const beforeLine = game.uciMoves.join(' ');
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
  rememberGame(result, session);
  readPageEnd(result, info);
  // На доске анализа ветки меняются постоянно: новой партией они не считаются.
  const record = result.line || (result.start ? result.moves : null);
  if (info?.game && record) store.set('hintGame', hinting = hintGame(hinting, record));
  const ratings = info?.ratings;
  pageRating = ratings?.opponent || ratings?.mine || null;
  previous = null;
  played = advanced ? game.last : null;
  if (advanced) moveSound();
  // Страница шлёт позицию и без нового хода: тогда просмотр прошлых ходов не прерываем.
  const unchanged = same && game.fen === before && game.uciMoves.join(' ') === beforeLine;
  if (!unchanged) stopAuto();
  positionChanged(advanced ? {capture:true} : undefined, unchanged ? view : null);
  if (advanced) celebrate();
}
function applyUnavailable(data) {
  if (data) {
    beginFollowing(); externalPlacement = data; setExternalSide(data.orientation);
    ++analysisEpoch; engine.cancel(); lines = null; selected = null; draw();
  } else if (following) {
    stopAuto(); ++analysisEpoch; engine.cancel(); following = false; view = null; externalPlacement = null; externalSession = null; pageEnd = null; pagePlaying = false; pageRating = null;
    followed = null; // со страницы ушли из партии: её разбор не предлагаем
    if (manualState) { ({game,side,previous} = manualState); manualState = null; }
    setExternalSide(side); selected = null; played = null; think(); draw();
  }
}
// Review owns the existing board and evaluation bar until it is closed.
// Keep only the latest external snapshot; never overwrite a review frame.
// Новая партия на странице важнее: разбор закрывается сам (готовый анализ остаётся в памяти).
function dispatchSync(apply, fresh) {
  if (reviewer.on && !fresh) { deferredSync = apply; return; }
  if (reviewer.on) { deferredSync = null; reviewer.close(() => {}); scrollTo({ top: 0 }); }
  apply();
}
// Only the extension has this module; the site runs without it.
if (inExtension) {
  import('../recognition/panel.js').then(({ connectRecognition }) => connectRecognition(
    (result, orientation, session, fresh, info) => dispatchSync(() => applyPosition(result, orientation, session, info), fresh),
    (data) => dispatchSync(() => applyUnavailable(data)),
  ));
}

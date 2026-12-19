// Экран разбора партии: загрузка, анализ, отчёт и просмотр по ходам.
import { EnginePool } from './engine.js';
import { calm, slideTime } from './board.js';
import { trimIcons } from './icons.js';
import { loadGame, readInput } from './import.js';
import { drawMoveList, sanHtml } from './movelist.js';
import { parseBoard } from './position.js';
import { ratingIcon, RATINGS } from './rating.js';
import { PHASES, REPORT, Review } from './review.js';
import { lament, salute, stopSalute } from './salute.js';
import { playSound, soundOf } from './sound.js';

const $ = (id) => document.getElementById(id);
const VIEWS = ['load', 'wait', 'report', 'steps'];
const LINES = 2; // второй вариант нужен, чтобы узнать единственный сильный ход
export const LIMIT = { nodes: 100_000, movetime: 5000 }; // по узлам, а не по времени: оценки одинаковы на любом устройстве; больше узлов почти не уточняют, а телефон ждёт
const TICKING = { every: 140, volume: 0.45 }; // звуки во время анализа: не чаще, мс, и тише обычных ходов
const DOTS = ['brilliant', 'great', 'tricky', 'mistake', 'miss', 'missedWin', 'blunder'];
const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 12.5l3.7 3.7 7.3-8"/></svg>';
const BACK = 'M14.5 6l-6 6 6 6';
const CLEAR = 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM9 9l6 6M15 9l-6 6'; // крестик в круге: очистить поле
const CROSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.5v6.5M12 17v.1"/></svg>';
const badge = (rating) => `<em style="background:${RATINGS[rating].color}">${ratingIcon(RATINGS[rating])}</em>`;

export class Reviewer {
  /** setEval(share, label, side) рисует шкалу, onClose возвращает к игре, onPosition(fen, side) ставит позицию на доску. */
  constructor({ board, setEval, onClose, onPosition }) {
    Object.assign(this, { board, setEval, onClose, onPosition, on: false, view: null, review: null });
    this.pool = new EnginePool({ onFail: () => this.fail() });
    this.finished = new Map(); // уже открытые партии: второй раз ждать анализа не нужно

    $('review-load').onsubmit = (e) => { e.preventDefault(); this.load(); };
    // Поле пустое — Back: назад к разбору или к игре. Что-то вставлено — Clear: очистить и вставить другое.
    // Клавиатура телефона открыта — нажатие не снимает фокус с поля, и она не мигает; закрыта — Clear её не открывает.
    $('reviewCancel').addEventListener('pointerdown', (e) => { if (document.activeElement === $('source')) e.preventDefault(); });
    $('reviewCancel').onclick = (e) => {
      if (!$('source').value) { if (this.review) this.resume(); else this.close(); return; }
      $('source').value = '';
      this.link = null;
      this.recognize();
      if (!e.detail) $('source').focus({ preventScroll: true }); // нажали с клавиатуры: вернуться в поле
    };
    for (const b of document.querySelectorAll('[data-review-close]')) b.onclick = () => this.close();
    $('reviewOther').onclick = () => this.ask();
    $('reviewStart').onclick = () => { this.at = 0; this.show('steps'); this.go(1); };
    $('reviewTools').onchange = (e) => {
      if (e.target.value === 'report') this.show('report');
      else $('reviewStart').click();
    };
    $('source').oninput = () => this.recognize();
    $('source').onkeydown = (e) => {
      // Одна строка — ссылка или FEN: Enter сразу открывает. Shift + Enter — новая строка.
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing || $('source').value.includes('\n')) return;
      e.preventDefault();
      if (!$('reviewGo').disabled) this.load();
    };
    document.addEventListener('paste', (e) => { // Ctrl + V работает и мимо поля
      if (!this.on || this.view !== 'load' || e.target === $('source')) return;
      const text = e.clipboardData?.getData('text');
      if (text) { e.preventDefault(); $('source').value = text; this.recognize(); }
    });
    $('reviewSide').onchange = (e) => this.turn(e.target.value);
    $('reviewBack').onclick = () => this.back();
    $('reviewNext').onclick = () => this.go(this.at + 1);
    $('reviewRetry').onclick = () => this.resume();
    $('scrub').oninput = (e) => { if (this.view !== 'steps') this.show('steps'); this.go(Number(e.target.value)); };
  }

  /** game — партия с доски или null: тогда сразу просим ссылку или PGN. */
  open(game, side) {
    this.on = true;
    this.side = side;
    this.pool.start();
    $('play').hidden = true;
    $('hints').hidden = true;
    $('review').hidden = false;
    this.board.arrows([]);
    this.board.badge(null);
    if (game) this.begin(game);
    else this.ask();
  }

  close(then = this.onClose) {
    this.on = false;
    stopSalute();
    this.review = null;
    this.pool.close();
    $('review').hidden = true;
    $('play').hidden = false;
    $('hints').hidden = false;
    then();
  }

  show(view) {
    const { review } = this;
    this.view = view;
    for (const v of VIEWS) $(`review-${v}`).hidden = v !== view;
    $('reviewTools').hidden = view === 'load' || view === 'wait';
    for (const i of $('reviewTools').querySelectorAll('input')) i.checked = i.value === view;
    $('graph').hidden = view === 'load';
    $('reviewMoves').hidden = view !== 'steps';
    if (view === 'report') {
      this.at = review.moves.length;
      this.drawReport();
    }
    this.draw();
    scrollTo({ top: 0 }); // доска снова перед глазами
  }

  /* ---------- Загрузка ---------- */
  ask() {
    this.pool.stop();
    this.show('load');
    for (const i of $('reviewSide').querySelectorAll('input')) i.checked = i.value === this.side;
    this.recognize();
    if (matchMedia('(pointer: fine)').matches) $('source').focus({ preventScroll: true });
  }

  /** Выбор стороны сразу поворачивает доску. */
  turn(side) {
    this.side = side;
    this.board.turn(side);
    $('eval').classList.toggle('flip', side === 'b');
  }

  /** Сразу говорит, что вставили, и называет кнопку по делу. Партию по ссылке открывает заранее. */
  recognize() {
    const text = $('source').value;
    clearTimeout(this.typing);
    let found = null;
    let error = '';
    try { found = readInput(text); } catch (e) { error = e.message; }
    $('reviewGo').disabled = !found;
    if (found?.load) {
      this.say('busy', `Opening the ${found.what}`, 'One moment');
      this.typing = setTimeout(() => this.fetch(text, found.what), this.link?.text === text ? 0 : 300);
    } else if (found) this.accept(found);
    else if (error) this.say('bad', 'This can’t be opened', error);
    else this.say('', '', 'On Chess.com: open the finished game, Share, PGN, copy the text.');
    if (!found?.fen) $('reviewGoText').textContent = 'Review game';
    this.cancelAs(text ? 'clear' : 'back');
  }

  /** Вторая кнопка формы: Back или Clear, со своим значком. */
  cancelAs(mode) {
    const b = $('reviewCancel');
    if (b.dataset.mode === mode) return;
    b.dataset.mode = mode;
    const [path, label] = mode === 'clear' ? [CLEAR, 'Clear'] : [BACK, 'Back'];
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg><span>${label}</span>`;
    trimIcons(b);
  }

  /** Партия по ссылке: скачивается один раз, кнопка «Review game» берёт уже готовую. */
  async fetch(text, what) {
    if (this.link?.text !== text) this.link = { text, game: loadGame(text) };
    const { link } = this;
    const current = () => this.view === 'load' && $('source').value === text;
    try {
      const found = await link.game;
      if (current()) this.accept(found, what);
    } catch (e) {
      if (this.link === link) this.link = null; // следующая попытка скачает заново
      if (current()) this.say('bad', 'This link can’t be opened', e.message);
    }
  }

  accept(found, what) {
    $('reviewGoText').textContent = found.fen ? 'Show best moves' : 'Review game';
    if (found.fen) { this.say('ok', 'Position ready', 'It will open on the board.'); return; }
    const count = Math.ceil(found.moves.length / 2);
    this.say('ok', what ? `${what} loaded` : 'Game ready', [
      found.white !== 'White' && `${found.white} vs ${found.black}`, `${count} ${count === 1 ? 'move' : 'moves'}`, found.result,
    ].filter(Boolean).join(', '));
  }

  /** mood: ok — галочка, busy — ожидание, bad — ошибка, пусто — обычная подсказка. */
  say(mood, title, text) {
    const key = [mood, title, text].join('|');
    const box = $('found');
    if (box.dataset.key === key) return; // не повторять анимацию на каждую букву
    box.dataset.key = key;
    box.className = `found ${mood}`;
    box.innerHTML = mood && `<i>${{ ok: TICK, bad: CROSS }[mood] || ''}</i><b></b>`;
    if (mood) box.querySelector('b').textContent = title;
    const p = document.createElement('span');
    p.textContent = text;
    box.append(p);
  }

  async load() {
    const { side } = Object.fromEntries(new FormData($('review-load')));
    const text = $('source').value;
    $('reviewGo').disabled = true;
    try {
      const found = await (this.link?.text === text ? this.link.game : loadGame(text));
      if (!this.on || this.view !== 'load') return; // пока грузили, экран закрыли
      if (found.fen) { this.close(() => this.onPosition(found.fen, side)); return; }
      this.side = side;
      this.begin(found);
    } catch (e) {
      this.link = null;
      this.say('bad', 'This can’t be opened', e.message);
    } finally {
      $('reviewGo').disabled = false;
    }
  }

  /* ---------- Анализ ---------- */
  begin(game) {
    const key = [game.start, game.moves, game.white, game.black].join('|');
    this.review = this.finished.get(key) || new Review(game);
    if (this.finished.size > 20) this.finished.clear();
    this.finished.set(key, this.review);
    this.at = this.review.moves.length;
    this.resume();
  }

  resume() {
    if (this.review.missing < 0) { this.review.rate(); this.show('report'); return; }
    const { review } = this;
    this.at = Math.max(0, review.missing - 1);
    this.show('wait');
    $('reviewFail').hidden = true;
    this.progress();
    this.pool.run(review.todo.map((n) => {
      const known = review.known(n);
      return {
        fen: review.start, moves: review.uci.slice(0, n), count: known ? 1 : Math.min(LINES, review.spots[n].legal), ...LIMIT,
        onDone: (raw) => {
          review.remember(n, raw);
          if (this.on && this.review === review && this.view === 'wait') this.progress();
        },
      };
    }));
  }

  progress() {
    const { review } = this;
    const n = review.missing;
    const part = review.done / review.spots.length;
    $('reviewProgress').value = part;
    $('reviewCount').textContent = `${Math.round(part * 100)}%`;
    if (n < 0) { playSound('end'); this.show('report'); return; }
    const before = this.at;
    // Партия идёт на доске вместе со шкалой: показываем последнюю позицию, до которой всё оценено.
    this.at = Math.max(0, n - 1);
    if (this.at > before) this.tick();
    this.draw({ quick: true });
  }

  /** Процент растёт, на доске новый ход: он звучит. Ходы, пришедшие пачкой, сливаются в один звук. */
  tick() {
    const now = performance.now();
    if (now - (this.ticked || 0) < TICKING.every) return;
    this.ticked = now;
    playSound(soundOf(this.review.moves[this.at - 1].san), 0, TICKING.volume);
  }

  fail() { if (this.view === 'wait') $('reviewFail').hidden = false; }

  /* ---------- Просмотр ---------- */
  go(n) {
    if (this.view !== 'steps' || n < 0 || n > this.review.moves.length) return;
    const forward = n === this.at + 1;
    this.at = n;
    stopSalute();
    if (forward) this.knock();
    this.draw({ capture: forward });
    const last = this.review.moves[n - 1];
    if (forward && last.san.endsWith('#')) (last.color === this.side ? salute : lament)($('board'), 200);
  }

  back() { this.go(this.at - 1); }

  knock() {
    const m = this.review.moves[this.at - 1];
    const ride = calm.matches ? 0 : slideTime(m.from.charCodeAt(0) - m.to.charCodeAt(0), m.from[1] - m.to[1]);
    playSound(soundOf(m.san, this.review.spots[this.at].over, m.color === this.side), ride * 0.8);
  }

  key(e) {
    if (e.key === 'Escape') { this.close(); return; }
    if (this.view !== 'steps' || e.target.closest('.pick')) return;
    const step = {
      ArrowRight: () => this.go(this.at + 1), ArrowLeft: () => this.back(),
      Home: () => this.go(0), End: () => this.go(this.review.moves.length),
    }[e.key];
    if (!step) return;
    e.preventDefault(); // и ползунок графика не сдвинет позицию второй раз
    step();
  }

  draw(motion = {}) {
    const { board, review, side } = this;
    if (!review) return;
    const n = this.at;
    const spot = review.spots[n];
    const last = review.moves[n - 1];
    board.render({
      pieces: parseBoard(spot.fen.split(' ')[0]), side, motion, last,
      check: spot.check?.king, mate: !!last?.san.endsWith('#'), attackers: spot.check?.attackers,
    });
    board.arrows([]);
    const r = this.view === 'steps' && last && RATINGS[last.rating];
    board.badge(r ? { sq: last.to, ...r, icon: ratingIcon(r) } : null);
    if (spot.share === undefined) this.setEval(0.5, 'Analyzing', side);
    else this.setEval(spot.share, `Evaluation ${review.scoreText(n)}`, side);
    this.drawGraph();
    if (this.view === 'steps') this.drawStep(n);
  }

  drawStep(n) {
    const { review, at } = this;
    const m = review.moves[at - 1];
    let said = { title: 'Starting position', text: 'Press Next to go through the game.' };
    if (m) said = review.comment(at);
    $('coachIcon').innerHTML = m ? badge(m.rating) : '';
    if (m) $('coachTitle').innerHTML = sanHtml(m.san, m.color) + said.title.slice(m.san.length);
    else $('coachTitle').textContent = said.title;
    $('coachText').textContent = said.text;
    $('coachScore').textContent = review.scoreText(n);
    $('reviewBack').disabled = at === 0;
    $('reviewNext').disabled = at === review.moves.length;
    drawMoveList($('reviewMoves'), { start: review.start, moves: review.moves, cursor: at, onJump: (i) => this.go(i) });
  }

  /** Белая область — шансы белых, точки — ходы, на которые стоит посмотреть. */
  drawGraph() {
    const { review, at } = this;
    const total = review.moves.length;
    const x = (i) => ((i / total) * 100).toFixed(2);
    const known = review.spots.flatMap((s, i) => (s.share === undefined || (this.view === 'wait' && i > at) ? [] : [[x(i), (40 - s.share * 40).toFixed(2)]]));
    const svg = $('graph').querySelector('svg');
    svg.querySelector('.area').setAttribute('d', known.length
      ? `M${known[0][0]} 40L${known.map((p) => p.join(' ')).join('L')}L${known.at(-1)[0]} 40Z` : '');
    for (const a of ['x1', 'x2']) svg.querySelector('.now').setAttribute(a, this.view === 'steps' || this.view === 'wait' ? x(at) : -1);
    $('graphDots').innerHTML = review.moves.map((m, i) => (DOTS.includes(m.rating)
      ? `<i style="left:clamp(5px, ${x(i + 1)}%, 100% - 5px);top:${((1 - review.spots[i + 1].share) * 100).toFixed(1)}%;background:${RATINGS[m.rating].color}"></i>` : '')).join('');
    $('scrub').max = total;
    $('scrub').value = at;
    $('scrub').disabled = this.view === 'wait';
  }

  drawReport() {
    const { review } = this;
    const counts = review.counts();
    $('headline').textContent = review.headline();
    for (const [id, name, color] of [['W', review.white, 'w'], ['B', review.black, 'b']]) {
      $(`name${id}`).querySelector('span').textContent = name;
      $(`name${id}`).title = name;
      $(`acc${id}`).textContent = review.accuracy[color]?.toFixed(1) ?? '–';
    }
    // Строки, где у обеих сторон ноль, только занимали бы место.
    const rows = REPORT.filter((r) => counts[r].w || counts[r].b);
    // Все названия шириной с самое длинное: столбец стоит ровно под словом Accuracy.
    const widest = rows.map((r) => RATINGS[r].label).join('\n'); // все подписи: столбец шириной с самую широкую из них, а не с самую длинную по буквам
    $('counts').innerHTML = rows.map((r) => {
      const cell = (v) => `<td${v ? '' : ' class="none"'}>${v}</td>`;
      return `<tr>${cell(counts[r].w)}<th scope="row" colspan="2"><span>${badge(r)}<b data-widest="${widest}">${RATINGS[r].label}</b></span></th>${cell(counts[r].b)}</tr>`;
    }).join('');
    // Примерный рейтинг партии и оценка её частей, как в Advanced Stats на chess.com.
    const rating = review.gameRating(), phases = review.phases();
    // Значок и рейтинг части: у белых значок с краю, у чёрных — тоже с краю, цифры ближе к названию.
    // Название оценки скрыто глазами, но его читает экранный диктор: значок сам по себе ему не виден.
    const grade = (p, side) => {
      if (!p) return '<td class="none">–</td>';
      const name = `<i class="vh">${RATINGS[p.grade].label}, rating </i>`;
      return `<td class="grade" title="${RATINGS[p.grade].label}"><span>${side === 'w' ? badge(p.grade) + name + p.rating : name + p.rating + badge(p.grade)}</span></td>`;
    };
    const NAMES = { opening: 'Opening', tactics: 'Tactics', strategy: 'Strategy', endgame: 'Endgame' };
    $('stats').innerHTML = `<tr class="elo" title="How well this game was played, estimated from accuracy — not the player’s rating"><td>${rating.w ?? '–'}</td><th scope="row" colspan="2">Game rating</th><td>${rating.b ?? '–'}</td></tr>`
      + `<tr class="stats__head"><th scope="colgroup" colspan="4">Advanced Stats</th></tr>`
      + PHASES.map((p) => `<tr>${grade(phases[p].w, 'w')}<th scope="row" colspan="2">${NAMES[p]}</th>${grade(phases[p].b, 'b')}</tr>`).join('');
  }
}

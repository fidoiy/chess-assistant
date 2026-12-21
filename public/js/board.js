// Доска: отрисовка, перетаскивание (мышь и палец), клики, клавиатура, стрелки.
import { FILES } from './position.js';
import { dotOwner } from './trail.js';

const NAMES = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };
export const pieceName = (code) => `${code[0] === 'w' ? 'white' : 'black'} ${NAMES[code[1]]}`;
export const pieceUrl = (code) => `url(pieces/${code}.svg)`;
const EASE = 'cubic-bezier(.2, .7, .2, 1)';
const SVG = 'http://www.w3.org/2000/svg';
export const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** Сколько миллисекунд фигура едет на столько клеток. */
export const slideTime = (files, ranks) => 220 + 28 * Math.hypot(files, ranks);
// Чем ценнее побитая фигура, тем эффектнее разрушение: от тихой пешки до взрыва ферзя.
// grid — мелкость осколков, speed — разлёт, shake — толчок доски (px), tempo — длительность (с).
const MINOR = { grid: 6, speed: 0.85, dust: 26, waves: 1, shake: 2.5, sparks: 0, flash: 0, tempo: 0.85 };
const BREAK = {
  P: { grid: 4, speed: 0.6, dust: 10, waves: 0, shake: 0, sparks: 0, flash: 0, tempo: 0.6 },
  N: MINOR,
  B: MINOR,
  R: { grid: 7, speed: 1.1, dust: 48, waves: 2, shake: 5, sparks: 12, flash: 0.35, tempo: 1.1 },
  Q: { grid: 9, speed: 1.6, dust: 90, waves: 3, shake: 9, sparks: 36, flash: 0.85, tempo: 1.5 },
};
const sprites = {};
for (const c of 'wb') for (const p of 'KQRBNP') (sprites[c + p] = new Image()).src = `pieces/${c + p}.svg`;

/** Закрывает ли рисунок фигуры точку клетки (u, v — от 0 до 1). */
const shapes = {};
function covers(code, u, v) {
  const img = sprites[code];
  if (!img.complete || !img.naturalWidth) return Math.hypot(u - 0.5, v - 0.5) < 0.4;
  const N = 90;
  if (!shapes[code]) {
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, N, N);
    shapes[code] = ctx.getImageData(0, 0, N, N).data;
  }
  const edge = 0.03; // точка, задевающая край фигуры, тоже скрывается
  return [[0, 0], [edge, 0], [-edge, 0], [0, edge], [0, -edge]].some(([du, dv]) => {
    const [x, y] = [Math.floor((u + du) * N), Math.floor((v + dv) * N)];
    return x >= 0 && y >= 0 && x < N && y < N && shapes[code][(y * N + x) * 4 + 3] > 60;
  });
}

export class Board {
  /**
   * on.grab(sq)       -> можно ли взять фигуру
   * on.lift(sq)       -> фигуру подняли с клетки (null — из палитры)
   * on.tap(sq)        -> нажатие на клетку
   * on.drop(from, to, code) -> to === null, если фигуру вынесли за доску
   * on.sketch()       -> можно ли рисовать стрелки правой кнопкой мыши
   */
  constructor(root, on) {
    this.root = root;
    this.on = on;
    this.side = 'w';
    this.pieces = {};
    this.squares = {};
    this.focusSq = 'e2';
    root.innerHTML = '<div class="squares" role="group" aria-label="Board squares, use arrow keys to move"></div><div class="pieces"></div>';
    [this.grid, this.layer] = root.children;
    // Снизу вверх: линия шаха и подсветка клеток, фигуры, линии подсказок, номера.
    [this.tiles, this.threat, this.lines, this.svg, this.sketch] = ['tiles', 'threat', 'lines', 'arrows', 'sketch'].map((name) => {
      const svg = document.createElementNS(SVG, 'svg');
      svg.setAttribute('viewBox', '0 0 8 8');
      svg.setAttribute('class', name);
      svg.setAttribute('aria-hidden', 'true');
      return svg;
    });
    this.layer.before(this.threat, this.tiles);
    this.hints = [];
    this.sketches = []; // нарисовано игроком: 'e2e4' — стрелка, 'e4e4' — клетка
    this.fx = document.createElement('div');
    this.fx.className = 'fx';
    this.mark = document.createElement('div');
    this.mark.className = 'mark';
    this.mark.setAttribute('role', 'status');
    this.mate = document.createElement('div');
    this.mate.className = 'mate';
    this.mate.setAttribute('aria-hidden', 'true');
    root.append(this.lines, this.sketch, this.svg, this.mate, this.mark, this.fx);
    this.buildSquares();

    this.grid.addEventListener('pointerdown', (e) => {
      const sq = e.target.closest('.sq')?.dataset.sq;
      if (sq && e.button === 2 && e.pointerType === 'mouse' && this.on.sketch?.()) { this.startSketch(e, sq); return; }
      if (!sq || e.button !== 0) return;
      e.preventDefault();
      this.clearSketch();
      this.startDrag(e, this.on.grab(sq) ? this.pieces[sq] : null, sq);
    });
    // detail === 0: «клик» с клавиатуры; указатель обрабатывается выше
    this.grid.addEventListener('click', (e) => {
      const sq = e.target.closest('.sq')?.dataset.sq;
      if (sq && e.detail === 0) this.on.tap(sq);
    });
    this.grid.addEventListener('keydown', (e) => this.key(e));
    root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Клетка -> колонка и строка на экране с учётом поворота доски. */
  xy(sq) {
    const f = FILES.indexOf(sq[0]);
    const r = Number(sq[1]) - 1;
    return this.side === 'w' ? [f, 7 - r] : [7 - f, r];
  }

  at(x, y) {
    return this.side === 'w' ? FILES[x] + (8 - y) : FILES[7 - x] + (y + 1);
  }

  squareFromPoint(px, py) {
    const b = this.root.getBoundingClientRect();
    const x = Math.floor(((px - b.left) / b.width) * 8);
    const y = Math.floor(((py - b.top) / b.height) * 8);
    return x >= 0 && x < 8 && y >= 0 && y < 8 ? this.at(x, y) : null;
  }

  buildSquares() {
    this.grid.textContent = '';
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const sq = this.at(x, y);
        const el = document.createElement('button');
        el.type = 'button';
        el.dataset.sq = sq;
        el.tabIndex = sq === this.focusSq ? 0 : -1;
        if (x === 0) el.insertAdjacentHTML('beforeend', `<span class="r" aria-hidden="true">${sq[1]}</span>`);
        if (y === 7) el.insertAdjacentHTML('beforeend', `<span class="f" aria-hidden="true">${sq[0]}</span>`);
        this.squares[sq] = el;
        this.grid.append(el);
      }
    }
  }

  key(e) {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const [x, y] = this.xy(e.target.dataset.sq);
    const sq = this.at(Math.max(0, Math.min(7, x + step[0])), Math.max(0, Math.min(7, y + step[1])));
    this.squares[this.focusSq].tabIndex = -1;
    this.focusSq = sq;
    this.squares[sq].tabIndex = 0;
    this.squares[sq].focus();
  }

  /**
   * motion.dropped — клетка, куда фигуру донесли мышью (её не двигаем);
   * motion.quick — быстрый показ партии, фигура успевает доехать до следующего хода;
   * motion.capture — сделан ход: побитая фигура рассыпается, а не просто исчезает.
   * mate — это мат: над королём встаёт значок;
   * check — клетка короля под шахом, attackers — клетки фигур, которые его объявили.
   */
  render({ pieces, side, last, check, mate = false, flagged = null, attackers = [], selected, targets = [], motion = {} }) {
    const flipped = side !== this.side;
    this.view = { pieces, last, check, mate, flagged, attackers };
    if (flipped) { this.side = side; this.buildSquares(); }
    const before = this.pieces;
    this.pieces = { ...pieces };
    // Нарисованное относится к одной позиции
    const squares = new Set([...Object.keys(before), ...Object.keys(pieces)]);
    if ([...squares].some((sq) => before[sq] !== pieces[sq])) this.clearSketch();
    else if (flipped) this.drawSketch();

    for (const [sq, el] of Object.entries(this.squares)) {
      const [x, y] = this.xy(sq);
      const code = pieces[sq];
      const to = targets.includes(sq);
      el.className = [
        'sq',
        (x + y) % 2 === 1 && 'dark',
        code && this.on.grab(sq) && 'grab',
        last && (sq === last.from || sq === last.to) && 'last',
        sq === check && 'check',
        sq === selected && 'sel',
        to && 'to',
        to && code && 'full',
      ].filter(Boolean).join(' ');
      el.setAttribute('aria-label', `${sq}${code ? `, ${pieceName(code)}` : ''}${sq === check ? (mate ? ', checkmated' : ', in check') : ''}${to ? ', legal move' : ''}`);
    }

    this.drawThreat(check, attackers);
    this.drawMate(mate ? check : flagged, !mate && !!flagged);
    this.layer.textContent = '';
    const els = {};
    for (const [sq, code] of Object.entries(pieces)) this.layer.append((els[sq] = this.pieceAt(sq, code)));
    if (calm.matches) return;
    if (flipped) {
      this.swap(before, pieces, els);
      return;
    }
    this.transition(before, pieces, els, motion);
    if (check && motion.capture) this.shudder(els[check], check);
  }

  /** Та же позиция с другой стороны. */
  turn(side) { if (side !== this.side) this.render({ ...this.view, side }); }

  /**
   * Поворот доски: фигура меняется местами с такой же фигурой напротив, пара за парой.
   * Одинаковые фигуры неотличимы, поэтому каждая едет на ближайшее место для своей: ладья прямо к ладье, а не через всю доску.
   */
  swap(before, pieces, els) {
    const old = Object.entries(before).map(([sq, code]) => ({ code, at: this.xy(sq).map((v) => 7 - v) })); // где фигура стояла на экране
    const ways = Object.keys(els).flatMap((sq) => old.filter((o) => o.code === pieces[sq]).map((o) => {
      const [x, y] = this.xy(sq);
      return { sq, o, far: Math.hypot(x - o.at[0], y - o.at[1]) };
    })).sort((a, b) => a.far - b.far);
    const from = new Map();
    const taken = new Set();
    for (const { sq, o } of ways) {
      if (from.has(sq) || taken.has(o)) continue;
      from.set(sq, o.at);
      taken.add(o);
    }
    const turnOf = ([x, y]) => x * 4 + Math.min(y, 7 - y); // у фигур друг напротив друга очередь общая
    const queue = [...new Set([...from.values()].map(turnOf))].sort((a, b) => a - b);
    const step = Math.min(30, 300 / queue.length);
    for (const [sq, el] of Object.entries(els)) {
      const at = from.get(sq);
      if (!at) { this.fade(el, sq, true); continue; }
      el.style.zIndex = 4;
      el.animate([{ transform: `translate(${at[0] * 100}%, ${at[1] * 100}%)` }, { transform: this.shift(sq) }], {
        duration: 280, delay: queue.indexOf(turnOf(at)) * step, easing: 'cubic-bezier(.45, 0, .15, 1)', fill: 'backwards',
      }).onfinish = () => { el.style.zIndex = ''; };
    }
    const late = { duration: 150, delay: queue.length * step + 130, fill: 'backwards' };
    for (const el of [this.tiles, this.threat, this.lines, this.svg, this.sketch, this.mark, ...this.grid.querySelectorAll('span')]) el.animate([{ opacity: 0 }, {}], late);
  }

  /**
   * Точки траектории из центра клетки в центр: по прямой, а у коня — буквой «Г».
   * Все точки лежат на общей сетке доски (6 на клетку по прямой, 8 по диагонали),
   * поэтому на общем участке точки разных ходов совпадают. last — направление последнего отрезка.
   */
  route(from, to) {
    const a = this.xy(from).map((v) => v + 0.5);
    const b = this.xy(to).map((v) => v + 0.5);
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const stops = [a, b];
    if (Math.abs(dx * dy) === 2) stops.splice(1, 0, Math.abs(dx) > Math.abs(dy) ? [b[0], a[1]] : [a[0], b[1]]);
    const dots = [];
    let last;
    for (let i = 1; i < stops.length; i++) {
      const [p, q] = [stops[i - 1], stops[i]];
      const d = [q[0] - p[0], q[1] - p[1]];
      const steps = Math.max(...d.map(Math.abs)) * (d[0] && d[1] ? 8 : 6);
      for (let k = i > 1 ? 1 : 0; k <= steps; k++) {
        const [x, y] = [p[0] + (d[0] * k) / steps, p[1] + (d[1] * k) / steps];
        // n растёт на единицу от точки к точке: по нему чередуются цвета
        dots.push({ x: x.toFixed(3), y: y.toFixed(3), n: d[0] && d[1] ? Math.round(x * 8) : Math.round((x + y) * 6) });
      }
      last = d.map((v) => v / Math.hypot(...d));
    }
    return { dots, last };
  }

  /** Пунктир от нападающей фигуры к королю. */
  drawThreat(king, attackers) {
    const key = king ? `${king}${attackers}${this.side}` : '';
    if (this.threat.dataset.key === key) return;
    this.threat.dataset.key = key;
    this.threat.innerHTML = attackers.flatMap((sq) => this.route(sq, king).dots)
      .map((p) => `<circle cx="${p.x}" cy="${p.y}" r=".035"/>`).join('');
  }

  /** Король вздрагивает, когда нападающая фигура встала на место. */
  shudder(el, sq) {
    const at = this.shift(sq);
    el.animate(
      [0, -5, 5, -3, 3, 0].map((x) => ({ transform: `${at} translateX(${x}%)` })),
      { duration: 380, delay: 260, easing: 'ease-out' },
    );
  }

  pieceAt(sq, code) {
    const el = document.createElement('div');
    el.className = 'piece';
    el.dataset.sq = sq;
    el.style.backgroundImage = pieceUrl(code);
    el.style.transform = this.shift(sq);
    return el;
  }

  shift(sq) {
    const [x, y] = this.xy(sq);
    return `translate(${x * 100}%, ${y * 100}%)`;
  }

  /** Сопоставляет старую и новую расстановку: что переехало, что появилось, что побито. */
  transition(before, after, els, { dropped, capture, quick }) {
    const gone = Object.keys(before).filter((s) => before[s] !== after[s]);
    const came = Object.keys(after).filter((s) => before[s] !== after[s]);
    const take = (test) => {
      const i = gone.findIndex(test);
      return i < 0 ? null : gone.splice(i, 1)[0];
    };
    let arrive = 0;
    let hit = [0, 0];
    const rest = [];
    const slide = (sq, from) => {
      const [a, b] = [this.xy(from), this.xy(sq)];
      const d = [b[0] - a[0], b[1] - a[1]];
      if (before[sq]) hit = d;
      if (sq === dropped) return;
      const duration = quick ? 180 : slideTime(...d);
      if (before[sq] || !arrive) arrive = duration;
      els[sq].style.zIndex = 4;
      const a1 = els[sq].animate([{ transform: this.shift(from) }, { transform: this.shift(sq) }], { duration, easing: 'cubic-bezier(.45, 0, .15, 1)' });
      a1.onfinish = () => { els[sq].style.zIndex = ''; };
    };
    for (const sq of came) {
      const from = take((s) => before[s] === after[sq]);
      if (from) slide(sq, from); else rest.push(sq);
    }
    for (const sq of rest) {
      // Превращение: на последнюю горизонталь приходит пешка, а появляется другая фигура.
      const from = capture && take((s) => before[s] === `${after[sq][0]}P` && /[27]/.test(s[1]) && /[18]/.test(sq[1]));
      if (from) slide(sq, from);
      else if (sq !== dropped) this.fade(els[sq], sq, true);
    }
    for (const sq of gone) {
      const ghost = this.pieceAt(sq, before[sq]);
      this.layer.prepend(ghost);
      if (!capture) { this.fade(ghost, sq, false); continue; }
      // Побитая фигура стоит на месте, пока до неё не дойдёт атакующая.
      setTimeout(() => {
        ghost.remove();
        this.shatter(sq, before[sq], hit);
      }, arrive * 0.72);
    }
  }

  fade(el, sq, appear) {
    const at = this.shift(sq);
    const small = { transform: `${at} scale(.6)`, opacity: 0 };
    const full = { transform: at, opacity: 1 };
    const a = el.animate(appear ? [small, full] : [full, small], { duration: 220, easing: EASE, fill: appear ? 'none' : 'forwards' });
    if (!appear) a.onfinish = () => el.remove();
  }

  /**
   * Фигура раскалывается: крупные осколки летят от точки удара, вращаются и падают,
   * вокруг расходятся волны, пыль и искры. Сила зависит от фигуры (BREAK). Всё рисуется на холсте как функция времени.
   */
  shatter(sq, code, [dx, dy]) {
    const img = sprites[code];
    if (!img.complete || !img.naturalWidth) return;
    const fx = BREAK[code[1]];
    const size = this.root.clientWidth;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    this.fx.append(canvas);

    const cell = size / 8;
    const [col, row] = this.xy(sq);
    const [ox, oy] = [(col + 0.5) * cell, (row + 0.5) * cell];
    const len = Math.hypot(dx, dy) || 1;
    const [ux, uy] = [dx / len, dy / len];
    const rnd = (a, b) => a + Math.random() * (b - a);
    const out = (t, k) => 1 - Math.exp(-k * t);

    // Неровная сетка трещин; пустые клетки отбрасываем по маске фигуры.
    const N = fx.grid;
    const jag = 0.35 / N;
    const mask = document.createElement('canvas');
    mask.width = mask.height = N * 4;
    const mctx = mask.getContext('2d', { willReadFrequently: true });
    mctx.drawImage(img, 0, 0, N * 4, N * 4);
    const grid = Array.from({ length: N + 1 }, (_, j) => Array.from({ length: N + 1 }, (__, i) => [
      (i / N - 0.5 + (i % N ? rnd(-jag, jag) : 0)) * cell,
      (j / N - 0.5 + (j % N ? rnd(-jag, jag) : 0)) * cell,
    ]));
    const shards = [];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        if (!mctx.getImageData(i * 4, j * 4, 4, 4).data.some((v, k) => k % 4 === 3 && v > 60)) continue;
        const quad = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]];
        const cx = quad.reduce((s, p) => s + p[0], 0) / 4;
        const cy = quad.reduce((s, p) => s + p[1], 0) / 4;
        // Направление: от точки удара, которая лежит со стороны атакующей фигуры.
        const [ax, ay] = [cx + ux * cell * 0.45, cy + uy * cell * 0.45];
        const a = Math.hypot(ax, ay) || 1;
        const v = rnd(0.5, 1.25) * cell * fx.speed;
        shards.push({
          cx, cy, quad: quad.map((p) => [p[0] - cx, p[1] - cy]),
          vx: (ax / a) * v + ux * cell * 0.35, vy: (ay / a) * v + uy * cell * 0.35 - cell * 0.25,
          spin: rnd(-3.5, 3.5), life: rnd(0.7, 1),
        });
      }
    }
    const dust = Array.from({ length: fx.dust }, () => {
      const a = rnd(0, Math.PI * 2);
      const v = rnd(0.3, 1.7) * cell * fx.speed;
      return { vx: Math.cos(a) * v + ux * cell * 0.4, vy: Math.sin(a) * v + uy * cell * 0.4, r: rnd(0.008, 0.026) * cell, life: rnd(0.4, 0.9) };
    });

    const sparks = Array.from({ length: fx.sparks }, () => ({
      a: rnd(0, Math.PI * 2), v: rnd(0.9, 2.1) * cell * fx.speed, w: rnd(0.015, 0.035) * cell, life: rnd(0.35, 0.7),
    }));

    const draw = (t) => {
      ctx.clearRect(0, 0, size, size);
      if (fx.flash && t < 0.3) {
        const r = cell * (1 + 1.4 * fx.speed);
        const glow = ctx.createRadialGradient(ox, oy, 0, ox, oy, r);
        glow.addColorStop(0, '#fff6d8');
        glow.addColorStop(0.35, 'rgb(255 205 96 / .7)');
        glow.addColorStop(1, 'rgb(255 205 96 / 0)');
        ctx.globalAlpha = fx.flash * (1 - t / 0.3);
        ctx.fillStyle = glow;
        ctx.fillRect(ox - r, oy - r, r * 2, r * 2);
      }
      ctx.strokeStyle = '#1b1b1b';
      for (let i = 0; i < fx.waves; i++) {
        const age = t - i * 0.09;
        if (age < 0 || age > 0.45) continue;
        const left = 1 - age / 0.45;
        ctx.globalAlpha = 0.4 * left;
        ctx.lineWidth = cell * 0.05 * left + 0.5;
        ctx.beginPath();
        ctx.arc(ox, oy, cell * (0.3 + 0.9 * fx.speed * out(age, 7)), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = '#e9a820';
      ctx.lineCap = 'round';
      for (const s of sparks) {
        if (t > s.life) continue;
        const [near, far] = [s.v * out(Math.max(0, t - 0.06), 5), s.v * out(t, 5)];
        ctx.globalAlpha = 1 - t / s.life;
        ctx.lineWidth = s.w;
        ctx.beginPath();
        ctx.moveTo(ox + Math.cos(s.a) * near, oy + Math.sin(s.a) * near);
        ctx.lineTo(ox + Math.cos(s.a) * far, oy + Math.sin(s.a) * far);
        ctx.stroke();
      }
      ctx.fillStyle = code[0] === 'w' ? '#fff' : '#2b2b2b';
      for (const d of dust) {
        if (t > d.life) continue;
        ctx.globalAlpha = 1 - t / d.life;
        ctx.beginPath();
        ctx.arc(ox + d.vx * out(t, 5), oy + d.vy * out(t, 5) + cell * 0.5 * t * t, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const s of shards) {
        if (t > s.life) continue;
        ctx.globalAlpha = Math.min(1, (1 - t / s.life) * 2);
        ctx.save();
        ctx.translate(ox + s.cx + s.vx * out(t, 4), oy + s.cy + s.vy * out(t, 4) + cell * 1.1 * t * t);
        ctx.rotate(s.spin * out(t, 3));
        ctx.beginPath();
        s.quad.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p[0], p[1]));
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(img, -s.cx - cell / 2, -s.cy - cell / 2, cell, cell);
        ctx.restore();
      }
    };

    // Доска вздрагивает в направлении удара и затухает.
    if (fx.shake) {
      this.root.animate(
        [0, 1, -0.5, 0.2, 0].map((k) => ({ transform: `translate(${ux * fx.shake * k}px, ${uy * fx.shake * k}px)` })),
        { duration: 200 + fx.shake * 25, easing: 'ease-out' },
      );
    }
    const start = performance.now();
    const frame = (now) => {
      const t = Math.max(0, now - start) / 1000 / fx.tempo;
      if (t >= 1) { canvas.remove(); return; }
      draw(t);
      requestAnimationFrame(frame);
    };
    draw(0);
    requestAnimationFrame(frame);
  }

  /** Значок мата над королём (flag — часы: у этого короля кончилось время); null — значка нет. */
  drawMate(king, flag = false) {
    const key = king ? `${king}${this.side}${flag ? 'f' : ''}` : '';
    if ((this.mate.dataset.key || '') === key) return; // не повторять появление на каждой отрисовке
    this.mate.dataset.key = key;
    this.mate.classList.toggle('flag', flag);
    this.mate.innerHTML = !king ? '' : flag
      ? '<svg viewBox="0 0 24 24"><path d="M7.5 5h9M7.5 19h9M9 5v2.5l3 4.5-3 4.5V19M15 5v2.5L12 12l3 4.5V19"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M10 6.5 8.5 17.5M15.5 6.5 14 17.5M6.5 10h11M6 14h11"/></svg>';
    if (!king) return;
    const [x, y] = this.xy(king);
    this.mate.style.left = `${x * 12.5}%`;
    this.mate.style.top = `${y * 12.5}%`;
  }

  /** Значок качества хода над фигурой; announce — с подписью, которая затем прячется. */
  badge(b, announce) {
    this.root.style.setProperty('--last', b ? `${b.color}59` : '');
    this.markSq = b?.sq;
    this.clearMark();
    if (!b) { this.mark.textContent = ''; this.mark.dataset.key = ''; return; }
    const key = `${b.sq}${b.label}${this.side}`;
    if (!announce && this.mark.dataset.key === key) return;
    this.mark.dataset.key = key;
    const [x, y] = this.xy(b.sq);
    this.mark.style.left = `${x * 12.5}%`;
    this.mark.style.top = `${y * 12.5}%`;
    this.mark.className = ['mark', announce && 'say', y === 0 && 'below', x === 0 && 'first', x === 7 && 'last-col'].filter(Boolean).join(' ');
    this.mark.style.setProperty('--b', b.color);
    this.mark.innerHTML = `<b>${b.icon}</b><span>${b.label}</span>`;
  }

  /** Перетаскивание с доски (from) или из палитры (from === null, тогда onTap — обычное нажатие). */
  startDrag(e, code, from, onTap) {
    if (this.dragging) return;
    this.dragging = true;
    const id = e.pointerId;
    const start = [e.clientX, e.clientY];
    const size = this.root.clientWidth / 8;
    const touch = e.pointerType === 'touch';
    const scale = touch ? 1.5 : 1.08;
    let ghost = null;
    let over = null;
    const mark = (sq) => {
      if (sq === over) return;
      this.squares[over]?.classList.remove('over');
      over = sq;
      this.squares[over]?.classList.add('over');
    };
    const move = (ev) => {
      if (ev.pointerId !== id) return;
      if (!ghost) {
        if (!code || Math.hypot(ev.clientX - start[0], ev.clientY - start[1]) < 5) return;
        ghost = document.createElement('div');
        ghost.className = 'ghost';
        ghost.style.cssText = `width:${size}px;height:${size}px;background-image:${pieceUrl(code)}`;
        document.body.append(ghost);
        document.body.style.cursor = 'grabbing';
        this.on.lift(from);
        this.layer.querySelector(`[data-sq="${from}"]`)?.classList.add('lifted');
      }
      // Под пальцем фигуру не видно, поэтому приподнимаем её над ним.
      ghost.style.transform = `translate(${ev.clientX - size / 2}px, ${ev.clientY - size / (touch ? 1 : 2)}px) scale(${scale})`;
      mark(this.squareFromPoint(ev.clientX, ev.clientY));
    };
    const end = (ev) => {
      if (ev.pointerId !== id) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      this.dragging = false;
      document.body.style.cursor = '';
      mark(null);
      this.layer.querySelector('.lifted')?.classList.remove('lifted');
      const moved = !!ghost;
      ghost?.remove();
      if (ev.type === 'pointercancel') return;
      const to = this.squareFromPoint(ev.clientX, ev.clientY);
      if (moved) { if (to !== from) this.on.drop(from, to, code); }
      else if (onTap) onTap();
      else if (to === from) this.on.tap(from);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  }

  /** Правая кнопка: протянули — стрелка, нажали — клетка; то же самое ещё раз — стирает. На партию не влияет. */
  startSketch(e, from) {
    if (this.dragging) return;
    this.dragging = true;
    const id = e.pointerId;
    let to = from;
    const move = (ev) => {
      if (ev.pointerId !== id) return;
      const sq = this.squareFromPoint(ev.clientX, ev.clientY);
      if (sq === to) return;
      to = sq;
      this.drawSketch(to && to !== from ? from + to : null);
    };
    // Кнопку могли отпустить за доской: меню браузера не нужно и там.
    const menu = (ev) => ev.preventDefault();
    const end = (ev) => {
      if (ev.pointerId !== id) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      setTimeout(() => removeEventListener('contextmenu', menu, true), 50);
      this.dragging = false;
      if (to && ev.type === 'pointerup') {
        const path = from + to;
        this.sketches = this.sketches.includes(path) ? this.sketches.filter((p) => p !== path) : [...this.sketches, path];
      }
      this.drawSketch();
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    addEventListener('contextmenu', menu, true);
  }

  clearSketch() { if (this.sketches.length) { this.sketches = []; this.drawSketch(); } }

  /** draft — стрелка, которую ещё тянут. */
  drawSketch(draft) {
    const paths = draft && !this.sketches.includes(draft) ? [...this.sketches, draft] : this.sketches;
    const from = new Set();
    const marks = paths.map((path) => {
      const [a, b] = [path.slice(0, 2), path.slice(2)].map((sq) => this.xy(sq).map((v) => v + 0.5));
      if (a[0] === b[0] && a[1] === b[1]) return `<rect x="${a[0] - 0.5}" y="${a[1] - 0.5}" width="1" height="1"/>`;
      from.add(path.slice(0, 2));
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const go = ([x, y], [ux, uy], far, side = 0) => [x + ux * far - uy * side, y + uy * far + ux * side];
      let way = [dx, dy].map((v) => v / Math.hypot(dx, dy));
      let line = `M${a}`;
      if (Math.abs(dx * dy) === 2) { // конь: буквой «Г», угол скруглён
        const long = Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
        way = long[0] ? [0, Math.sign(dy)] : [Math.sign(dx), 0];
        const turn = go(a, long, 2);
        line += `L${go(turn, long, -0.16)}Q${turn} ${go(turn, way, 0.16)}`;
      }
      const neck = go(b, way, -0.36); // здесь линия переходит в наконечник
      return `<g data-path="${path}"><path class="shaft" d="${line}L${neck}"/><path class="head" d="M${b}L${go(neck, way, 0, 0.22)}L${go(neck, way, 0, -0.22)}Z"/></g>`;
    });
    // Стрелка выходит из-за фигуры: та же фигура ещё раз поверх линии (размер — как у .piece)
    const pieces = [...from].filter((sq) => this.pieces[sq]).map((sq) => {
      const [x, y] = this.xy(sq);
      return `<image href="pieces/${this.pieces[sq]}.svg" x="${x - 0.01}" y="${y - 0.01}" width="1.02" height="1.02"/>`;
    });
    this.sketch.innerHTML = [...marks, ...pieces].join('');
  }

  /**
   * Подсказки: пунктир по траектории хода и номер на клетке назначения. Все ходы
   * одинаковы по размеру, различаются цветом и номером. rank — место хода (0 — лучший),
   * bare — без линий: игрок уже взял фигуру и выбирает клетку.
   */
  arrows(moves, fresh, bare) {
    this.svg.textContent = '';
    this.svg.classList.toggle('fresh', !!fresh);
    for (const svg of [this.tiles, this.lines]) {
      svg.textContent = '';
      svg.classList.toggle('fresh', !!fresh);
    }
    this.highlight(null);
    this.hints = moves;
    const used = {};
    // Какие ходы проходят через каждую точку.
    const owners = {};
    // Линия выходит из-за фигуры, которая ходит, а остальные фигуры её не закрывают.
    const routes = moves.map((m) => {
      const { dots, last } = this.route(m.from, m.to);
      const [x, y] = this.xy(m.from);
      const code = this.pieces[m.from];
      return { last, dots: dots.filter((p) => !code || !covers(code, p.x - x, p.y - y)) };
    });
    const repeat = (k) => moves.findIndex((m) => m.from === moves[k].from && m.to === moves[k].to) < k;
    if (!bare) routes.forEach(({ dots }, k) => !repeat(k) && dots.forEach((p) => { (owners[`${p.x} ${p.y}`] ??= new Set()).add(k); }));
    const sets = routes.map(({ dots }) => new Set(dots.map((p) => `${p.x} ${p.y}`)));
    const group = (m, html) => {
      const g = document.createElementNS(SVG, 'g');
      g.setAttribute('class', `arrow n${m.rank + 1}`);
      g.innerHTML = html;
      return g;
    };
    const badges = moves.map((m, k) => {
      const [x2, y2] = this.xy(m.to).map((v) => v + 0.5);
      const { last: [ux, uy] } = routes[k];
      const path = `${m.from}${m.to}`;
      const twin = used[path] || 0; // превращения в разные фигуры идут по одной линии
      const n = used[m.to] || 0;    // другой ход на ту же клетку
      used[path] = twin + 1;
      used[m.to] = n + 1;
      const back = n && !twin ? 0.45 : 0;
      // На занятой клетке номер сдвинут в угол, чтобы не закрывать фигуру.
      const corner = this.pieces[m.to] && !n ? 0.31 : 0;
      const cx = x2 - corner - ux * back - uy * 0.36 * twin * (twin === 2 ? -0.5 : 1);
      const cy = y2 - corner - uy * back + ux * 0.36 * twin * (twin === 2 ? -0.5 : 1);
      if (!n) this.tiles.append(group(m, `<rect x="${x2 - 0.46}" y="${y2 - 0.46}" width=".92" height=".92" rx=".1"/>`));
      return { cx, cy, twin, mid: !corner && !back && !twin };
    });

    // Точка, задевающая кружок с номером, не рисуется: вокруг номера остаётся ровный просвет.
    const hits = (p, x, y) => Math.hypot(p.x - x, p.y - y) < 0.25;
    const lines = moves.map((m, k) => {
      const own = badges[k];
      if (own.twin || bare) return group(m, '');
      return group(m, `<g class="way">${routes[k].dots.map((p) => {
        // Общая точка одна: её цвет выбирает dotOwner, а при наведении видна вся линия выбранного.
        const shared = [...owners[`${p.x} ${p.y}`]];
        const name = ['step'];
        if (shared.length > 1) name.push('shared');
        if (dotOwner(sets, shared, p.n) !== k) name.push('skip');
        if (badges.some((b) => hits(p, b.cx, b.cy))) name.push('skip');
        // При наведении свой номер уходит в угол клетки (см. .mid в стилях).
        const shift = own.mid ? 0.3 : 0;
        if (hits(p, own.cx, own.cy) || hits(p, own.cx - shift, own.cy - shift)) name.push('tuck');
        return `<circle class="${name.join(' ')}" cx="${p.x}" cy="${p.y}" r=".045"/>`;
      }).join('')}</g>`);
    });
    for (const c of this.threat.children) {
      const p = { x: c.getAttribute('cx'), y: c.getAttribute('cy') };
      c.style.display = badges.some((b) => hits(p, b.cx, b.cy)) ? 'none' : '';
    }
    const numbers = moves.map((m, k) => {
      const { cx, cy, mid } = badges[k];
      // Базовая линия сдвинута на половину высоты цифры: dominant-baseline на iPhone ставит цифру выше центра
      return group(m, `<g class="num${mid ? ' mid' : ''}"><circle cx="${cx}" cy="${cy}" r=".17"/><text x="${cx}" y="${cy + 0.076}">${m.rank + 1}</text></g>`);
    });
    // Лучший ход рисуется последним, поверх остальных.
    this.lines.append(...lines.reverse());
    this.svg.append(...numbers.reverse());
    this.clearMark();
  }

  /** Точки линий не выглядывают из-под значка качества хода. */
  clearMark() {
    const [x, y] = this.markSq ? this.xy(this.markSq) : [-9, -9];
    for (const c of [...this.lines.querySelectorAll('.step'), ...this.threat.children]) {
      c.classList.toggle('under', Math.hypot(c.getAttribute('cx') - x - 0.76, c.getAttribute('cy') - y - 0.24) < 0.27);
    }
  }

  /** Выделяет один вариант (null — снять выделение). */
  highlight(i) {
    this.sketch.classList.toggle('peek', i !== null);
    for (const svg of [this.svg, this.lines, this.tiles]) {
      svg.classList.toggle('focus', i !== null);
      for (const g of svg.children) g.classList.toggle('on', i !== null && g.classList.contains(`n${i + 1}`));
    }
    for (const el of this.layer.querySelectorAll('.preview')) el.remove();
    for (const el of this.layer.querySelectorAll('.away')) el.classList.remove('away');
    const m = this.hints.find((h) => h.rank === i);
    const code = m && this.pieces[m.from];
    if (!code) return;
    // Предпросмотр: фигура уже стоит на новой клетке, а на старой видна бледно.
    const preview = (from, to, piece) => {
      for (const sq of [from, to]) this.layer.querySelector(`[data-sq="${sq}"]`)?.classList.add('away');
      const ghost = this.pieceAt(to, piece);
      ghost.classList.add('preview');
      this.layer.append(ghost);
    };
    preview(m.from, m.to, m.uci[4] ? code[0] + m.uci[4].toUpperCase() : code);
    const row = m.from[1];
    if (code[1] === 'K' && m.from[0] === 'e' && 'cg'.includes(m.to[0])) { // рокировка: ладья тоже переходит
      preview(...(m.to[0] === 'g' ? [`h${row}`, `f${row}`] : [`a${row}`, `d${row}`]), `${code[0]}R`);
    }
  }

  askPromotion(color) {
    return new Promise((resolve) => {
      const box = document.createElement('div');
      box.className = 'promo';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', 'Choose a piece to promote to');
      const row = document.createElement('div');
      const esc = (e) => { if (e.key === 'Escape') close(null); };
      const close = (v) => { box.remove(); document.removeEventListener('keydown', esc); resolve(v); };
      for (const p of 'QRBN') {
        const b = document.createElement('button');
        b.style.backgroundImage = pieceUrl(color + p);
        b.setAttribute('aria-label', NAMES[p]);
        b.onclick = () => close(p.toLowerCase());
        row.append(b);
      }
      box.append(row);
      box.addEventListener('click', (e) => { if (e.target === box) close(null); });
      document.addEventListener('keydown', esc);
      this.root.append(box);
      row.firstChild.focus({ focusVisible: false });
    });
  }
}

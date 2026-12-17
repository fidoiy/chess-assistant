// Конец партии матом или сдачей: бумажное конфетти над доской.
// Победа — два хлопка с обеих сторон доски. Проигрыш — редкие тусклые бумажки тихо опускаются сверху.
import { calm } from './board.js';

const BRIGHT = ['#1d8a46', '#2f5fe0', '#c76a00', '#f0bd2c', '#1fb5a0', '#f03e2c']; // подсказки и значки разбора
const DULL = ['#4a4a48', '#6d6f6a', '#8f3a33'];
const between = (a, b) => a + (b - a) * Math.random();
const paper = (i, colors) => ({
  w: between(0.13, 0.22), h: between(0.09, 0.14), round: i % 4 === 0, color: colors[i % colors.length],
  turn: between(0, Math.PI * 2), spin: between(-5, 5), flip: between(0, Math.PI * 2), flips: between(9, 16),
});

let stop = () => {};
export const stopSalute = () => stop();

export function salute(root, delay) {
  const EACH = 45; // бумажек с каждой стороны
  const papers = [-1, 1].flatMap((from) => Array.from({ length: EACH }, (_, i) => {
    const angle = between(0.2, 0.46) * Math.PI;
    const power = between(8, 28);
    return { ...paper(i, BRIGHT), x: 4.1 * from, y: between(2.2, 3.6), vx: -from * Math.cos(angle) * power, vy: -Math.sin(angle) * power };
  }));
  const DRAG = 3.2;
  show(root, delay, 'salute', 1900, (t, draw, left) => {
    for (const p of papers) {
      const flown = (1 - Math.exp(-DRAG * t)) / DRAG; // воздух быстро гасит рывок, дальше бумажка планирует
      draw(p, p.x + p.vx * flown + 0.12 * Math.sin(p.flip + t * 5), p.y + p.vy * flown + 1.9 * t * t, t, left * 4);
    }
  });
}

export function lament(root, delay) {
  const papers = Array.from({ length: 26 }, (_, i) => ({ ...paper(i, DULL), x: -3.9 + (7.8 * (i + Math.random())) / 26, y: between(-6.4, -4.2), fall: between(3.2, 4.4) }));
  show(root, delay, 'salute salute--lost', 1900, (t, draw, left) => {
    for (const p of papers) draw(p, p.x + 0.3 * Math.sin(p.flip + t * 3), p.y + p.fall * t, t * 0.5, left * 3);
  });
}

/** Холст поверх доски, нажатиям не мешает. paint(t, draw, left): t — секунды, left — сколько осталось, от 1 до 0;
    draw(paper, x, y, t, alpha) — место в клетках от середины доски. */
function show(root, delay = 0, name, total, paint) {
  stop();
  if (calm.matches) return;
  const canvas = document.createElement('canvas');
  canvas.className = name;
  canvas.setAttribute('aria-hidden', 'true');
  const scale = Math.min(devicePixelRatio || 1, 2);
  canvas.width = innerWidth * scale;
  canvas.height = innerHeight * scale;
  const c = canvas.getContext('2d');
  if (!c) return;
  document.body.append(canvas);

  const box = root.getBoundingClientRect();
  const unit = (box.width / 8) * scale;
  const [cx, cy] = [(box.left + box.width / 2) * scale, (box.top + box.height / 2) * scale];
  c.beginPath();
  c.rect(box.left * scale, box.top * scale, box.width * scale, box.height * scale); // за доску ничего не вылетает
  c.clip();
  const draw = (p, x, y, t, alpha) => {
    const a = p.turn + p.spin * t;
    const tilt = Math.cos(p.flip + p.flips * t); // бумажка кувыркается: видна то плашмя, то ребром
    const [cos, sin] = [Math.cos(a) * unit, Math.sin(a) * unit];
    c.setTransform(cos, sin, -sin * tilt, cos * tilt, cx + x * unit, cy + y * unit);
    c.globalAlpha = Math.min(1, Math.max(0, alpha));
    c.fillStyle = p.color;
    c.beginPath();
    if (p.round) c.arc(0, 0, p.h / 1.6, 0, 2 * Math.PI);
    else c.rect(-p.w / 2, -p.h / 2, p.w, p.h);
    c.fill();
  };

  let frame = 0;
  const began = performance.now() + delay;
  stop = () => { cancelAnimationFrame(frame); canvas.remove(); stop = () => {}; };
  const next = (now) => {
    const time = now - began;
    if (time >= total) { stop(); return; }
    if (time > 0) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, canvas.width, canvas.height);
      paint(time / 1000, draw, 1 - time / total);
    }
    frame = requestAnimationFrame(next);
  };
  frame = requestAnimationFrame(next);
}

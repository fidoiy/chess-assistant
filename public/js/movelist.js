// Запись партии как на бланке: номер, ход белых, ход чёрных. Общая для игры и разбора.
import { ratingIcon, RATINGS } from './rating.js';

/** Ход вместе с фигурой, которая его сделала. */
export function sanHtml(san, color) {
  const piece = san.match(/^[KQRBN]/)?.[0] || (san[0] === 'O' ? 'K' : 'P');
  return `<span class="san"><img class="man" src="pieces/${color}${piece}.svg" alt="">${san}</span>`;
}

const drawn = new WeakMap(); // что уже нарисовано в каждом списке

function mark(buttons, cursor) {
  buttons.forEach((b, i) => {
    if (i + 1 === cursor) b.setAttribute('aria-current', 'true');
    else b.removeAttribute('aria-current');
    b.classList.toggle('future', i + 1 > cursor);
  });
}

export function drawMoveList(box, { start, moves, cursor, onJump }) {
  // Сменился только текущий ход: список из сотни кнопок заново не строим.
  const content = `${start}|${moves.map((m) => `${m.uci} ${m.rating || ''}`)}`;
  if (drawn.get(box)?.content === content) mark(drawn.get(box).buttons, cursor);
  else drawn.set(box, { content, buttons: build(box, { start, moves, cursor, onJump }) });

  // К текущему ходу прокручиваем, только когда он сменился: оценка в фоне не должна сбивать прокрутку.
  const key = `${start}|${moves.slice(0, cursor).map((m) => m.uci).join(' ')}`;
  if (key === box.dataset.at) return;
  box.dataset.at = key;
  const cur = box.querySelector('[aria-current]');
  if (!cur) box.scrollTop = 0;
  else if (box.scrollHeight > box.clientHeight) {
    box.scrollTop = cur.parentNode.offsetTop - box.firstChild.offsetTop - box.clientHeight / 2;
  }
}

function build(box, { start, moves, cursor, onJump }) {
  const kept = box.scrollTop;
  const buttons = [];
  box.textContent = '';
  let num = Number(start.split(' ')[5]);
  let row = null;
  moves.forEach((m, i) => {
    if (!row || m.color === 'w') {
      row = document.createElement('li');
      row.innerHTML = `<i>${num}</i>${m.color === 'b' ? '<span>…</span>' : ''}`;
      box.append(row);
    }
    const n = i + 1;
    const b = document.createElement('button');
    b.innerHTML = sanHtml(m.san, m.color);
    if (m.rating) {
      const r = RATINGS[m.rating];
      b.title = r.label;
      b.insertAdjacentHTML('beforeend', `<em style="background:${r.color}">${ratingIcon(r)}</em>`);
    }
    b.onclick = () => onJump(n);
    row.append(b);
    buttons.push(b);
    if (m.color === 'b') num++;
  });
  mark(buttons, cursor);
  box.scrollTop = kept;
  return buttons;
}

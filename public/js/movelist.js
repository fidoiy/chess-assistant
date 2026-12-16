// Запись партии как на бланке: номер, ход белых, ход чёрных. Общая для игры и разбора.
import { ratingIcon, RATINGS } from './rating.js';

export function drawMoveList(box, { start, moves, cursor, onJump }) {
  const kept = box.scrollTop;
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
    b.textContent = m.san;
    if (m.rating) {
      const r = RATINGS[m.rating];
      b.title = r.label;
      b.insertAdjacentHTML('beforeend', `<em style="background:${r.color}">${ratingIcon(r)}</em>`);
    }
    if (n === cursor) b.setAttribute('aria-current', 'true');
    if (n > cursor) b.className = 'future';
    b.onclick = () => onJump(n);
    row.append(b);
    if (m.color === 'b') num++;
  });
  // К текущему ходу прокручиваем, только когда он сменился: оценка в фоне не должна сбивать прокрутку.
  const key = `${start}|${moves.slice(0, cursor).map((m) => m.uci).join(' ')}`;
  if (key === box.dataset.at) { box.scrollTop = kept; return; }
  box.dataset.at = key;
  const cur = box.querySelector('[aria-current]');
  if (!cur) box.scrollTop = 0;
  else if (box.scrollHeight > box.clientHeight) {
    box.scrollTop = cur.parentNode.offsetTop - box.firstChild.offsetTop - box.clientHeight / 2;
  }
}

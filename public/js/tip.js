// Подсказка над кнопкой-значком: что она делает. Одна на всю страницу, текст — в data-tip кнопки.
const GAP = 8;
const tip = document.createElement('div');
tip.className = 'bubble';
tip.setAttribute('aria-hidden', 'true'); // экранному диктору кнопку называет aria-label
document.body.append(tip);

let owner = null;
let timer = 0;
// Кнопка сменила действие (Play — Pause), пока курсор над ней
const watch = new MutationObserver(() => place());

function place() {
  if (!owner?.isConnected) { hide(); return; }
  tip.textContent = owner.dataset.tip;
  const b = owner.getBoundingClientRect();
  const w = tip.offsetWidth;
  const center = b.left + b.width / 2;
  const left = Math.max(4, Math.min(document.documentElement.clientWidth - w - 4, center - w / 2));
  const below = b.top < tip.offsetHeight + GAP; // сверху нет места
  tip.classList.toggle('below', below);
  tip.style.left = `${left}px`;
  tip.style.top = `${below ? b.bottom + GAP : b.top - tip.offsetHeight - GAP}px`;
  tip.style.setProperty('--at', `${center - left}px`); // уголок смотрит на середину кнопки
}

function show(button) {
  if (button === owner) return;
  const moving = tip.classList.contains('on'); // с соседней кнопки — сразу
  hide();
  owner = button;
  watch.observe(button, { attributeFilter: ['data-tip'] });
  timer = setTimeout(() => { place(); tip.classList.add('on'); }, moving ? 0 : 150);
}

function hide() {
  clearTimeout(timer);
  watch.disconnect();
  owner = null;
  tip.classList.remove('on');
}

const find = (e) => e.target.closest?.('[data-tip]');
document.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return; // пальцем не наводят
  const b = find(e);
  if (b) show(b); else if (owner) hide();
});
document.documentElement.addEventListener('pointerleave', hide);
document.addEventListener('focusin', (e) => { const b = find(e); if (b?.matches(':focus-visible')) show(b); });
// Нажали другую кнопку: фокус ушёл с прежней, а табличка уже у новой
document.addEventListener('focusout', (e) => { if (e.target === owner && !owner.matches(':hover')) hide(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
// Список ходов прокручивается и сам: важно, только если уехала сама кнопка
addEventListener('scroll', (e) => { if (owner && e.target.contains(owner)) hide(); }, { passive: true, capture: true });

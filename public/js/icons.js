// Значки рисованы в квадрате 24×24, и линии редко доходят до краёв: у стрелки «‹» по бокам пусто.
// Кнопка ставит по центру квадрат вместе с подписью, а глаз видит только линии, поэтому всё кажется сдвинутым.
// Срезаем пустое поле рисунка со стороны края кнопки (viewBox), ширина значка следует за высотой: по центру встаёт то, что нарисовано.
const STROKE = 0.9; // половина толщины линии в единицах рисунка: getBBox считает без неё
const cache = new Map();
let ruler = null;

/** Пустые поля рисунка слева и справа, в единицах рисунка. */
function margins(svg) {
  const key = svg.innerHTML;
  if (cache.has(key)) return cache.get(key);
  if (!ruler) {
    ruler = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    ruler.setAttribute('viewBox', '0 0 24 24');
    ruler.setAttribute('aria-hidden', 'true');
    ruler.style.cssText = 'position:fixed;left:-99px;top:0;width:24px;height:24px;visibility:hidden';
    ruler.style.setProperty('display', 'block', 'important'); // до согласия в расширении спрятано всё остальное
    document.body.append(ruler);
  }
  ruler.innerHTML = `<g>${key}</g>`;
  const box = ruler.firstChild.getBBox();
  if (!box.width) return [0, 0]; // не измерилось — не запоминаем
  const result = [Math.max(0, box.x - STROKE), Math.max(0, 24 - box.x - box.width - STROKE)];
  cache.set(key, result);
  return result;
}

/** Значки с подписью внутри root: первый срезается слева, последний — справа. */
export function trimIcons(root = document) {
  for (const svg of root.querySelectorAll('button > svg, .pill > svg, .pick span > svg')) {
    if (svg.getAttribute('viewBox') !== '0 0 24 24' || !svg.parentElement.querySelector('span, b')) continue;
    let [left, right] = margins(svg);
    if (svg.previousElementSibling) left = 0; // поле у подписи — это и есть промежуток между ними
    if (svg.nextElementSibling) right = 0;
    if (left + right < 0.5) continue;
    const r = (n) => Math.round(n * 100) / 100;
    svg.setAttribute('viewBox', `${r(left)} 0 ${r(24 - left - right)} 24`);
    svg.classList.add('trim');
  }
}

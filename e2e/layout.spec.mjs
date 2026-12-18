import { box, expect, hints, open, press, settled, square, test } from './helpers.mjs';

const GAME = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'f3g5', 'd7d5', 'e4d5', 'f6d5'];
const near = (a, b, what) => expect(Math.abs(a - b), `${what}: ${a} и ${b}`).toBeLessThanOrEqual(1);
const isPortrait = (v) => v.width < 920 && v.height > 480;
const isDesktop = (v) => v.width >= 920;

/** Ничего не выходит за экран, текст не обрезан. */
async function checkFit(page) {
  const bad = await page.evaluate(() => {
    const out = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) out.push(`страница шире экрана на ${root.scrollWidth - root.clientWidth}`);
    for (const e of document.querySelectorAll('button:not(.sq), h1, .tag, .hint, .pick label, .checks label, .scale')) {
      const b = e.getBoundingClientRect();
      if (!b.width) continue;
      const name = e.id || e.className || e.textContent.trim();
      if (b.left < -0.5 || b.right > root.clientWidth + 0.5) out.push(`${name} за краем экрана`);
      if (!e.matches('input') && e.scrollWidth > e.clientWidth + 1) out.push(`${name} обрезан`);
    }
    return out;
  });
  expect(bad).toEqual([]);
}

test('партия помещается на экране и стоит по сетке', async ({ page, viewport }) => {
  await open(page, { moves: GAME });
  await expect(hints(page)).toHaveCount(3);
  await settled(page);
  await checkFit(page);

  const board = await box(page, '#board');
  near(board.width, board.height, 'доска квадратная');
  const theme = await box(page, '#theme');
  const [side, time] = [await box(page, '#side .pick'), await box(page, '#time .pick')];
  near(side.top, time.top, 'переключатели в одну линию');
  near(side.width, time.width, 'переключатели одной ширины');
  const nav = await box(page, '#play .bar--nav');
  near((await box(page, '#moves li:first-child button:last-child')).left, nav.left + nav.width / 2, 'колонка чёрных с середины');
  if (isPortrait(viewport)) {
    expect(board.width).toBeGreaterThan(viewport.width * 0.9);
    near(board.left, viewport.width - board.right, 'поля доски');
    for (const s of ['#hints', '#play .bar--nav', '#setup', '#eval']) {
      const b = await box(page, s);
      near(b.left, board.left, `${s} слева`);
      near(b.right, board.right, `${s} справа`);
    }
    const title = await box(page, '#title');
    const tag = await box(page, '#play .tag');
    const scale = await box(page, '#eval');
    expect(tag.top).toBeGreaterThanOrEqual(title.bottom - 1);
    expect(scale.top).toBeGreaterThanOrEqual(tag.bottom + 8);
    expect(board.top).toBeGreaterThanOrEqual(scale.bottom + 8);
    near(theme.right, board.right, 'переключатель темы справа');
  } else {
    near(theme.top, board.top, 'переключатель темы вровень с доской');
  }
  if (isDesktop(viewport)) near((await box(page, '#setup')).bottom, board.bottom, 'низ панели');
});

test('на компьютере пустое место подписано, с первым ходом подпись уходит', async ({ page, viewport }) => {
  await open(page);
  const hint = () => page.locator('#moves').evaluate((e) => getComputedStyle(e, '::after').content);
  if (!isDesktop(viewport)) return expect(page.locator('#moves')).toBeHidden(); // на телефоне места под списком нет
  expect(await hint()).toContain('Moves will appear here');
  const moves = await box(page, '#moves');
  expect(moves.top).toBeGreaterThan((await box(page, '#play .bar--nav')).bottom);
  expect(moves.bottom).toBeLessThan((await box(page, '#setup')).top);
  for (const sq of ['e2', 'e4']) await press(page, square(page, sq));
  await expect(page.locator('#moves button')).toHaveText(['e4']);
  expect(await hint()).toBe('none');
});

test('значок с подписью стоит по середине кнопки: пустые поля рисунка срезаны', async ({ page }) => {
  await open(page);
  await settled(page);
  // У стрелки «‹» нарисована только середина квадрата 24×24: поле слева срезано
  expect(Number((await page.locator('#undo svg').getAttribute('viewBox')).split(' ')[0])).toBeGreaterThan(4);
  const off = await page.evaluate(() => [...document.querySelectorAll('.bar button, .pill')].filter((b) => b.checkVisibility() && b.querySelector(':scope > svg') && b.querySelector(':scope > span')).map((b) => {
    const r = b.getBoundingClientRect();
    const [first, last] = [b.firstElementChild.getBoundingClientRect(), b.lastElementChild.getBoundingClientRect()];
    return [b.textContent.trim(), Math.round(((first.left + last.right) / 2 - (r.left + r.right) / 2) * 10) / 10];
  }).filter(([, d]) => Math.abs(d) > 1));
  expect(off).toEqual([]);
});

test('значок и подпись кнопки в одну строку на любой ширине', async ({ page, isMobile }) => {
  test.skip(isMobile, 'ширину меняем на компьютере');
  test.setTimeout(90_000); // 13 ширин на семи экранах: в Safari это около 32 с, впритык к обычным 30
  await open(page, { moves: GAME });
  const check = async (name) => {
    for (const [width, height] of [[320, 700], [360, 800], [375, 812], [384, 832], [390, 844], [430, 932], [768, 1024], [920, 700], [1280, 720], [568, 320], [667, 375], [720, 450], [844, 390]]) {
      await page.setViewportSize({ width, height });
      await settled(page);
      expect(await page.evaluate(() => {
        const out = [];
        const mid = (e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; };
        for (const b of document.querySelectorAll('.bar button, .tools .pick span')) {
          if (!b.getClientRects().length) continue;
          const text = b.textContent.trim();
          const svg = b.querySelector('svg, img');
          if (!svg) out.push(`${text}: нет значка`);
          const label = b.querySelector('span');
          if (svg?.getClientRects().length && label && Math.abs(mid(svg) - mid(label)) > 1.5) out.push(`${text}: не в одну строку`);
          if (label && label.getBoundingClientRect().height > (b.querySelector('small') ? 2.6 : 1.8) * parseFloat(getComputedStyle(label).fontSize)) out.push(`${text}: подпись в две строки`);
          const g = document.createRange(); g.selectNodeContents(b);
          const [r, box] = [g.getBoundingClientRect(), b.getBoundingClientRect()];
          if (r.left < box.left + 2 || r.right > box.right - 2) out.push(`${text}: тесно`);
        }
        return out;
      }), `${name}, ${width}×${height}`).toEqual([]);
      // Ход и оценка подсказки — в одну строку (на 568 места хватает только в две)
      if (width !== 568) expect(await page.locator('.hint__line').evaluateAll((all) => all.filter((e) => e.offsetHeight > 24).map((e) => e.textContent)), `подсказки: ${name}, ${width}`).toEqual([]);
    }
  };
  await check('игра');
  await page.locator('#playBot').click();
  await check('режимы');
  await page.locator('[data-mode="practice"]').click();
  await check('уровни');
  await page.locator('[data-level="easy"]').click();
  await check('сторона');
  await page.locator('[data-side="w"]').click();
  await check('бот');
  await page.locator('#botStop').click();
  await page.locator('#edit').click();
  await page.locator('#erase').click();
  await check('редактор');
  await page.locator('#cancel').click();
  await page.locator('#openReview').click();
  await expect(page.locator('#review-report')).toBeVisible({ timeout: 40_000 });
  await check('отчёт');
  await page.locator('#reviewStart').click();
  await check('ходы');
  await page.locator('#reviewOther').click();
  await check('загрузка');
});

test('подсказки в одну строку, даже длинные ходы', async ({ page }) => {
  await open(page, { start: '3r1r2/4P3/8/8/7k/8/8/K7 w - - 0 1', moves: [] });
  await expect(hints(page)).toHaveCount(3);
  await expect(hints(page).filter({ hasText: '=' }).first()).toBeVisible();
  await settled(page);
  await checkFit(page);
  for (const h of await hints(page).all()) {
    const ok = await h.evaluate((e) => {
      const b = e.getBoundingClientRect();
      const parts = [...e.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width);
      const mid = (r) => (r.top + r.bottom) / 2;
      return parts.every((r) => r.left >= b.left && r.right <= b.right && Math.abs(mid(r) - mid(b)) < 2);
    });
    expect(ok, await h.textContent()).toBe(true);
  }
});

test('редактор помещается, доска не прыгает', async ({ page, viewport }) => {
  await open(page, { moves: GAME });
  await settled(page);
  const before = await box(page, '#board');
  await page.locator('#edit').click();
  await page.evaluate(() => scrollTo(0, 0));
  await settled(page);
  await checkFit(page);
  const after = await box(page, '#board');
  near(after.width, before.width, 'размер доски');
  if (!isDesktop(viewport)) {
    near(after.top, before.top, 'верх доски');
    await expect(page.locator('#done')).toBeInViewport({ ratio: 1 }); // закреплена внизу
  }
});

test('шах не сдвигает доску', async ({ page }) => {
  await open(page, { moves: ['e2e4', 'e7e5', 'd1h5', 'a7a6', 'h5f7'] });
  await expect(page.locator('#alert')).toBeVisible();
  await settled(page);
  await checkFit(page);
  const top = (await box(page, '#board')).top;
  await page.locator('#undo').click();
  await expect(page.locator('#alert')).toBeHidden();
  await page.evaluate(() => scrollTo(0, 0));
  near((await box(page, '#board')).top, top, 'верх доски');
});

/** Весь видимый текст: размер, контраст с фоном, не вылез ли из кнопки. */
const texts = (page) => page.evaluate(() => {
  const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (color) => { g.clearRect(0, 0, 1, 1); g.fillStyle = color; g.fillRect(0, 0, 1, 1); const d = [...g.getImageData(0, 0, 1, 1).data]; d[3] /= 255; return d; };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
  const lum = (c) => { const [r, gr, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * gr + 0.0722 * b; };
  const out = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const text = walk.currentNode.data.trim();
    const e = walk.currentNode.parentElement;
    if (!text || e.closest('script, svg, .mark') || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const range = document.createRange(); range.selectNodeContents(walk.currentNode);
    const r = range.getBoundingClientRect();
    if (r.width < 2) continue;
    let alpha = 1;
    const layers = [];
    for (let x = e; x; x = x.parentElement) {
      const s = getComputedStyle(x);
      alpha *= s.opacity;
      const c = rgba(s.backgroundColor);
      if (c[3]) layers.push(c);
      if (c[3] === 1) break;
    }
    const bg = layers.reverse().reduce((under, c) => over(c, under), [255, 255, 255]);
    const ink = rgba(getComputedStyle(e).color); ink[3] *= alpha;
    const [a, b] = [lum(over(ink, bg)), lum(bg)].sort((x, y) => y - x);
    const box = e.closest('button')?.getBoundingClientRect();
    out.push({
      text, size: parseFloat(getComputedStyle(e).fontSize), coord: !!e.closest('.sq'), disabled: !!e.closest(':disabled'),
      contrast: (a + 0.05) / (b + 0.05), cut: !!box && (r.left < box.left || r.right > box.right || r.top < box.top - 1 || r.bottom > box.bottom + 1),
    });
  }
  return out;
});

test('текст: только размеры из шкалы, хорошо виден, не режется при широких интервалах', async ({ page, isMobile }) => {
  test.skip(isMobile, 'ширину меняем на компьютере');
  test.setTimeout(120_000);
  await open(page, { moves: GAME });
  const check = async (name) => {
    for (const colorScheme of ['light', 'dark']) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, colorScheme);
      for (const [width, height] of [[320, 700], [390, 844], [720, 450], [920, 700], [1440, 900]]) {
        await page.setViewportSize({ width, height });
        await settled(page);
        const at = `${name}, ${width}, ${colorScheme}`;
        const all = await texts(page);
        expect([...new Set(all.filter((t) => (t.coord ? t.size < 10 : ![12, 14, 16, 22, 34].includes(t.size))).map((t) => `${t.text} ${t.size}`))], `размеры: ${at}`).toEqual([]);
        expect([...new Set(all.filter((t) => !t.disabled && t.contrast < 4.5).map((t) => `${t.text} ${t.contrast.toFixed(2)}`))], `контраст: ${at}`).toEqual([]);
        if (colorScheme === 'dark') continue;
        // Пользователь раздвинул буквы, слова и строки (WCAG 1.4.12)
        await page.evaluate(() => {
          const style = document.createElement('style');
          style.id = 'spacing';
          style.textContent = '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; }';
          document.head.append(style);
        });
        const cut = (await texts(page)).filter((t) => t.cut).map((t) => t.text);
        if (await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)) cut.push('страница шире экрана');
        await page.evaluate(() => document.getElementById('spacing').remove());
        expect(cut, `обрезано при широких интервалах: ${at}`).toEqual([]);
      }
    }
  };
  await expect(hints(page)).toHaveCount(3);
  await check('игра');
  await page.locator('#playBot').click();
  await page.locator('[data-mode="practice"]').click();
  await check('уровни');
  await page.locator('[data-level="easy"]').click();
  await check('сторона');
  await page.locator('[data-side="w"]').click();
  await check('бот');
  await page.locator('#botStop').click();
  await page.locator('#edit').click();
  await check('редактор');
  await page.locator('#cancel').click();
  await page.locator('#openReview').click();
  await expect(page.locator('#review-report')).toBeVisible({ timeout: 40_000 });
  await check('отчёт');
  await page.locator('#reviewStart').click();
  await check('ходы');
  await page.locator('#reviewOther').click();
  await check('загрузка');
});

// Пальцем попасть легко: у каждой кнопки зона нажатия не меньше 44 px (у строк записи партии — 24), а вид прежний и соседей она не перекрывает.
const touchAreas = (page) => page.evaluate(async () => {
  const out = [];
  const all = [...document.querySelectorAll('.bar button, .hint, .pick label, .moves button, .pill')].filter((e) => e.getClientRects().length && !e.closest('[hidden]'));
  const owner = (x, y) => { const t = document.elementFromPoint(x, y); return t && all.find((c) => c === t || c.contains(t)); };
  for (const e of all) {
    e.scrollIntoView({ block: 'center', behavior: 'instant' });
    await new Promise(requestAnimationFrame);
    const r = e.getBoundingClientRect();
    const name = e.id || e.textContent.trim().slice(0, 16);
    if (r.top < 30 || r.bottom > innerHeight - 30) continue; // у края экрана палец дальше всё равно не попадёт
    let up = 0, down = 0;
    while (up < 30 && owner(r.x + r.width / 2, r.y + r.height / 2 - up - 1) === e) up++;
    while (down < 30 && owner(r.x + r.width / 2, r.y + r.height / 2 + down + 1) === e) down++;
    // Строки записи партии стоят вплотную, как в любом плотном списке: им хватает нормы WCAG в 24 px.
    const need = e.closest('.moves') ? 24 : 44;
    if (up + down + 1 < need) out.push(`${name}: ${up + down + 1} px`);
    for (const [fx, fy] of [[0.5, 0.1], [0.5, 0.9], [0.1, 0.5], [0.9, 0.5]]) {
      const o = owner(r.x + r.width * fx, r.y + r.height * fy);
      if (o && o !== e) { out.push(`${name} закрыт кнопкой ${o.id || o.textContent.trim().slice(0, 16)}`); break; }
    }
  }
  return out;
});

test('сенсорный экран: зоны нажатия 44 px, фокус не уходит под кнопку расстановки', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'только для сенсорных экранов');
  await open(page, { moves: GAME });
  await expect(hints(page)).toHaveCount(3);
  await settled(page);
  expect(await touchAreas(page), 'главный экран').toEqual([]);
  await page.locator('#openReview').click(); // партия с доски разбирается сразу
  await expect(page.locator('#review-report')).toBeVisible({ timeout: 60_000 });
  expect(await touchAreas(page), 'итоги разбора').toEqual([]);
  await page.locator('#reviewStart').click();
  expect(await touchAreas(page), 'разбор по ходам').toEqual([]);
  await page.locator('[data-review-close]:visible').first().click();
  await page.locator('#edit').click();
  expect(await touchAreas(page), 'расстановка').toEqual([]);
  await page.evaluate(() => scrollTo(0, 0));
  const hidden = [];
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    const name = await page.evaluate(() => {
      const e = document.activeElement;
      const bar = document.querySelector('.row--go');
      if (!e || e === document.body || bar.contains(e) || getComputedStyle(bar).position !== 'sticky') return null;
      const r = (e.matches('input') ? e.parentElement : e).getBoundingClientRect();
      const g = bar.getBoundingClientRect();
      return r.bottom > g.top + 1 && r.top < g.bottom && r.right > g.left && r.left < g.right ? e.id || e.parentElement.textContent.trim().slice(0, 16) : null;
    });
    if (name) hidden.push(name);
  }
  expect(hidden, 'фокус под кнопкой Show best moves').toEqual([]);
});

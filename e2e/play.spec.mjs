import { expect, hints, open, press, settled, square, test } from './helpers.mjs';

test('движок показывает три хода и шансы в сумме 100%', async ({ page }) => {
  await open(page);
  await expect(hints(page)).toHaveCount(3);
  await expect(page.locator('#hints')).not.toContainText(/Excellent|Good|Norm/); // только ходы и оценка
  await expect(page.locator('#hints img')).toHaveCount(0); // фигуры только в записи партии
  await expect(page.locator('#tagText')).toHaveText(/^Depth \d+$/);
  const [w, b] = await page.locator('#oddsW, #oddsB').allTextContents();
  expect(w).toMatch(/^\d+%$/);
  expect(parseInt(w, 10) + parseInt(b, 10)).toBe(100);
});

test('ход нажатием, назад, вперёд, новая партия', async ({ page, hasTouch }) => {
  await open(page);
  await settled(page);
  await press(page, square(page, 'e2'), hasTouch);
  await expect(square(page, 'e4')).toHaveAttribute('aria-label', /legal move/);
  await press(page, square(page, 'e4'), hasTouch);
  await expect(page.locator('#title')).toHaveText('Black moves');
  await expect(page.locator('#moves button')).toHaveText(['e4']);

  await page.locator('#undo').click();
  await expect(page.locator('#title')).toHaveText('White moves');
  await page.locator('#redo').click();
  await expect(page.locator('#title')).toHaveText('Black moves');
  await page.locator('#restart').click();
  await expect(page.locator('#moves button')).toHaveCount(0);
});

test('нажатие на подсказку делает этот ход', async ({ page }) => {
  await open(page);
  const first = hints(page).first();
  const san = await first.locator('.hint__san').textContent();
  await first.click();
  await expect(page.locator('#moves button').first()).toHaveText(san);
});

test('партия сохраняется после перезагрузки', async ({ page }) => {
  await open(page, { moves: ['e2e4', 'e7e5', 'g1f3'] });
  await expect(page.locator('#moves button')).toHaveText(['e4', 'e5', 'Nf3']);
  await page.locator('#undo').click();
  await page.reload();
  await expect(page.locator('#title')).toHaveText('White moves');
  await expect(page.locator('#moves button')).toHaveCount(3);
});

test('шах и мат видны в заголовке', async ({ page }) => {
  await open(page, { moves: ['e2e4', 'e7e5', 'd1h5', 'a7a6', 'h5f7'] });
  await expect(page.locator('#alert')).toBeVisible();
  await open(page); // та же вкладка: сохранённая партия остаётся
  await page.evaluate(() => localStorage.setItem('game', JSON.stringify({
    start: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4'], cursor: 4,
  })));
  await page.reload();
  await expect(page.locator('#title')).toHaveText('Checkmate');
  await expect(page.locator('.mate svg')).toBeVisible(); // значок мата над королём
  await expect(page.locator('#note')).toHaveText('Black wins');
  await expect(page.locator('#oddsB')).toHaveText('100%');
});

test('игра за чёрных переворачивает доску и шкалу', async ({ page }) => {
  await open(page);
  await settled(page);
  await page.getByRole('radio', { name: 'Black' }).first().check();
  // Фигура едет к такой же напротив: ладья прямо вверх, король на соседнюю вертикаль.
  const ride = (sq) => page.evaluate((s) => document.querySelector(`.piece[data-sq="${s}"]`).getAnimations()[0]
    ?.effect.getKeyframes().map((k) => k.transform.replace(', 0%', '')), sq);
  expect(await Promise.all(['a1', 'h1', 'e1', 'e8'].map(ride))).toEqual([
    ['translate(700%, 700%)', 'translate(700%)'], ['translate(0%, 700%)', 'translate(0%)'],
    ['translate(400%, 700%)', 'translate(300%)'], ['translate(400%)', 'translate(300%, 700%)'],
  ]);
  await expect(page.locator('.sq').first()).toHaveAttribute('data-sq', 'h1');
  await expect(page.locator('#eval')).toHaveClass(/flip/);
});

test('редактор: очистить, поставить фигуру, получить ходы', async ({ page, hasTouch }) => {
  await open(page);
  await page.locator('#edit').click();
  await expect(page.locator('#editor h1')).toBeVisible();
  await page.locator('#setKings').click();
  await settled(page);
  await press(page, page.locator('#palette [data-code="wQ"]'), hasTouch);
  await press(page, square(page, 'd4'), hasTouch);
  await page.locator('#done').click();
  await expect(page.locator('#play h1')).toBeVisible();
  await expect(hints(page)).toHaveCount(3);
  expect(await page.evaluate(() => JSON.parse(localStorage.game).start)).toMatch(/^4k3\/8\/8\/8\/3Q4\/8\/8\/4K3 w/);
});

test('редактор: невозможная позиция объясняется и не принимается', async ({ page, hasTouch }) => {
  await open(page);
  await page.locator('#edit').click();
  await page.locator('#setKings').click();
  await settled(page);
  await press(page, page.locator('#palette [data-code="wQ"]'), hasTouch);
  await press(page, square(page, 'e4'), hasTouch); // шах чёрным при ходе белых
  await page.locator('#done').click();
  await expect(page.locator('#error')).toContainText('Black is in check');
  await expect(page.locator('#editor h1')).toBeVisible();
});

test('ссылка на расширение видна только на компьютере', async ({ page, hasTouch }) => {
  await open(page);
  const link = page.getByRole('link', { name: 'Download extension' });
  if (hasTouch) { await expect(link).toBeHidden(); return; }
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', 'https://fidoiy.github.io/chess-assistant/chess-assistant-extension.zip');
});

test('время на ход: первые ходы видны сразу, дальше движок считает глубже', async ({ page }) => {
  await open(page, { time: 5000, start: 'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N2N2/PP2BPPP/R1BQ1RK1 w - - 0 9', moves: [] });
  await expect(page.locator('#time label')).toHaveText(['1 s', '3 s', '5 s']);
  await expect(hints(page)).toHaveCount(3);
  const tag = page.locator('#tagText');
  await expect(tag).toHaveText(/^Depth \d+…$/); // ходы уже есть, а движок ещё думает
  const depth = async () => Number((await tag.textContent()).match(/\d+/)[0]);
  const early = await depth();
  await expect(tag).toHaveText(/^Depth \d+$/);
  await expect(hints(page)).toHaveCount(3);
  expect(await depth()).toBeGreaterThan(early);
});

test('пока движок уточняет ходы, подсказки не мерцают', async ({ page }) => {
  await open(page, { time: 5000, start: 'r2q1rk1/1b1nbppp/p2ppn2/1p6/3NPP2/1BN1B3/PPPQ2PP/2KR3R w - - 0 12', moves: [] });
  await expect(hints(page)).toHaveCount(3);
  await settled(page);
  await expect(page.locator('#tagText')).toHaveText(/…$/);
  await page.evaluate(() => {
    window.blinks = [];
    const keep = (e) => { if (e.target.closest('#hints, #board')) window.blinks.push(e.animationName); };
    document.addEventListener('animationstart', keep);
    const names = () => [...document.querySelectorAll('.hint__san')].map((e) => e.textContent).join();
    let last = names();
    // Карточки пересоздаются, только если сменились сами ходы
    new MutationObserver(() => { const now = names(); if (now === last) window.blinks.push('перерисовано зря'); last = now; }).observe(document.getElementById('hints'), { childList: true });
  });
  await expect(page.locator('#tagText')).toHaveText(/^Depth \d+$/);
  expect(await page.evaluate(() => window.blinks)).toEqual([]);
});

test('продолжение под курсором не стирается, пока движок считает', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'наведение есть только у мыши');
  await open(page, { time: 5000, start: 'r2q1rk1/1b1nbppp/p2ppn2/1p6/3NPP2/1BN1B3/PPPQ2PP/2KR3R w - - 0 12', moves: [] });
  const tag = page.locator('#tagText');
  await expect(hints(page)).toHaveCount(3);
  await settled(page);
  await hints(page).first().hover();
  await expect(tag).toHaveText(/^12\. /);
  await page.evaluate(() => {
    window.lost = [];
    const e = document.getElementById('tagText');
    new MutationObserver(() => { if (e.textContent.startsWith('Depth')) window.lost.push(e.textContent); }).observe(e, { childList: true });
  });
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => window.lost)).toEqual([]);
  await page.locator('#title').hover();
  await expect(tag).toHaveText(/^Depth \d+/);
});

test('прежние 8 секунд становятся пятью', async ({ page }) => {
  await open(page, { time: 8000 });
  await expect(page.locator('#time input:checked')).toHaveValue('5000');
});

test('единственный ход долго не обдумывают', async ({ page }) => {
  await open(page, { time: 5000, start: '7k/7p/8/8/8/8/P5q1/7K w - - 0 1', moves: [] });
  await expect(page.locator('#tagText')).toHaveText(/^Depth \d+$/, { timeout: 4000 });
  await expect(hints(page)).toHaveCount(1);
});

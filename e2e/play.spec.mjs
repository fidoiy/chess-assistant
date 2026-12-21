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

test('время на ход: ходы появляются один раз, когда движок досчитал', async ({ page }) => {
  await open(page, { time: 5000, start: 'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N2N2/PP2BPPP/R1BQ1RK1 w - - 0 9', moves: [] });
  await expect(page.locator('#time label')).toHaveText(['1 s', '3 s', '5 s']);
  const tag = page.locator('#tagText');
  await expect(tag).toHaveText(/^Depth \d+…$/); // движок думает, ходов ещё нет
  await expect(hints(page)).toHaveCount(0);
  await page.evaluate(() => {
    window.shown = 0;
    new MutationObserver(() => { if (document.querySelector('button.hint')) window.shown++; }).observe(document.getElementById('hints'), { childList: true });
  });
  await expect(tag).toHaveText(/^Depth \d+$/);
  await expect(hints(page)).toHaveCount(3);
  expect(await page.evaluate(() => window.shown)).toBe(1); // показаны сразу итоговые, без промежуточных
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

test('правая кнопка рисует стрелки и клетки, на партию это не влияет', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'нужна мышь');
  await open(page, { moves: ['e2e4', 'e7e5'] });
  await settled(page);
  const at = async (sq) => { const b = await square(page, sq).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const draw = async (from, to) => {
    await page.mouse.move(...await at(from));
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(...await at(to), { steps: 4 });
    await page.mouse.up({ button: 'right' });
  };
  const arrows = page.locator('.sketch g');
  await draw('g1', 'f3');
  await draw('d1', 'h5');
  await draw('f7', 'f7');
  await expect(arrows).toHaveCount(2);
  await expect(page.locator('.sketch rect')).toHaveCount(1);
  // Конь — буквой «Г»: у линии есть скруглённый угол; стрелка выходит из-за фигуры
  await expect(page.locator('.sketch g[data-path="g1f3"] .shaft')).toHaveAttribute('d', /Q/);
  await expect(page.locator('.sketch g[data-path="d1h5"] .shaft')).not.toHaveAttribute('d', /Q/);
  await expect(page.locator('.sketch image')).toHaveCount(2);
  await expect(page.locator('#moves button')).toHaveCount(2);
  await draw('d1', 'h5'); // та же стрелка ещё раз — стирает
  await expect(arrows).toHaveCount(1);
  await page.mouse.click(...await at('e6')); // левая кнопка убирает всё
  await expect(page.locator('.sketch > *')).toHaveCount(0);
  await draw('a2', 'a4');
  await page.locator('#undo').click(); // и другая позиция тоже
  await expect(arrows).toHaveCount(0);
});

test('▶ проигрывает партию с начала, любое нажатие останавливает; последний ход — одной кнопкой', async ({ page }) => {
  await open(page, { moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'] });
  const current = page.locator('#moves [aria-current]');
  const auto = page.locator('#auto');
  await auto.click();
  await expect(auto).toHaveAttribute('aria-label', 'Pause');
  await expect(current).toHaveCount(0);
  await expect(current).toHaveText('Nc6');
  await expect(auto).toHaveAttribute('aria-label', 'Play');
  await expect(page.locator('#end')).toBeDisabled();
  await auto.click();
  await page.locator('#redo').click();
  await expect(auto).toHaveAttribute('aria-label', 'Play');
  await page.waitForTimeout(1200);
  await expect(current).toHaveText('e4');
  await page.locator('#end').click();
  await expect(current).toHaveText('Nc6');
});

test('клавиши останавливают показ, даже когда фокус на ▶', async ({ page }) => {
  await open(page, { moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'] });
  const current = page.locator('#moves [aria-current]');
  await page.locator('#auto').focus();
  await page.keyboard.press('Enter');
  await expect(current).toHaveText('e5');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#auto')).toHaveAttribute('aria-label', 'Play');
  const at = await current.textContent();
  await page.waitForTimeout(1200);
  await expect(current).toHaveText(at);
});

test('над кнопкой-значком написано, что она делает', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'нужна мышь');
  await open(page, { moves: ['e2e4', 'e7e5'] });
  const tip = page.locator('.bubble');
  for (const [id, text] of [['start', 'First move'], ['undo', 'Previous move'], ['auto', 'Play / Pause'], ['restart', 'Restart']]) {
    await page.locator(`#${id}`).hover();
    await expect(tip).toHaveClass(/\bon\b/);
    await expect(tip).toHaveText(text);
  }
  await page.locator('#restart').click(); // действие сменилось под курсором
  await expect(tip).toHaveText('Restore');
  await page.mouse.move(5, 5);
  await expect(tip).not.toHaveClass(/\bon\b/);
});

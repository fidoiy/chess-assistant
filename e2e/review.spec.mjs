import { expect, hints, open, press, settled, square, test } from './helpers.mjs';

const GAME = ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'];
const PGN = '[White "Alexandra Konstantinopolskaya"]\n[Black "Boris"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1';

test.describe.configure({ timeout: 60_000 }); // анализ партии на загруженном процессоре

/** Место кнопки на странице, без учёта прокрутки. */
const place = (page) => page.evaluate(() => document.getElementById('reviewNext').getBoundingClientRect().top + scrollY);

async function fits(page) {
  expect(await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const out = document.documentElement.scrollWidth > w ? ['страница шире экрана'] : [];
    for (const e of document.querySelectorAll('#review :is(button, h1, .coach, table, textarea, .pick label)')) {
      const b = e.getBoundingClientRect();
      if (!b.width) continue;
      const name = e.id || e.className || e.textContent.trim();
      if (b.left < -0.5 || b.right > w + 0.5) out.push(`${name} за краем`);
      if (!e.matches('textarea') && e.scrollWidth > e.clientWidth + 1) out.push(`${name} обрезан`);
    }
    return out;
  })).toEqual([]);
}

test('разбор партии с доски: отчёт, ходы, возврат', async ({ page, hasTouch, viewport }) => {
  await open(page, { moves: GAME });
  await settled(page);
  await page.locator('#openReview').click();
  await expect(page.locator('#review-report')).toBeVisible({ timeout: 40_000 });
  await expect(page.locator('#headline')).toContainText('Checkmate. White wins.');
  for (const id of ['#accW', '#accB']) await expect(page.locator(id)).toHaveText(/^\d+\.\d$/);
  for (const row of await page.locator('#counts tr').allTextContents()) expect(row).not.toMatch(/^0\D+0$/); // пустых строк нет
  await settled(page);
  await fits(page);

  await page.locator('#reviewStart').click();
  await expect(page.locator('#coachTitle')).toContainText('e4 is');
  expect(await page.evaluate(() => scrollY)).toBe(0); // отчёт был прокручен, доска снова видна
  await expect(page.locator('#reviewMoves button')).toHaveCount(7);
  for (let i = 0; i < 5; i++) await page.locator('#reviewNext').click();
  // 3… Nf6 пропускает мат
  await expect(page.locator('#coachTitle')).toHaveText('Nf6 is a blunder');
  await expect(page.locator('#coachText')).toContainText('mate in 1, starting with Qxf7#');
  await settled(page);
  await fits(page);
  await page.evaluate(() => scrollTo(0, 0)); // Playwright сам прокручивает страницу перед нажатием
  if (viewport.width < 920 && viewport.height > 600) { // доска, пояснение и кнопки на одном экране
    await expect(page.locator('#board')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#reviewNext')).toBeInViewport({ ratio: 1 });
  }

  const before = await place(page);
  await page.locator('#reviewNext').click();
  expect(await place(page)).toBeCloseTo(before, 0);
  await expect(page.locator('#coachText')).toHaveText('Checkmate. White wins.');
  await expect(page.locator('canvas.salute')).toHaveCount(1); // мат в разборе — тоже салют
  await expect(page.locator('#reviewNext')).toBeDisabled();

  await page.locator('#reviewBack').click();
  await expect(page.locator('#coachTitle')).toHaveText('Nf6 is a blunder');
  await page.locator('#scrub').fill('1');
  await expect(page.locator('#coachTitle')).toContainText('e4 is');

  // Фигуры в разборе не двигаются, партия на доске остаётся прежней.
  await page.locator('#reviewMoves button').first().click();
  await press(page, square(page, 'e7'), hasTouch);
  await expect(page.locator('.sq.to')).toHaveCount(0);
  await page.getByRole('radio', { name: 'Summary' }).check();
  await expect(page.locator('#headline')).toBeVisible();
  await page.locator('#review').getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('#title')).toHaveText('Checkmate');
  await expect(page.locator('#moves button')).toHaveCount(7);
});

test('разбор по PGN за чёрных, ошибки понятны, партия на доске цела', async ({ page, hasTouch }) => {
  await open(page);
  await settled(page);
  await press(page, square(page, 'g1'), hasTouch);
  await expect(page.locator('.sq.to')).toHaveCount(2);
  await page.locator('#openReview').click();
  await expect(page.locator('.sq.to, .sq.sel')).toHaveCount(0);
  await page.locator('#source').fill('');
  await expect(page.locator('#reviewGo')).toBeDisabled(); // нечего разбирать
  await page.locator('#source').fill('1. e4 e5 2. Nf3 *');
  await expect(page.locator('#found')).toContainText('not finished');
  await expect(page.locator('#reviewGo')).toBeDisabled();
  await settled(page);
  await fits(page);
  await page.locator('#source').fill(PGN);
  await expect(page.locator('#found')).toHaveText('Game readyAlexandra Konstantinopolskaya vs Boris, 2 moves, 0–1');
  await page.locator('#reviewSide').getByRole('radio', { name: 'Black' }).check();
  await expect(page.locator('.sq').first()).toHaveAttribute('data-sq', 'h1'); // доска повернулась сразу
  await page.locator('#reviewGo').click();
  await expect(page.locator('#review-report')).toBeVisible({ timeout: 40_000 });
  await expect(page.locator('#nameB')).toHaveText('Boris');
  await expect(page.locator('.sq').first()).toHaveAttribute('data-sq', 'h1');
  await settled(page);
  await fits(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('#title')).toHaveText('White moves');
  await expect(page.locator('.sq').first()).toHaveAttribute('data-sq', 'a8');
  await expect(hints(page)).toHaveCount(3);
});

test('отмена посреди анализа возвращает к игре', async ({ page }) => {
  // Короткая партия считается быстрее, чем тест успевает нажать: движки разбора (только у них лимит узлов) не отвечают.
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (m) { if (!/^go .* nodes /.test(m)) post.call(this, m); };
  });
  await open(page, { moves: GAME.slice(0, 6) });
  await page.locator('#openReview').click();
  await page.locator('#review-wait').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('#title')).toHaveText('White moves');
  await expect(hints(page)).toHaveCount(3);
});

test('FEN открывается на доске, прежняя партия возвращается', async ({ page }) => {
  await open(page, { moves: GAME });
  await page.locator('#openReview').click();
  await expect(page.locator('#review-report')).toBeVisible({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Load game' }).click();
  await page.locator('#source').fill('https://lichess.org/analysis/standard/6k1/5ppp/8/8/8/8/8/R5K1_w_-_-_0_1');
  await expect(page.locator('#reviewGo')).toHaveText('Show best moves');
  await page.locator('#reviewGo').click();
  await expect(hints(page).first()).toContainText('Ra8');
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.locator('#moves button')).toHaveCount(7);
});

test('ссылка Lichess: партия открывается сразу, анализ идёт вместе с ходами', async ({ page }) => {
  // Один движок: с несколькими соседние позиции бывают готовы разом, и доска перескакивает через ход.
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 2 }));
  let asked = 0;
  await page.route('https://lichess.org/**', (r) => {
    asked += 1;
    if (r.request().url().includes('aaaaaaaa')) return r.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' } });
    return r.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: {
      status: 'mate', variant: 'standard', winner: 'white', moves: 'e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#',
      players: { white: { user: { name: 'Anna' } }, black: { user: { name: 'Boris' } } },
    } });
  });
  await open(page);
  await page.locator('#openReview').click();
  await page.locator('#source').fill('https://lichess.org/aaaaaaaa');
  await expect(page.locator('#found')).toHaveClass('found bad');
  await expect(page.locator('#found')).toContainText('no public game');
  await page.locator('#source').fill('https://lichess.org/q7ZvsdUF');
  await expect(page.locator('#found')).toHaveClass('found ok');
  await expect(page.locator('#found')).toHaveText('Lichess game loadedAnna vs Boris, 4 moves, 1–0');
  await settled(page);
  await fits(page);
  // Запоминаем позиции, которые доска показала во время анализа.
  await page.evaluate(() => {
    window.seen = new Set();
    new MutationObserver(() => {
      if (!document.getElementById('review-wait').hidden) window.seen.add([...document.querySelectorAll('.sq.last')].map((s) => s.dataset.sq).sort().join(''));
    }).observe(document.querySelector('.pieces'), { childList: true });
  });
  await page.locator('#reviewGo').click();
  await expect(page.locator('#review-report')).toBeVisible({ timeout: 40_000 });
  expect(await page.evaluate(() => [...window.seen])).toEqual(expect.arrayContaining(['e2e4', 'e5e7', 'd1h5', 'b8c6', 'c4f1']));
  expect(asked).toBe(2); // вторая ссылка скачана один раз
});

test('одна и та же партия получает одну и ту же точность', async ({ page }) => {
  const review = async () => {
    await open(page, { moves: ['e2e4', 'e7e5', 'f2f4', 'e5f4', 'f1c4', 'd8h4', 'e1f1', 'b7b5', 'c4b5', 'g8f6'] });
    await page.locator('#openReview').click();
    await expect(page.locator('#review-report')).toBeVisible({ timeout: 40_000 });
    return page.locator('#review-report').textContent();
  };
  const first = await review();
  expect(await review()).toBe(first);
});

/** Сетка: четыре колонки от края до края доски или панели, между блоками 16 px, на низком телефоне 12. */
test('разбор стоит по сетке на любой ширине', async ({ page, isMobile }) => {
  test.skip(isMobile, 'ширину меняем на компьютере');
  await open(page, { moves: GAME });
  await page.locator('#openReview').click();
  await expect(page.locator('#review-report')).toBeVisible({ timeout: 40_000 });
  for (const view of ['Summary', 'Moves', 'load']) {
    if (view === 'load') await page.getByRole('button', { name: 'Load game' }).click();
    else await page.getByRole('radio', { name: view }).check();
    for (const [width, height] of [[320, 700], [360, 860], [375, 812], [540, 900], [768, 1024], [919, 900], [920, 700], [1024, 768], [1100, 800], [1280, 720], [1440, 900], [1920, 1080], [844, 390]]) {
      await page.setViewportSize({ width, height });
      await settled(page);
      await fits(page);
      const bad = await page.evaluate(() => {
        const out = [];
        const seen = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length);
        const r = (e) => e.getBoundingClientRect();
        const name = (e) => e.id || e.className;
        const rows = seen('#review > :not(h1)').sort((a, b) => r(a).top - r(b).top);
        const [left, right] = [r(rows[0]).left, r(rows[0]).right];
        const col = (right - left) / 4;
        const space = innerWidth <= 540 && innerHeight < 700 ? 12 : 16;
        const near = (a, b, what) => { if (Math.abs(a - b) > 1) out.push(`${what}: ${a.toFixed(1)} вместо ${b.toFixed(1)}`); };
        for (const e of rows) { near(r(e).left, left, `${name(e)} слева`); near(r(e).right, right, `${name(e)} справа`); }
        rows.slice(1).forEach((e, i) => near(r(e).top - r(rows[i]).bottom, space, `отступ ${name(rows[i])} / ${name(e)}`));
        for (const [a, b] of [['.coach', '.bar--steps']]) if (seen(a)[0]) near(r(seen(b)[0]).top - r(seen(a)[0]).bottom, space, `отступ ${a} / ${b}`);
        if (seen('.bar--steps')[0]) [...seen('.bar--steps button')].forEach((e, i) => near(r(e).left, left + col * 2 * i, `${name(e)} в колонке ${i + 1}`));
        for (const tr of seen('#counts tr, .acc')) {
          near(r(tr.children[1]).left, left + col, 'столбец названий');
          near(r(tr.children[2]).left, left + col * 3, 'столбец чёрных');
          near(r(tr.children[2]).right, right, 'правый край таблицы');
        }
        const text = (e) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); };
        for (const td of seen('#counts td:last-child')) near(text(td).right, text(document.getElementById('accB')).right, 'цифры чёрных под точностью');
        for (const s of seen('#counts th span')) {
          near((r(s.firstChild).left + r(s.lastChild).right) / 2, (left + right) / 2, 'оценки по центру');
        }
        for (const e of seen('#reviewMoves, .report__table')) if (r(e).height < 72) out.push(`${name(e)} схлопнут до ${r(e).height}`);
        if (innerWidth >= 920) { // ничего не ниже доски
          const end = r(document.getElementById('board')).bottom;
          if (r(rows.at(-1)).bottom > end + 1) out.push(`${name(rows.at(-1))} ниже доски на ${Math.round(r(rows.at(-1)).bottom - end)}`);
        }
        return out;
      });
      expect(bad, `${view}, ${width}×${height}`).toEqual([]);
    }
  }
});

test('редактор: рокировка одним ответом на сторону', async ({ page }) => {
  await open(page);
  await page.locator('#edit').click();
  const pick = (side, answer) => page.getByRole('radiogroup', { name: `${side} can castle` }).getByRole('radio', { name: answer });
  await expect(pick('White', 'Yes')).toBeChecked();
  await pick('White', 'No').check();
  await page.locator('#done').click();
  expect(await page.evaluate(() => JSON.parse(localStorage.game).start)).toContain(' w kq ');
  await page.locator('#edit').click();
  await expect(pick('White', 'No')).toBeChecked();
  await expect(pick('Black', 'Yes')).toBeChecked();
  await page.locator('#setKings').click(); // ладей нет — рокировать нельзя
  await expect(pick('Black', 'No')).toBeChecked();
  await expect(pick('Black', 'Yes')).toBeDisabled();
});

test('вставка: мимо поля, ссылка внутри сообщения, Enter', async ({ page }) => {
  await page.route('https://lichess.org/**', (r) => r.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: {
    status: 'mate', variant: 'standard', winner: 'black', moves: 'f3 e5 g4 Qh4#', players: { white: { user: { name: 'Anna' } }, black: { user: { name: 'Boris' } } },
  } }));
  await open(page);
  await page.locator('#openReview').click();
  await page.evaluate(() => { // Ctrl + V, когда курсор не в поле
    const clipboardData = new DataTransfer();
    clipboardData.setData('text', 'Look at this game: https://lichess.org/q7ZvsdUF!');
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('#found')).toContainText('Anna vs Boris');
  await page.locator('#source').fill('lichess.org/q7ZvsdUF');
  await expect(page.locator('#found')).toHaveClass('found ok');
  await page.locator('#source').press('Enter');
  await expect(page.locator('#review-report')).toBeVisible({ timeout: 40_000 });
});

test('кнопка рядом с полем: Back, а когда что-то вставлено — Clear', async ({ page }) => {
  await open(page, { moves: GAME });
  await settled(page);
  await page.locator('#openReview').click();
  await expect(page.locator('#review-report')).toBeVisible({ timeout: 40_000 });
  await page.locator('#reviewOther').click();
  const second = page.locator('#reviewCancel');
  await expect(second).toHaveText('Back');
  await page.locator('#source').fill(PGN);
  await expect(page.locator('#found')).toHaveClass('found ok');
  await expect(second).toHaveText('Clear');
  await page.locator('#source').blur(); // клавиатура телефона закрыта
  await second.click();
  await expect(page.locator('#source')).toHaveValue('');
  await expect(page.locator('#source')).not.toBeFocused(); // Clear не открывает её снова
  await expect(page.locator('#reviewGo')).toBeDisabled();
  await expect(second).toHaveText('Back');
  await second.click(); // всегда на главную, даже если разбор был открыт
  await expect(page.locator('#review')).toBeHidden();
  await expect(page.locator('#play')).toBeVisible();
  await expect(page.locator('#moves button')).toHaveCount(7);
  await page.locator('#openReview').click(); // анализ сохранился
  await expect(page.locator('#review-report')).toBeVisible();
  await page.locator('#reviewOther').click();
  await page.locator('#source').fill('e4');
  await expect(second).toHaveText('Clear');
  await page.locator('#source').fill(''); // стёрли сами — снова Back
  await expect(second).toHaveText('Back');
  await page.locator('#source').fill('e4'); // печатают: клавиатура открыта
  await second.click();
  await expect(page.locator('#source')).toBeFocused(); // и остаётся открытой
});

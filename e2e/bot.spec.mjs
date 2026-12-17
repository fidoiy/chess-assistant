import { expect, hints, open, press, settled, square, test } from './helpers.mjs';

test.describe.configure({ timeout: 60_000 });

const play = async (page, level = 'Easy', mode = 'Learn') => {
  await page.locator('#playBot').click();
  await page.locator('#botModes').getByRole('button', { name: mode }).click();
  await page.locator('#botLevels').getByRole('button', { name: level }).click();
};
const start = async (page, options, level, mode) => {
  await open(page, options);
  await settled(page);
  await play(page, level, mode);
  await expect(page.locator('#tagText')).toHaveText('Your move');
};
const move = async (page, from, to, hasTouch) => {
  await press(page, square(page, from), hasTouch);
  await press(page, square(page, to), hasTouch);
};
const list = (page) => page.locator('#moves button');

test('учёба: бот отвечает, ход объяснён, подсказка только по кнопке', async ({ page, hasTouch }) => {
  await start(page);
  await expect(page.locator('#botTitle')).toHaveText('Make your move');
  await page.waitForTimeout(1500); // анализ закончен, но подсказок нет
  await expect(page.locator('.hint')).toHaveCount(0);
  await page.locator('#botHint').click();
  await expect(hints(page)).toHaveCount(3);
  await move(page, 'f2', 'f3', hasTouch);
  await expect(list(page)).toHaveCount(2);
  await expect(page.locator('#tagText')).toHaveText('Your move');
  await expect(page.locator('#botTitle')).toHaveText(/^f3 is an? /);
  await expect(page.locator('#botText')).toContainText('was stronger');
  await expect(page.locator('.hint')).toHaveCount(0);

  await page.locator('#undo').click(); // сразу к своему ходу, мимо ответа бота
  await expect(page.locator('#title')).toHaveText('White moves');
  await expect(page.locator('#undo')).toBeDisabled();
  await move(page, 'e2', 'e4', hasTouch);
  await expect(list(page)).toHaveCount(2);
  await expect(list(page).first()).toHaveText('e4');
});

test('тренировка: ни подсказок, ни оценок', async ({ page, hasTouch }) => {
  await start(page, {}, 'Hard', 'Play bot');
  await expect(page.locator('#botCoach')).toBeHidden();
  await expect(page.locator('#botHint')).toBeHidden();
  await expect(page.locator('#eval')).toHaveClass(/off/);
  await move(page, 'e2', 'e4', hasTouch);
  await expect(list(page)).toHaveCount(2);
  await expect(page.locator('.hint, #moves em, .mark b:visible')).toHaveCount(0);
  await page.reload();
  await expect(list(page)).toHaveCount(2); // партия и режим сохранились
  await expect(page.locator('#botCoach')).toBeHidden();
});

test('сначала режим, потом уровень; выбор можно отменить', async ({ page }) => {
  await open(page, { moves: ['e2e4'] });
  await settled(page);
  await page.locator('#playBot').click();
  await expect(page.locator('#botModes button')).toHaveText(['Play bot', 'Learn', 'Back']);
  await expect(page.locator('#botLevels')).toBeHidden();
  await page.locator('[data-mode=learn]').click();
  await expect(page.locator('#botModes')).toBeHidden();
  await expect(page.locator('#botLevels button')).toHaveText(['Easy', 'Medium', 'Hard', 'Back']);
  await page.locator('#botBack').click();
  await page.locator('#botCancel').click();
  await expect(page.locator('#bot')).toBeHidden();
  await expect(list(page)).toHaveCount(1); // партия на месте
  await play(page, 'Medium');
  await expect(page.locator('#bot')).toBeVisible();
  await expect(page.locator('#botLevels')).toBeHidden(); // во время партии уровень не меняется
  await expect(list(page)).toHaveCount(0);
});

test('за чёрных бот ходит первым', async ({ page }) => {
  await start(page);
  await page.locator('#side').getByRole('radio', { name: 'Black' }).check();
  await expect(list(page)).toHaveCount(1);
  await expect(page.locator('#title')).toHaveText('Black moves');
  await expect(page.locator('#undo')).toBeDisabled();
});

test('прежняя партия не теряется', async ({ page, hasTouch }) => {
  await start(page, { moves: ['d2d4', 'd7d5', 'c2c4'] });
  await expect(list(page)).toHaveCount(0);
  await page.locator('#botStop').click(); // не сыграли ни хода — сразу прежняя партия
  await expect(list(page)).toHaveText(['d4', 'd5', 'c4']);
  await play(page);
  await move(page, 'e2', 'e4', hasTouch);
  await expect(list(page)).toHaveCount(2);
  await page.reload();
  await page.locator('#botStop').click();
  await expect(list(page).first()).toHaveText('e4');
  await expect(hints(page)).toHaveCount(3);
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(list(page)).toHaveText(['d4', 'd5', 'c4']);
});

test('мат боту заканчивает партию', async ({ page, hasTouch }) => {
  await start(page, { start: '7k/5Q2/6K1/8/8/8/8/8 w - - 0 1', moves: [] });
  await move(page, 'f7', 'g7', hasTouch);
  await expect(page.locator('#title')).toHaveText('Checkmate');
  await expect(page.locator('canvas.salute')).toHaveCount(1); // победа — салют
  await expect(page.locator('canvas.salute')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator('#tagText')).toHaveText('Game over');
  await page.waitForTimeout(800);
  await expect(list(page)).toHaveCount(1);
});

test('панель бота стоит по сетке на любой ширине', async ({ page, isMobile }) => {
  test.skip(isMobile, 'ширину меняем на компьютере');
  await start(page);
  for (const [width, height] of [[320, 700], [375, 812], [768, 1024], [919, 900], [920, 700], [1280, 720], [1440, 900], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await settled(page);
    expect(await page.evaluate(() => {
      const out = [];
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const nav = r('#play .bar--nav');
      for (const s of ['#botCoach', '#setup']) {
        if (Math.abs(r(s).left - nav.left) > 1 || Math.abs(r(s).right - nav.right) > 1) out.push(`${s} не по краям`);
      }
      for (const e of document.querySelectorAll('#play button, #play .pick span')) if (e.scrollWidth > e.clientWidth + 1) out.push(`${e.id || e.textContent} обрезан`);
      // Сторона, vs и соперник — в одну строку, от края до края.
      const [pick, vs, foe] = [r('#side .pick'), r('#foe span'), r('#foe b')];
      const label = r('#sideName');
      if (Math.abs((label.width > 1 ? label : pick).left - nav.left) > 1 || (innerWidth > 1000 && label.width < 20) || Math.abs(foe.right - nav.right) > 1) out.push('сторона и соперник не по краям');
      if (pick.top !== foe.top || pick.height !== foe.height) out.push('имя соперника не вровень с переключателем');
      if (Math.abs((vs.left - pick.right) - (foe.left - vs.right)) > 1 || vs.left - pick.right < 6) out.push('vs не посередине');
      if (Math.abs(r('#botTitle').left - r('#botText').left) > 1) out.push('заголовок не вровень с текстом');
      if (document.documentElement.scrollWidth > innerWidth) out.push('страница шире экрана');
      if (innerWidth >= 920 && r('#setup').bottom > r('#board').bottom + 1) out.push('панель ниже доски');
      return out;
    }), `${width}×${height}`).toEqual([]);
  }
});

test('сдача: с вопросом, итог переживает перезагрузку, потом новая партия', async ({ page, hasTouch }) => {
  await start(page);
  await move(page, 'e2', 'e4', hasTouch);
  await expect(list(page)).toHaveCount(2);
  await page.locator('#botResign').click();
  await page.locator('#resignNo').click();
  await expect(page.locator('#title')).toHaveText('White moves');
  await page.locator('#botResign').click();
  await page.locator('#resignYes').click();
  await expect(page.locator('#title')).toHaveText('You resigned');
  await expect(page.locator('#note')).toHaveText('Black wins');
  await expect(page.locator('canvas.salute--lost')).toHaveCount(1); // не салют, а тусклые бумажки
  await page.reload();
  await expect(page.locator('#title')).toHaveText('You resigned');
  await page.locator('#botNew').click();
  await expect(page.locator('#title')).toHaveText('White moves');
  await expect(list(page)).toHaveCount(0);
});

test('ничья: в начале бот отказывается', async ({ page }) => {
  await start(page, {}, 'Easy', 'Play bot');
  await page.locator('#botDraw').click();
  await expect(page.locator('#botTitle')).toHaveText('Draw declined');
  await expect(page.locator('#botDraw')).toBeDisabled();
});

test('ничья в равном эндшпиле', async ({ page }) => {
  await start(page, { start: '4k3/p6r/8/8/8/8/P6R/4K3 w - - 0 1', moves: [] }, 'Easy', 'Play bot');
  await page.locator('#botDraw').click();
  await expect(page.locator('#title')).toHaveText('Draw');
  await expect(page.locator('#note')).toHaveText('By agreement');
});

test('соперник назван всю партию, после Stop все ходы получают значки', async ({ page, hasTouch }) => {
  await start(page, {}, 'Medium', 'Play bot');
  await expect(page.locator('#foeName')).toHaveText('asrorshef');
  for (const [from, to] of [['a2', 'a3'], ['b2', 'b3'], ['h2', 'h3'], ['g2', 'g3']]) {
    await move(page, from, to, hasTouch);
    await expect(page.locator('#tagText')).toHaveText('Your move');
  }
  await expect(page.locator('#foeName')).toBeVisible();
  await page.locator('#botStop').click();
  await expect(page.locator('#foe')).toBeHidden();
  await expect(page.locator('#moves button em')).toHaveCount(8);
});

import { expect, hints, open, press, settled, square, test } from './helpers.mjs';

test.describe.configure({ timeout: 60_000 });

/** Форма Practice: все настройки сразу, Start начинает партию. */
const setup = async (page, { mode = 'learn', level = 'easy', side = 'w', control = 'off' } = {}) => {
  for (const [name, value] of [['botMode', mode], ['botLevel', level], ['botSide', side], ['botClock', control]]) {
    await page.locator(`#${name}Line input[value="${value}"]`).check();
  }
  await page.locator('#botStart').click();
};
const play = async (page, level = 'Easy', mode = 'Learn', side = 'White', control = 'off') => {
  await page.locator('#playBot').click();
  await setup(page, { mode: mode === 'Learn' ? 'learn' : 'practice', level: level.toLowerCase(), side: side === 'White' ? 'w' : 'b', control });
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

test('все настройки в одной форме; Back отменяет, выбор запоминается', async ({ page }) => {
  await open(page, { moves: ['e2e4'] });
  await settled(page);
  await page.locator('#playBot').click();
  await expect(page.locator('#ask')).toHaveText('Practice with a bot');
  await expect(page.locator('#botSetup [role=radiogroup] > span')).toHaveText(['Mode', 'Level', 'You play', 'Timer']);
  await expect(page.locator('#botModeLine .pick span')).toHaveText(['Play', 'Learn']);
  await expect(page.locator('#botLevelLine .pick span')).toHaveText(['Easy', 'Medium', 'Hard']);
  await expect(page.locator('#botClockLine .pick span')).toHaveText(['Off', '3+2', '5 min', '10 min']);
  await expect(page.locator('#botStart')).toBeFocused(); // Enter сразу начинает
  await page.locator('#botCancel').click();
  await expect(page.locator('#botSetup')).toBeHidden();
  await expect(page.locator('#bot')).toBeHidden();
  await expect(list(page)).toHaveCount(1); // партия на месте
  await play(page, 'Medium');
  await expect(page.locator('#bot')).toBeVisible();
  await expect(page.locator('#botSetup')).toBeHidden(); // во время партии настройки не меняются
  await expect(list(page)).toHaveCount(0);
  await page.locator('#botStop').click();
  await page.locator('#playBot').click();
  await expect(page.locator('#botModeLine input[value=learn]')).toBeChecked(); // прошлый выбор
  await expect(page.locator('#botLevelLine input[value=medium]')).toBeChecked();
});

/** Переключателя стороны во время партии нет. */
const sideLocked = async (page) => {
  await expect(page.locator('#side')).toBeHidden();
};

test('сторону выбирают в форме, во время игры она не меняется', async ({ page }) => {
  await open(page);
  await settled(page);
  await page.locator('#playBot').click();
  await expect(page.locator('#botSideLine .pick span')).toHaveText(['White', 'Black']);
  await expect(page.locator('#side')).toBeHidden(); // вторая такая же настройка сбивала бы с толку
  await expect(page.locator('#time')).toBeHidden();
  await setup(page, { mode: 'practice', side: 'b' });
  await expect(list(page)).toHaveCount(1); // за чёрных бот ходит первым
  await expect(page.locator('#ask')).toBeHidden();
  await sideLocked(page);
  await page.reload();
  await sideLocked(page);
  await page.locator('#botResign').click();
  await page.locator('#resignYes').click();
  await sideLocked(page);
  await page.locator('#botNew').click(); // новая партия снова откроет форму
  await expect(page.locator('#botSideLine input[value=b]')).toBeChecked(); // играли чёрными
  await page.locator('#botCancel').click();
  await expect(page.locator('#title')).toHaveText('You resigned');
  await page.locator('#botNew').click();
  await setup(page, { mode: 'practice', side: 'w' });
  await expect(page.locator('#title')).toHaveText('White moves');
  await expect(list(page)).toHaveCount(0);
  await sideLocked(page);
  await page.getByRole('button', { name: 'Restore' }).click(); // прежнюю партию играли чёрными
  await sideLocked(page);
  await page.locator('#botStop').click();
  await expect(page.locator('#side label:visible')).toHaveCount(2);
  await expect(page.locator('#side input[value=b]')).toBeChecked(); // сторона вернулась вместе с партией
});

test('за чёрных бот ходит первым', async ({ page }) => {
  await open(page);
  await settled(page);
  await play(page, 'Easy', 'Learn', 'Black');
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
      if (innerWidth >= 920 && Math.abs(r('#botCoach').top - r('#title').bottom - 12) > 1) out.push('карточка далеко от заголовка');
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
  await page.locator('#botStart').click();
  await expect(page.locator('#title')).toHaveText('White moves');
  await expect(list(page)).toHaveCount(0);
});

test('часы: выбор времени, ход переключает часы, прошлые ходы только смотрят, флаг — поражение', async ({ page, hasTouch }) => {
  await page.clock.install();
  await open(page);
  await settled(page);
  await page.locator('#playBot').click();
  await setup(page, { mode: 'practice', control: '3+2' });
  const you = page.locator('.clock:visible', { hasText: 'You' });
  const them = page.locator('.clock:visible', { hasText: 'Bot' });
  await expect(you.locator('b')).toHaveText('3:00');
  await expect(them.locator('b')).toHaveText('3:00');
  await expect(you).toHaveClass(/\bon\b/);
  await move(page, 'e2', 'e4', hasTouch); // первый ход — без прибавки
  await expect(list(page)).toHaveCount(2);
  await expect(you).toHaveClass(/\bon\b/);
  await expect(them).not.toHaveClass(/\bon\b/);
  // Прошлые ходы видны, но партия на месте: ходить оттуда нельзя, часы идут
  const current = page.locator('#moves [aria-current]');
  const reply = await list(page).nth(1).textContent();
  await page.locator('#start').click();
  await expect(current).toHaveCount(0);
  await expect(square(page, 'e2')).toHaveAttribute('aria-label', /white pawn/);
  await expect(page.locator('#tagText')).toHaveText('Viewing an earlier move');
  await expect(page.locator('#undo')).toBeDisabled();
  await move(page, 'd2', 'd4', hasTouch);
  await expect(list(page)).toHaveCount(2);
  await expect(you).toHaveClass(/\bon\b/);
  await page.locator('#redo').click();
  await expect(current).toHaveText('e4');
  await page.locator('#redo').click();
  await expect(current).toHaveText(reply);
  await expect(page.locator('#redo')).toBeDisabled();
  await expect(page.locator('#tagText')).toHaveText('Your move');
  await page.locator('#undo').click(); // флаг упадёт во время просмотра
  await expect(page.locator('#restart')).toBeDisabled();
  await page.clock.fastForward(170_000);
  await expect(you).toHaveClass(/\blow\b/);
  await expect(you.locator('b')).toHaveText(/^0:0\d\.\d$/);
  await page.clock.fastForward(15_000);
  await expect(page.locator('#title')).toHaveText('Black wins');
  await expect(page.locator('#note')).toHaveText('You ran out of time');
  await expect(you.locator('b')).toHaveText('0:00');
  await expect(you).toHaveClass(/\bout\b/);
  await expect(page.locator('.mate.flag svg')).toHaveCount(1); // значок часов на короле
  await expect(page.locator('canvas.salute--lost')).toHaveCount(1);
  await expect(page.locator('#botNew')).toBeVisible();
  await expect(page.locator('#undo')).toBeEnabled(); // партия кончилась — ходы можно смотреть
  await page.reload();
  await expect(page.locator('#title')).toHaveText('Black wins');
  await expect(page.locator('.clock:visible', { hasText: 'You' }).locator('b')).toHaveText('0:00');
  await page.locator('#botNew').click(); // новая партия снова спросит и время
  await expect(page.locator('#botClockLine input[value="3+2"]')).toBeChecked();
  await setup(page, { mode: 'practice', control: 'off' });
  await expect(page.locator('.clock:visible')).toHaveCount(0);
});

test('часы работают и в учёбе', async ({ page, hasTouch }) => {
  await page.clock.install();
  await open(page);
  await settled(page);
  await play(page, 'Easy', 'Learn', 'White', '5');
  await expect(page.locator('.clock:visible', { hasText: 'You' }).locator('b')).toHaveText('5:00');
  await move(page, 'e2', 'e4', hasTouch);
  await expect(list(page)).toHaveCount(2);
  await page.locator('#undo').click(); // и здесь Back только показывает
  await expect(page.locator('#moves [aria-current]')).toHaveText('e4');
  await expect(list(page)).toHaveCount(2);
});

test('часы: у короля без фигур флаг соперника — ничья', async ({ page, hasTouch }) => {
  await page.clock.install();
  await open(page, { start: '4k3/8/8/8/8/8/P7/4K3 w - - 0 1', moves: [] });
  await settled(page);
  await play(page, 'Easy', 'Play bot', 'White', '5');
  await move(page, 'a2', 'a3', hasTouch);
  await expect(list(page)).toHaveCount(2);
  await page.clock.fastForward(301_000);
  await expect(page.locator('#title')).toHaveText('Draw');
  await expect(page.locator('#note')).toHaveText('Time out, not enough pieces to win');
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

test('после Stop все ходы получают значки', async ({ page, hasTouch }) => {
  await start(page, {}, 'Medium', 'Play bot');
  for (const [from, to] of [['a2', 'a3'], ['b2', 'b3'], ['h2', 'h3'], ['g2', 'g3']]) {
    await move(page, from, to, hasTouch);
    await expect(page.locator('#tagText')).toHaveText('Your move');
  }
  await page.locator('#botStop').click();
  await expect(page.locator('#side')).toBeVisible(); // вне партии сторона снова меняется
  await expect(page.locator('#moves button em')).toHaveCount(8);
});

test('часы: движок упал — Try again остаётся и после просмотра прошлого хода', async ({ page, hasTouch }) => {
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (m) {
      if (window.broken && /^go /.test(m)) { setTimeout(() => this.onerror(new Event('error'))); return; }
      post.call(this, m);
    };
  });
  await open(page);
  await settled(page);
  await play(page, 'Easy', 'Play bot', 'White', '5');
  await move(page, 'e2', 'e4', hasTouch);
  await expect(list(page)).toHaveCount(2);
  await page.evaluate(() => { window.broken = true; });
  await move(page, 'd2', 'd4', hasTouch);
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  await page.locator('#undo').click();
  await expect(again).toBeHidden();
  await page.locator('#redo').click();
  await expect(again).toBeVisible();
  await page.evaluate(() => { window.broken = false; });
  await again.click();
  await expect(list(page)).toHaveCount(4); // бот ответил
});

test('часы: фигуру, которую несли, в прошлой позиции не поставить', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'нужна мышь');
  await open(page);
  await settled(page);
  await play(page, 'Easy', 'Play bot', 'White', '5');
  await move(page, 'e2', 'e4', hasTouch);
  await expect(list(page)).toHaveCount(2);
  const at = async (sq) => { const b = await square(page, sq).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await page.mouse.move(...await at('d2'));
  await page.mouse.down();
  await page.mouse.move(...await at('d4'), { steps: 4 });
  await page.keyboard.press('ArrowLeft');
  await page.mouse.up();
  await page.waitForTimeout(300);
  await expect(list(page)).toHaveCount(2);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#tagText')).toHaveText('Your move');
});

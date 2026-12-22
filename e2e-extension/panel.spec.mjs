import { chromium, expect, test as base } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from '../tools/build-extension.mjs';

const test = base.extend({
  // Настоящий Chromium с установленным расширением; ширина — как у боковой панели.
  context: async ({}, use, info) => {
    const dir = await build(info.outputPath('extension'));
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium', colorScheme: 'light', viewport: { width: 360, height: 860 },
      args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
    });
    // Тесты не ходят в сеть: сайт отвечает, что новее нет (тесты плашки подменяют ответ сами)
    const { version } = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
    await context.route('https://fidoiy.github.io/chess-assistant/extension.json', (r) => r.fulfill({ json: { version }, headers: { 'access-control-allow-origin': '*' } }));
    await use(context);
    await context.close();
  },
  // Первый запуск: предупреждение ещё не принято.
  fresh: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await use(page);
    expect(errors, 'ошибки на странице').toEqual([]);
  },
  page: async ({ fresh }, use) => {
    await fresh.locator('#riskAccept').click();
    await use(fresh);
  },
});

const hints = (page) => page.locator('button.hint');
const tap = async (page, s) => {
  const b = await page.locator(`.sq[data-sq="${s}"]`).boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
};

test('первый запуск: до согласия ничего не работает, согласие запоминается', async ({ fresh }) => {
  await expect(fresh.locator('.risk strong')).toHaveText('Warning');
  await expect(fresh.locator('.risk')).toContainText('at your own risk');
  await expect(fresh.locator('.stage')).toBeHidden();
  await fresh.waitForTimeout(1000);
  expect(fresh.workers()).toHaveLength(0); // движок не запущен
  await expect(fresh.locator('.sq')).toHaveCount(0); // и само приложение тоже
  for (const width of [280, 360, 800]) {
    await fresh.setViewportSize({ width, height: 500 });
    expect(await fresh.evaluate(() => [document.documentElement, ...document.querySelectorAll('.risk button')].every((e) => e.scrollWidth <= e.clientWidth + 1)), `ширина ${width}`).toBe(true);
  }
  await fresh.reload();
  await fresh.locator('#riskAccept').click();
  await expect(fresh.locator('.risk')).toHaveCount(0);
  await expect(hints(fresh)).toHaveCount(3);
  await fresh.reload();
  await expect(hints(fresh)).toHaveCount(3);
  await expect(fresh.locator('.risk')).toHaveCount(0);
});

test('отказ закрывает боковую панель, в следующий раз вопрос снова', async ({ fresh }) => {
  // Настоящая боковая панель: открыть её можно только по нажатию — так же, как это делает значок (background.js).
  await fresh.evaluate(async () => {
    const { id } = await chrome.tabs.getCurrent();
    addEventListener('click', () => {
      chrome.sidePanel.setOptions({ tabId: id, path: `index.html?tab=${id}`, enabled: true });
      chrome.sidePanel.open({ tabId: id });
    });
  });
  const panels = () => fresh.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).length);
  const inPanel = (id) => fresh.evaluate((i) => {
    const button = chrome.extension.getViews().find((w) => w !== window)?.document.getElementById(i);
    button?.click();
    return !!button;
  }, id);
  for (let i = 0; i < 2; i++) {
    await fresh.locator('.risk h1').click();
    await expect.poll(panels).toBe(1);
    await expect.poll(() => inPanel('riskReject')).toBe(true);
    await expect.poll(panels).toBe(0);
  }
});

test('панель остаётся в своей вкладке на любом сайте, на других вкладках её нет', async ({ context, fresh }) => {
  await fresh.evaluate(async () => {
    const { id } = await chrome.tabs.getCurrent();
    addEventListener('click', () => {
      chrome.sidePanel.setOptions({ tabId: id, path: `index.html?tab=${id}`, enabled: true });
      chrome.sidePanel.open({ tabId: id });
    });
  });
  const id = await fresh.evaluate(async () => (await chrome.tabs.getCurrent()).id);
  const worker = context.serviceWorkers()[0];
  const panels = async () => (await worker.evaluate(() => chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }))).map((c) => new URL(c.documentUrl).search);
  // Включена ли панель на вкладке: на своей — да, на чужой — нет.
  const enabled = (tabId) => worker.evaluate(async (t) => (await chrome.sidePanel.getOptions({ tabId: t })).enabled, tabId);
  await fresh.locator('.risk h1').click();
  await expect.poll(panels).toEqual([`?tab=${id}`]);
  await context.route('https://*.example/**', (r) => r.fulfill({ body: '<title>site</title>', contentType: 'text/html' }));
  await fresh.goto('https://video.example/'); // в той же вкладке — другой сайт
  await fresh.waitForTimeout(500);
  expect(await panels()).toEqual([`?tab=${id}`]);
  expect(await enabled(id)).toBe(true);
  const other = await context.newPage();
  await other.goto('https://news.example/');
  await other.bringToFront();
  await other.waitForTimeout(500);
  expect(await panels()).toEqual([`?tab=${id}`]); // второй, общей панели не появилось
  // На чужих вкладках панели нет.
  const others = await worker.evaluate(async (own) => (await chrome.tabs.query({})).map((t) => t.id).filter((t) => t !== own), id);
  expect(others.length).toBeGreaterThan(0);
  for (const t of others) expect(await enabled(t)).not.toBe(true);
});

/** Сайт сообщает версию: подменяем ответ, как будто вышла другая. */
const latest = (context, version) => context.route('https://fidoiy.github.io/chess-assistant/extension.json',
  (r) => r.fulfill({ json: { version }, headers: { 'access-control-allow-origin': '*' } }));

test('вышла новая версия: сверху сказано, как обновиться; крестик откладывает до следующей', async ({ context, fresh }) => {
  await latest(context, '99.0.0');
  await fresh.reload();
  await fresh.locator('#riskAccept').click();
  const box = fresh.locator('.update');
  await expect(box).toContainText('Version 99.0.0');
  // Сразу видны оба шага, без раскрывания: скачать и распаковать, потом обновить на странице расширений.
  await expect(fresh.locator('#updateSteps li')).toHaveText(['1Downloadand unzip over the old folder', '2Extensions pageand press ↻ reload'].map((t) => t.replace(/^\d/, '')));
  expect((await box.boundingBox()).height).toBeLessThan(130); // компактно
  await expect(fresh.locator('#updateZip')).toHaveAttribute('href', 'https://fidoiy.github.io/chess-assistant/chess-assistant-extension.zip');
  const [tab] = await Promise.all([context.waitForEvent('page'), fresh.locator('#updatePage').click()]);
  await expect.poll(() => tab.url()).toContain('chrome://extensions');
  await tab.close();
  await fresh.locator('.update__close').click();
  await expect(box).toHaveCount(0);
  await fresh.reload();
  await expect(hints(fresh)).toHaveCount(3);
  await fresh.waitForTimeout(500);
  await expect(box).toHaveCount(0); // об этой версии больше не напоминаем
  await latest(context, '99.0.1');
  await fresh.reload();
  await expect(box).toContainText('Version 99.0.1'); // а о следующей — снова
});

test('версия та же или сайт ответил не то: плашки нет', async ({ context, page }) => {
  const mine = await page.evaluate(() => chrome.runtime.getManifest().version);
  await latest(context, mine);
  await page.reload();
  await expect(hints(page)).toHaveCount(3);
  await page.waitForTimeout(500);
  await expect(page.locator('.update')).toHaveCount(0);
  await context.unroute('https://fidoiy.github.io/chess-assistant/extension.json');
  await context.route('https://fidoiy.github.io/**', (r) => r.fulfill({ body: '<html>', headers: { 'access-control-allow-origin': '*' } }));
  await page.reload();
  await expect(hints(page)).toHaveCount(3);
  await page.waitForTimeout(500);
  await expect(page.locator('.update')).toHaveCount(0);
});

test('значок открывает панель для своей вкладки, общей панели нет', async ({ context, page }) => {
  await expect(hints(page)).toHaveCount(3);
  const worker = context.serviceWorkers()[0];
  // Панель открывает обработчик нажатия на значок, а не сам Chrome: так она привязана к вкладке.
  await expect.poll(() => worker.evaluate(() => chrome.sidePanel.getPanelBehavior())).toEqual({ openPanelOnActionClick: false });
  await expect.poll(async () => (await worker.evaluate(() => chrome.sidePanel.getOptions({}))).enabled).toBe(false);
  expect(await worker.evaluate(() => chrome.action.onClicked.hasListeners())).toBe(true);
});

test('ходы, подсказки и сохранение партии', async ({ page }) => {
  await expect(hints(page)).toHaveCount(3);
  await tap(page, 'e2');
  await tap(page, 'e4');
  await expect(page.locator('#title')).toHaveText('Black moves');
  await tap(page, 'e7');
  await tap(page, 'e5');
  await expect(page.locator('#title')).toHaveText('White moves');
  await expect(hints(page)).toHaveCount(3);
  await expect(page.locator('#moves button')).toHaveCount(2);
  await page.reload();
  await expect(page.locator('#moves button')).toHaveCount(2);
  await page.locator('#undo').click();
  await expect(page.locator('#title')).toHaveText('Black moves');
});

// Анализ хода соперника закончен (глубина уже видна), но его ходы не показаны нигде.
const noHints = async (page) => {
  await expect(page.locator('#tagText')).toHaveText(/^Depth \d+$/);
  await expect(page.locator('.hint')).toHaveCount(0);
  await expect(page.locator('.board .arrow')).toHaveCount(0);
};

test('на ходу соперника подсказок нет', async ({ page }) => {
  await expect(hints(page)).toHaveCount(3);
  await expect(page.locator('.board .arrow')).not.toHaveCount(0);
  await tap(page, 'e2');
  await tap(page, 'e4');
  await expect(page.locator('#title')).toHaveText('Black moves');
  await expect(page.locator('.hint')).toHaveCount(0); // и пустых заготовок тоже
  await noHints(page);
  await page.keyboard.press('1'); // скрытую подсказку нельзя сыграть клавишей
  await expect(page.locator('#moves button')).toHaveCount(1);
  await page.locator('#side label', { hasText: 'Black' }).click();
  await expect(hints(page)).toHaveCount(3);
});

test('тема запоминается и стоит до отрисовки', async ({ page }) => {
  await page.locator('#theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload({ waitUntil: 'commit' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('расстановки позиции нет, подсказки и запись партии мелкие', async ({ page }) => {
  await expect(page.locator('#edit')).toBeHidden();
  await expect(page.locator('#playBot')).toBeHidden(); // бот есть только на сайте
  await expect(page.locator('.get')).toBeHidden();
  await expect(hints(page)).toHaveCount(3);
  expect((await hints(page).first().boundingBox()).height).toBe(32);
  await expect(page.locator('#moves')).toBeVisible(); // пустое место подписано
  expect(await page.locator('#moves').evaluate((e) => getComputedStyle(e, '::after').content)).toContain('Moves will appear here');
  await hints(page).first().click();
  expect((await page.locator('#moves button').first().boundingBox()).height).toBe(22);
  await expect(page.locator('#moves button img').first()).toBeVisible(); // рядом с ходом его фигура
  expect(await page.locator('#moves button img').first().evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
});

test('разбор партии работает внутри расширения', async ({ page }) => {
  await expect(page.locator('#openReview')).toBeHidden(); // ходов нет — разбирать нечего
  for (const s of ['f2', 'f3', 'e7', 'e5', 'g2', 'g4', 'd8', 'h4']) await tap(page, s);
  await page.locator('#openReview').click();
  await expect(page.locator('#headline')).toContainText('Checkmate. Black wins.');
  await page.locator('#reviewStart').click();
  await expect(page.locator('#coachTitle')).toContainText('f3');
  expect(await page.evaluate(() => performance.getEntriesByType('resource').filter((r) => r.name.includes('sounds/')).length)).toBe(0);
});

test('ничего не обрезано при любой ширине панели', async ({ page }) => {
  await expect(hints(page)).toHaveCount(3);
  for (const width of [320, 360, 420, 560, 800]) {
    await page.setViewportSize({ width, height: 860 });
    expect(await page.evaluate(() => {
      const w = document.documentElement.clientWidth;
      const out = document.documentElement.scrollWidth > w ? ['страница шире панели'] : [];
      for (const e of document.querySelectorAll('button:not(.sq), h1, .board, .pick label')) {
        const b = e.getBoundingClientRect();
        if (!b.width) continue;
        const name = e.id || e.className || e.textContent.trim();
        if (b.left < -0.5 || b.right > w + 0.5) out.push(`${name} за краем`);
        if (!e.matches('.board') && e.scrollWidth > e.clientWidth + 1) out.push(`${name} обрезан`);
      }
      return out;
    }), `ширина ${width}`).toEqual([]);
  }
});

// Макеты страниц: настоящие сайты в тестах не открываем.
const START = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
const boardPage = (e4) => {
  const at = (p, f, r) => `<div class="piece ${p} square-${f}${r}"></div>`;
  const all = START.flatMap((p, i) => [at(`w${p}`, i + 1, 1), at('wp', i + 1, e4 && i === 4 ? 4 : 2), at('bp', i + 1, 7), at(`b${p}`, i + 1, 8)]);
  return `<wc-chess-board style="display:block;width:400px;height:400px">${all.join('')}</wc-chess-board>`
    + `<wc-simple-move-list>${e4 ? '<div class="node">e4</div>' : ''}</wc-simple-move-list>`;
};
const openSite = async (context, url) => {
  await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html', body: boardPage(true) }));
  const tab = await context.newPage();
  await tab.goto(url);
  await tab.bringToFront();
  return tab;
};

test('доска следует за страницей анализа и возвращает свою партию', async ({ context, page }) => {
  await expect(hints(page)).toHaveCount(3);
  const tab = await openSite(context, 'https://www.chess.com/analysis');
  await expect(page.locator('#title')).toHaveText('Black moves');
  await expect(page.locator('#moves button')).toHaveCount(1);
  await noHints(page); // доска повёрнута к белым, ходят чёрные
  await expect(page.locator('#openReview')).toBeVisible(); // анализ — не партия: разбор доступен всегда
  // Сторону задаёт доска на странице: переключателя нет, время думать — на всю строку.
  await expect(page.locator('#side')).toBeHidden();
  await expect(page.locator('#time')).toBeVisible();
  expect(await page.locator('#time').evaluate((e) => e.offsetWidth)).toBeGreaterThan(await page.locator('#prefs').evaluate((e) => e.offsetWidth * 0.9));
  await tab.close();
  await page.bringToFront();
  await expect(page.locator('#title')).toHaveText('White moves');
  await expect(page.locator('#moves button')).toHaveCount(0);
  await expect(page.locator('#side')).toBeVisible(); // своя партия — сторону выбирает игрок
});

// Панель открыта для вкладки: на другой вкладке она не следит за её доской, а остаётся со своей партией.
test('панель привязана к своей вкладке: другая вкладка её не уводит', async ({ context, page }) => {
  await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html',
    body: r.request().url().endsWith('/live/1') ? liveBoard(MATE.slice(0, 3)) : boardPage(true) }));
  const own = await context.newPage();
  await own.goto('https://www.chess.com/game/live/1');
  const id = await page.evaluate(async () => (await chrome.tabs.query({ url: 'https://www.chess.com/game/live/1' }))[0].id);
  await page.goto(page.url().replace(/index\.html.*/, `index.html?tab=${id}`));
  await own.bringToFront();
  await expect(page.locator('#moves button')).toHaveCount(3);
  const other = await context.newPage();
  await other.goto('https://www.chess.com/analysis');
  await other.bringToFront();
  await page.waitForTimeout(1500);
  await expect(page.locator('#moves button')).toHaveCount(3);
  await redraw(own, MATE); // своя партия идёт дальше, пока открыта другая вкладка
  await expect(page.locator('#title')).toHaveText('Checkmate');
});

// Страница партии, на которой ходы меняются без перезагрузки.
const liveBoard = (moves) => {
  const sq = (s) => 'abcdefgh'.indexOf(s[0]) + 1 + s[1];
  const all = {};
  START.forEach((p, i) => { const f = 'abcdefgh'[i]; all[`${f}1`] = `w${p}`; all[`${f}2`] = 'wp'; all[`${f}7`] = 'bp'; all[`${f}8`] = `b${p}`; });
  for (const [from, to] of moves.map(([m]) => [m.slice(0, 2), m.slice(2)])) { all[to] = all[from]; delete all[from]; }
  return `<wc-chess-board style="display:block;width:400px;height:400px">${Object.entries(all).map(([s, p]) => `<div class="piece ${p} square-${sq(s)}"></div>`).join('')}</wc-chess-board>`
    + `<wc-simple-move-list>${moves.map(([, san]) => `<div class="node">${san}</div>`).join('')}</wc-simple-move-list>`;
};
/** Как на настоящем сайте: доска и список ходов остаются, меняется их содержимое. */
const redraw = (tab, moves) => tab.evaluate((html) => {
  const next = new DOMParser().parseFromString(html, 'text/html');
  for (const name of ['wc-chess-board', 'wc-simple-move-list']) document.querySelector(name).innerHTML = next.querySelector(name).innerHTML;
}, liveBoard(moves));
const MATE = [['f2f3', 'f3'], ['e7e5', 'e5'], ['g2g4', 'g4'], ['d8h4', 'Qh4#']];

// Подсказки под уровень: рейтинг соперника + 50 с округлением, без него — свой, без рейтингов — в полную силу.
test('уровень подсказок по рейтингу на странице', async ({ context, page }) => {
  const players = '<div class="board-layout-top"><span class="user-tagline-rating">(1200)</span></div>'
    + '<div class="board-layout-bottom"><span class="user-tagline-rating">(1000)</span></div>';
  await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html', body: liveBoard(MATE.slice(0, 2)) + players }));
  const tab = await context.newPage();
  await tab.goto('https://www.chess.com/game/live/1');
  await tab.bringToFront();
  await expect(page.locator('#hintLevel')).toHaveText('Hints 1250–1300');
  for (const width of [280, 360]) { // подпись уровня помещается в узкой панели
    await page.setViewportSize({ width, height: 860 });
    expect(await page.locator('#hintLevel').evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= innerWidth), `ширина ${width}`).toBe(true);
  }
  await expect(page.locator('#tagText')).toHaveText(/^Depth \d+$/); // плашка видна уже во время анализа, ходы — после него
  await expect(hints(page)).not.toHaveCount(0);
  const count = await hints(page).count();
  expect(count).toBeGreaterThanOrEqual(1);
  expect(count).toBeLessThanOrEqual(3);
  await tab.evaluate(() => document.querySelector('.board-layout-top').remove()); // рейтинга соперника нет — по своему
  await expect(page.locator('#hintLevel')).toHaveText('Hints 1050–1100');
  await tab.evaluate(() => document.querySelector('.board-layout-bottom').remove()); // рейтингов нет — в полную силу
  await expect(page.locator('#hintLevel')).toBeHidden();
  await expect(page.locator('#tagText')).toHaveText(/^Depth \d+$/);
  await expect(hints(page)).toHaveCount(3);
});

test('новая партия на странице сама закрывает разбор, ходы прежней — нет', async ({ context, page }) => {
  await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html', body: liveBoard(r.request().url().endsWith('/1') ? MATE.slice(0, 3) : []) }));
  const tab = await context.newPage();
  await tab.goto('https://www.chess.com/game/1');
  await tab.bringToFront();
  await expect(page.locator('#moves button')).toHaveCount(3);
  await page.evaluate(() => document.getElementById('openReview').click());
  await expect(page.locator('#review')).toBeVisible();
  await redraw(tab, MATE); // прежняя партия закончилась
  await page.waitForTimeout(1500);
  await expect(page.locator('#review')).toBeVisible();
  await tab.goto('https://www.chess.com/game/2');
  await expect(page.locator('#review')).toBeHidden();
  await expect(page.locator('#title')).toHaveText('White moves');
  await expect(page.locator('#moves button')).toHaveCount(0);
  await expect(hints(page)).toHaveCount(3);
});

test('новая партия с компьютером сайта закрывает разбор, даже если её начало пропущено', async ({ context, page }) => {
  const tab = await finishGame(context, page, 'https://www.chess.com/play/computer');
  await page.evaluate(() => document.getElementById('openReview').click());
  await expect(page.locator('#review')).toBeVisible();
  await redraw(tab, [['d2d4', 'd4'], ['d7d5', 'd5'], ['c2c4', 'c4'], ['e7e6', 'e6']]);
  await expect(page.locator('#review')).toBeHidden();
  await expect(page.locator('#moves button')).toHaveCount(4);
});

// Партия с человеком: разбор открыт после прежней, на странице началась новая.
const D4 = [['d2d4', 'd4'], ['d7d5', 'd5'], ['c2c4', 'c4'], ['e7e6', 'e6']];
const reviewOpen = async (context, page) => {
  const tab = await finishGame(context, page);
  await page.evaluate(() => document.getElementById('openReview').click());
  await expect(page.locator('#review')).toBeVisible();
  return tab;
};

test('новая партия с человеком закрывает разбор с первого хода', async ({ context, page }) => {
  const tab = await reviewOpen(context, page);
  await tab.evaluate(() => { history.pushState(null, '', '/play/online'); document.querySelector('wc-chess-board').remove(); });
  await page.waitForTimeout(1500);
  await tab.evaluate((html) => { document.body.innerHTML = html; }, liveBoard([])); // лобби: пустая доска ещё не партия
  await page.waitForTimeout(1500);
  await expect(page.locator('#review')).toBeVisible();
  await tab.evaluate(() => history.pushState(null, '', '/game/2'));
  await redraw(tab, D4.slice(0, 1));
  await expect(page.locator('#review')).toBeHidden();
  await expect(page.locator('#moves button')).toHaveCount(1);
});

test('новая партия с человеком закрывает разбор, даже если её начало пропущено', async ({ context, page }) => {
  const tab = await reviewOpen(context, page);
  await tab.evaluate(() => history.pushState(null, '', '/game/2'));
  await redraw(tab, D4);
  await page.waitForTimeout(1500);
  await expect(page.locator('#review')).toBeVisible(); // идёт партия или открыта старая — ещё неизвестно
  await redraw(tab, [...D4, ['b1c3', 'Nc3']]); // сделан ход — идёт
  await expect(page.locator('#review')).toBeHidden();
  await expect(page.locator('#moves button')).toHaveCount(5);
});

test('открыли другую, уже законченную партию — разбор остаётся', async ({ context, page }) => {
  const tab = await reviewOpen(context, page);
  await tab.evaluate((html) => { history.pushState(null, '', '/game/2'); document.body.innerHTML = html; },
    liveBoard(D4).replace('</wc-simple-move-list>', '<div class="game-result">1-0</div></wc-simple-move-list>'));
  await page.waitForTimeout(2000);
  await expect(page.locator('#review')).toBeVisible();
});

test('законченная партия открылась раньше своего итога, потом итог убрали — разбор остаётся', async ({ context, page }) => {
  const tab = await reviewOpen(context, page);
  await tab.evaluate(() => history.pushState(null, '', '/game/2'));
  await redraw(tab, D4);
  await page.waitForTimeout(1500);
  await expect(page.locator('#review')).toBeVisible();
  await tab.evaluate(() => document.querySelector('wc-simple-move-list').insertAdjacentHTML('beforeend', '<div class="game-result">1-0</div>'));
  await page.waitForTimeout(1500);
  await tab.evaluate(() => document.querySelector('.game-result').remove());
  await page.waitForTimeout(1500);
  await expect(page.locator('#review')).toBeVisible();
});

test('открыли партию с матом без подписи итога — разбор остаётся', async ({ context, page }) => {
  const tab = await reviewOpen(context, page);
  await tab.evaluate(() => history.pushState(null, '', '/game/2'));
  await redraw(tab, [['e2e4', 'e4'], ['e7e5', 'e5'], ['f1c4', 'Bc4'], ['b8c6', 'Nc6'], ['d1h5', 'Qh5'], ['g8f6', 'Nf6'], ['h5f7', 'Qxf7#']]);
  await page.waitForTimeout(2000);
  await expect(page.locator('#review')).toBeVisible();
});

test('Lichess: начало партии пропущено — разбор закрывает идущая партия, но не законченная', async ({ context, page }) => {
  const names = { r: 'rook', n: 'knight', b: 'bishop', q: 'queen', k: 'king', p: 'pawn' };
  const lichess = (moves, opponent) => liveBoard(moves).replace(/<wc-simple-move-list>.*/, '')
    .replace(/<wc-chess-board[^>]*>/, '<style>piece{position:absolute;width:50px;height:50px}</style><cg-board style="display:block;position:relative;width:400px;height:400px">')
    .replace('</wc-chess-board>', '</cg-board>')
    .replace(/<div class="piece ([wb])(.) square-(.)(.)"><\/div>/g, (_, c, p, f, r) => `<piece class="${c === 'w' ? 'white' : 'black'} ${names[p]}" style="left:${(f - 1) * 50}px;top:${(8 - r) * 50}px"></piece>`)
    + `<div class="round__app"><div class="moves">${moves.map(([, san]) => `<move>${san}</move>`).join('')}</div><div class="ruser ruser-top">${opponent}</div></div>`;
  const person = '<a class="user-link" href="/@/Stockfish_fan">Stockfish_fan</a>';
  const pages = {
    '/aaaaaaa1': lichess(MATE, person),
    '/aaaaaaa2': lichess([['d2d4', 'd4'], ['d7d5', 'd5'], ['c2c4', 'c4']], person) + '<div class="result-wrap"><p class="result">1-0</p><p class="status">Black resigned • White is victorious</p></div>',
    '/aaaaaaa3': lichess([['c2c4', 'c4'], ['e7e5', 'e5'], ['b1c3', 'Nc3'], ['g8f6', 'Nf6']], '<name>Stockfish level 3</name>'),
    // Законченная партия открыта на доске анализа: ход на ней — не новая партия
    '/aaaaaaa5': lichess([['b2b3', 'b3'], ['d7d5', 'd5'], ['c1b2', 'Bb2']], person).replace('round__app', 'analyse').replace('class="moves"', 'class="analyse__moves"'),
    '/aaaaaaa4': lichess([['g1f3', 'Nf3'], ['d7d5', 'd5'], ['g2g3', 'g3']], person),
  };
  await context.route('https://lichess.org/**', (r) => r.fulfill({ contentType: 'text/html', body: pages[new URL(r.request().url()).pathname] || '' }));
  const tab = await context.newPage();
  await tab.goto('https://lichess.org/aaaaaaa1');
  await tab.bringToFront();
  await expect(page.locator('#title')).toHaveText('Checkmate');
  await page.evaluate(() => document.getElementById('openReview').click());
  await expect(page.locator('#review')).toBeVisible();
  await tab.goto('https://lichess.org/aaaaaaa2');
  await page.waitForTimeout(2000);
  await expect(page.locator('#review')).toBeVisible();
  await tab.goto('https://lichess.org/aaaaaaa3');
  await expect(page.locator('#review')).toBeHidden();
  await expect(page.locator('#moves button')).toHaveCount(4);
  await page.evaluate(() => document.getElementById('openReview').click());
  await expect(page.locator('#review')).toBeVisible();
  const play = (from, to, san) => tab.evaluate(([a, b, text]) => {
    const at = (q) => ({ left: `${'abcdefgh'.indexOf(q[0]) * 50}px`, top: `${(8 - q[1]) * 50}px` });
    const piece = [...document.querySelectorAll('piece')].find((p) => p.style.left === at(a).left && p.style.top === at(a).top);
    Object.assign(piece.style, at(b));
    document.querySelector('.moves, .analyse__moves').insertAdjacentHTML('beforeend', `<move>${text}</move>`);
  }, [from, to, san]);
  await tab.goto('https://lichess.org/aaaaaaa5');
  await page.waitForTimeout(1500);
  await play('g8', 'f6', 'Nf6');
  await page.waitForTimeout(1500);
  await expect(page.locator('#review')).toBeVisible();
  await page.locator('#review [data-review-close]').first().evaluate((b) => b.click());
  await expect(page.locator('#openReview')).toBeVisible(); // законченную партию можно разобрать
  await page.evaluate(() => document.getElementById('openReview').click());
  await tab.goto('https://lichess.org/aaaaaaa4'); // с человеком — со следующего хода
  await page.waitForTimeout(1500);
  await expect(page.locator('#review')).toBeVisible();
  await play('g8', 'f6', 'Nf6');
  await expect(page.locator('#review')).toBeHidden();
  await expect(page.locator('#moves button')).toHaveCount(4);
});

test('мат на странице партии: значок и конфетти', async ({ context, page }) => {
  await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html', body: liveBoard(MATE.slice(0, 3)) }));
  const tab = await context.newPage();
  await tab.goto('https://www.chess.com/play/computer');
  await tab.bringToFront();
  await expect(page.locator('#moves button')).toHaveCount(3);
  await expect(page.locator('#openReview')).toBeHidden(); // партия с компьютером сайта ещё идёт
  // Конфетти живёт недолго: записываем само появление, а не ловим его опросом.
  await page.evaluate(() => {
    window.effects = [];
    new MutationObserver((list) => { for (const r of list) for (const n of r.addedNodes) if (n.localName === 'canvas') window.effects.push(n.className); })
      .observe(document.body, { childList: true, subtree: true });
  });
  await redraw(tab, MATE);
  await expect(page.locator('#title')).toHaveText('Checkmate');
  await expect(page.locator('.mate svg')).toBeVisible();
  await expect(page.locator('#openReview')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.effects)).toEqual(['salute salute--lost']);
});

// Партия на сайте идёт — разбора нет. Кончилась не матом (сдача, время, ничья, уход) — разбор появляется.
const ENDS = [
  ['Black Won', 'by resignation', 'White resigned', 'Black wins'],
  ['White Won', 'on time', 'Time out', 'White wins'],
  ['Game Drawn', 'by agreement', 'Draw', 'By agreement'],
  ['Black Won', 'by abandonment', 'Game abandoned', 'Black wins'],
];
for (const [head, how, title, note] of ENDS) {
  test(`партия на chess.com: ${head} ${how} — итог и разбор`, async ({ context, page }) => {
    await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html', body: liveBoard(MATE.slice(0, 3)) }));
    const tab = await context.newPage();
    await tab.goto('https://www.chess.com/game/live/1');
    await tab.bringToFront();
    await expect(page.locator('#moves button')).toHaveCount(3);
    await expect(page.locator('#title')).toHaveText('Black moves');
    await expect(page.locator('#openReview')).toBeHidden();
    await tab.evaluate(([h, s]) => document.body.insertAdjacentHTML('beforeend',
      `<div class="game-over-modal-content"><div class="header-title-component">${h}</div><div class="header-subtitle-component">${s}</div></div>`), [head, how]);
    await expect(page.locator('#title')).toHaveText(title);
    await expect(page.locator('#note')).toHaveText(note);
    await expect(page.locator('#openReview')).toBeVisible();
    // Окно итога закрыли: в записи ходов остался результат, партия всё так же окончена.
    await tab.evaluate((r) => { document.querySelector('.game-over-modal-content').remove(); document.querySelector('wc-simple-move-list').insertAdjacentHTML('beforeend', `<div class="game-result">${r}</div>`); },
      head.startsWith('White') ? '1-0' : head.startsWith('Black') ? '0-1' : '½-½');
    await page.waitForTimeout(1500);
    await expect(page.locator('#title')).toHaveText(title);
    await expect(page.locator('#openReview')).toBeVisible();
  });
}

test('вкладка Chat на chess.com: итог прошлой партии в чате не заканчивает текущую', async ({ context, page }) => {
  await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html', body: liveBoard(MATE.slice(0, 3)) }));
  const tab = await context.newPage();
  await tab.goto('https://www.chess.com/game/live/1');
  await tab.bringToFront();
  await expect(page.locator('#title')).toHaveText('Black moves');
  await tab.evaluate(() => document.body.insertAdjacentHTML('beforeend',
    '<div class="chat-room-chat"><div class="game-over-message-component">Game drawn by stalemate</div></div>'));
  await page.waitForTimeout(1500);
  await expect(page.locator('#title')).toHaveText('Black moves');
  await expect(page.locator('#openReview')).toBeHidden();
});

test('открыли уже законченную партию: итог и разбор сразу', async ({ context, page }) => {
  await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html',
    body: liveBoard(MATE.slice(0, 3)).replace('</wc-simple-move-list>', '<div class="game-result">0-1</div></wc-simple-move-list>') }));
  const tab = await context.newPage();
  await tab.goto('https://www.chess.com/game/live/123');
  await tab.bringToFront();
  await expect(page.locator('#moves button')).toHaveCount(3);
  await expect(page.locator('#title')).toHaveText('Game over');
  await expect(page.locator('#note')).toHaveText('Black wins');
  await expect(page.locator('#openReview')).toBeVisible();
});

test('партия на Lichess: идёт — разбора нет, сдались — разбор есть', async ({ context, page }) => {
  const names = { r: 'rook', n: 'knight', b: 'bishop', q: 'queen', k: 'king', p: 'pawn' };
  const html = liveBoard(MATE.slice(0, 3)).replace(/<wc-simple-move-list>.*/, '')
    .replace(/<wc-chess-board[^>]*>/, '<style>piece{position:absolute;width:50px;height:50px}</style><cg-board style="display:block;position:relative;width:400px;height:400px">')
    .replace('</wc-chess-board>', '</cg-board>')
    .replace(/<div class="piece ([wb])(.) square-(.)(.)"><\/div>/g, (_, c, p, f, r) => `<piece class="${c === 'w' ? 'white' : 'black'} ${names[p]}" style="left:${(f - 1) * 50}px;top:${(8 - r) * 50}px"></piece>`)
    + `<div class="round__app"><div class="moves"><move>f3</move><move>e5</move><move>g4</move></div></div>`;
  await context.route('https://lichess.org/**', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  const tab = await context.newPage();
  await tab.goto('https://lichess.org/abcdefgh');
  await tab.bringToFront();
  await expect(page.locator('#moves button')).toHaveCount(3);
  await expect(page.locator('#openReview')).toBeHidden();
  await tab.evaluate(() => document.querySelector('.round__app').insertAdjacentHTML('beforeend',
    '<div class="result-wrap"><p class="result">0-1</p><p class="status">White resigned • Black is victorious</p></div>'));
  await expect(page.locator('#title')).toHaveText('White resigned');
  await expect(page.locator('#openReview')).toBeVisible();
});

// С анимацией фигур chess.com рисует доску на canvas: фигур в разметке нет, позиция — только по записи ходов.
const canvasBoard = (sans, selected = sans.length - 1) => '<wc-chess-board class="board board-webgl-2d" style="display:block;width:400px;height:400px"><canvas width="400" height="400"></canvas></wc-chess-board>'
  + `<wc-simple-move-list>${sans.map((san, i) => `<div class="node${i === selected ? ' selected' : ''}">${san}</div>`).join('')}</wc-simple-move-list>`;

test('chess.com с анимацией фигур: доска на canvas, позиция по записи ходов', async ({ context, page }) => {
  await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html', body: canvasBoard(['e4']) }));
  const tab = await context.newPage();
  await tab.goto('https://www.chess.com/play/online');
  await tab.bringToFront();
  await expect(page.locator('#title')).toHaveText('Black moves');
  await expect(page.locator('#moves button')).toHaveCount(1);
  const list = (html) => tab.evaluate((h) => { document.querySelector('wc-simple-move-list').outerHTML = new DOMParser().parseFromString(h, 'text/html').querySelector('wc-simple-move-list').outerHTML; }, html);
  await list(canvasBoard(['e4', 'e5', 'Nf3']));
  await expect(page.locator('#title')).toHaveText('Black moves');
  await expect(page.locator('#moves button')).toHaveCount(3);
  // Шаг назад по записи: меняется только выделенный ход.
  await tab.evaluate(() => { const n = document.querySelectorAll('wc-simple-move-list .node'); n[2].classList.remove('selected'); n[1].classList.add('selected'); });
  await expect(page.locator('#title')).toHaveText('White moves');
});

test('chess.com с анимацией фигур: вкладки Chat и Info не сбрасывают позицию', async ({ context, page }) => {
  await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html', body: canvasBoard(['e4', 'e5', 'Nf3']) }));
  const tab = await context.newPage();
  await tab.goto('https://www.chess.com/play/online');
  await tab.bringToFront();
  await expect(page.locator('#moves button')).toHaveCount(3);
  await tab.evaluate(() => document.querySelector('wc-simple-move-list').remove()); // открыли вкладку Chat
  await page.waitForTimeout(1500);
  await expect(page.locator('#moves button')).toHaveCount(3);
  await expect(page.locator('#title')).toHaveText('Black moves');
  await tab.evaluate((html) => document.body.insertAdjacentHTML('beforeend', html), // вернулись на Moves, за это время сыграли ход
    canvasBoard(['e4', 'e5', 'Nf3', 'Nc6']).replace(/^.*<\/wc-chess-board>/, ''));
  await expect(page.locator('#moves button')).toHaveCount(4);
  await expect(page.locator('#title')).toHaveText('White moves');
});

test('chess.com с анимацией фигур: игра чёрными видна по часам под доской', async ({ context, page }) => {
  const clocks = '<div class="board-layout-top"><div class="clock-component clock-white clock-top"></div></div><div class="board-layout-bottom"><div class="clock-component clock-black clock-bottom"></div></div>';
  await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html', body: canvasBoard(['e4']) + clocks }));
  const tab = await context.newPage();
  await tab.goto('https://www.chess.com/play/online');
  await tab.bringToFront();
  await expect(page.locator('#moves button')).toHaveCount(1);
  await expect(page.locator('#side input[value="b"]')).toBeChecked();
});

// Конец партии: сайт меняет адрес, доску и список ходов, а разбор всё равно открывает всю партию.
const reviewed = async (page) => {
  await page.evaluate(() => document.getElementById('openReview').click());
  await expect(page.locator('#headline')).toContainText('Black wins');
  await page.evaluate(() => document.getElementById('reviewStart').click());
  await expect(page.locator('#reviewMoves button')).toHaveCount(4);
};
const finishGame = async (context, page, url = 'https://www.chess.com/play/online') => {
  await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html', body: liveBoard(MATE.slice(0, 3)) }));
  const tab = await context.newPage();
  await tab.goto(url);
  await tab.bringToFront();
  await expect(page.locator('#moves button')).toHaveCount(3);
  await redraw(tab, MATE);
  await expect(page.locator('#title')).toHaveText('Checkmate');
  return tab;
};

test('разбор после партии: доска на странице отмотана к началу', async ({ context, page }) => {
  const tab = await finishGame(context, page);
  await tab.evaluate((html) => {
    document.querySelector('wc-chess-board').innerHTML = new DOMParser().parseFromString(html, 'text/html').querySelector('wc-chess-board').innerHTML;
  }, liveBoard([]));
  await expect(page.locator('#title')).toHaveText('White moves');
  await reviewed(page);
});

test('разбор после партии: в списке ходов появился итог', async ({ context, page }) => {
  const tab = await finishGame(context, page);
  await tab.evaluate(() => {
    document.querySelector('wc-simple-move-list').insertAdjacentHTML('beforeend', '<div class="node">0-1</div>');
    history.replaceState(null, '', '/game/live/123');
  });
  await page.waitForTimeout(1800);
  await expect(page.locator('#title')).toHaveText('Checkmate');
  await reviewed(page);
});

test('разбор после партии: адрес сменился, доска и ходы ещё не появились', async ({ context, page }) => {
  const tab = await finishGame(context, page);
  await tab.evaluate(() => { history.pushState(null, '', '/game/live/123'); document.querySelector('wc-simple-move-list').remove(); });
  await page.waitForTimeout(1800);
  await expect(page.locator('#title')).toHaveText('Checkmate');
  await tab.evaluate(() => document.querySelector('wc-chess-board').remove());
  await page.waitForTimeout(1800);
  await expect(page.locator('#title')).toHaveText('Checkmate');
  await reviewed(page);
});

test('доска на странице ещё не распознана: разбора своей партии нет', async ({ context, page }) => {
  for (const s of ['e2', 'e4']) await tap(page, s);
  await expect(page.locator('#openReview')).toBeVisible();
  // Доска без королей: прочитать позицию нельзя, панель ждёт
  await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html',
    body: '<wc-chess-board style="display:block;width:400px;height:400px"><div class="piece wp square-55"></div></wc-chess-board>' }));
  const tab = await context.newPage();
  await tab.goto('https://www.chess.com/analysis');
  await tab.bringToFront();
  await expect(page.locator('#title')).toHaveText('Board synchronization');
  await expect(page.locator('#openReview')).toBeHidden();
});

// Вышли из партии — она забыта: разбор только там, где есть ходы.
test('вышли из партии: доска для новой — разбора прежней нет', async ({ context, page }) => {
  const tab = await finishGame(context, page);
  await expect(page.locator('#openReview')).toBeVisible();
  await redraw(tab, []);
  await expect(page.locator('#title')).toHaveText('White moves');
  await expect(page.locator('#openReview')).toBeHidden();
});

test('вышли из партии: другая страница — разбора прежней нет', async ({ context, page }) => {
  const tab = await finishGame(context, page);
  await tab.goto('https://www.chess.com/home');
  await expect(page.locator('#title')).toHaveText('White moves');
  await expect(page.locator('#openReview')).toBeHidden();
});

test('разбор после партии на Lichess: варианты анализа не мешают', async ({ context, page }) => {
  const sq = (s) => `left:${'abcdefgh'.indexOf(s[0]) * 50}px;top:${(8 - s[1]) * 50}px`;
  const names = { r: 'rook', n: 'knight', b: 'bishop', q: 'queen', k: 'king', p: 'pawn' };
  const html = liveBoard(MATE).replace(/<wc-simple-move-list>.*/, '')
    .replace(/<wc-chess-board[^>]*>/, '<style>piece{position:absolute;width:50px;height:50px}</style><cg-board style="display:block;position:relative;width:400px;height:400px">')
    .replace('</wc-chess-board>', '</cg-board>')
    .replace(/<div class="piece ([wb])(.) square-(.)(.)"><\/div>/g, (_, c, p, f, r) => `<piece class="${c === 'w' ? 'white' : 'black'} ${names[p]}" style="${sq('abcdefgh'[f - 1] + r)}"></piece>`);
  const move = (san) => `<move><san>${san}</san><eval>+0.3</eval></move>`;
  const list = `<div class="analyse__moves"><index>1</index>${move('f3')}${move('e5')}<index>2</index>${move('g4')}<move class="empty">...</move>`
    + `<interrupt><comment>Blunder. e4 was best.</comment><lines><line><move><index>2.</index><san>e4</san></move><move><san>Nf6</san></move></line></lines></interrupt><move class="empty">...</move>${move('Qh4#')}</div>`;
  await context.route('https://lichess.org/**', (r) => r.fulfill({ contentType: 'text/html', body: html + list }));
  const tab = await context.newPage();
  await tab.goto('https://lichess.org/abcdefgh');
  await tab.bringToFront();
  await expect(page.locator('#title')).toHaveText('Checkmate');
  await reviewed(page);
});

test('разбор своей партии берёт и отменённые ходы', async ({ page }) => {
  for (const s of ['e2', 'e4', 'e7', 'e5']) await tap(page, s);
  await expect(page.locator('#moves button')).toHaveCount(2);
  await page.locator('#undo').click();
  await page.locator('#openReview').click();
  await page.locator('#reviewStart').click();
  await expect(page.locator('#reviewMoves button')).toHaveCount(2);
});

test('подсказки под уровень: в партии одни и те же, в новой — другой выбор', async ({ context, page }) => {
  const players = '<div class="board-layout-top"><span class="user-tagline-rating">(343)</span></div>';
  const game = [['e2e4', 'e4'], ['e7e5', 'e5'], ['g1f3', 'Nf3'], ['b8c6', 'Nc6']];
  await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html', body: liveBoard(game) + players }));
  const tab = await context.newPage();
  await tab.goto('https://www.chess.com/game/live/1');
  await tab.bringToFront();
  const saved = () => page.evaluate(() => JSON.parse(localStorage.hintGame || '{}'));
  const moves = () => page.locator('button.hint .hint__san').allTextContents();
  await expect(page.locator('#hintLevel')).toHaveText('Hints 400–500');
  await expect(hints(page)).not.toHaveCount(0);
  const { seed } = await saved();
  expect(seed).toBeTruthy();
  const before = await moves();
  await redraw(tab, [...game, ['f1c4', 'Bc4'], ['g8f6', 'Nf6']]);
  await expect.poll(async () => (await saved()).moves.length).toBe(6);
  expect((await saved()).seed).toBe(seed);
  await redraw(tab, game);
  await expect.poll(async () => (await saved()).moves.length).toBe(4);
  await expect.poll(moves).toEqual(before); // та же позиция той же партии
  await page.reload(); // панель закрыли и открыли
  await tab.bringToFront();
  await expect(page.locator('#hintLevel')).toHaveText('Hints 400–500');
  expect((await saved()).seed).toBe(seed);
  await redraw(tab, [['d2d4', 'd4'], ['d7d5', 'd5']]);
  await expect.poll(async () => (await saved()).seed).not.toBe(seed);
});

test('во время партии на странице прошлые ходы можно посмотреть, новый ход возвращает к игре', async ({ context, page }) => {
  await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html', body: liveBoard(MATE.slice(0, 2)) }));
  const tab = await context.newPage();
  await tab.goto('https://www.chess.com/game/live/1');
  await tab.bringToFront();
  const current = page.locator('#moves [aria-current]');
  await expect(current).toHaveText('e5');
  await expect(hints(page)).toHaveCount(3);
  await page.locator('#undo').click();
  await expect(current).toHaveText('f3');
  await expect(page.locator('#moves button')).toHaveCount(2);
  await expect(page.locator('.hint')).toHaveCount(0); // подсказки — только к текущей позиции
  await expect(page.locator('.board .arrow')).toHaveCount(0);
  await page.locator('#start').click();
  await expect(current).toHaveCount(0);
  await expect(page.locator('#start')).toBeDisabled();
  // Страница обновилась без нового хода: просмотр продолжается
  await tab.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div class="board-layout-top"><span class="user-tagline-rating">(1200)</span></div>'));
  await page.waitForTimeout(700);
  await expect(current).toHaveCount(0);
  await page.locator('#redo').click();
  await page.locator('#redo').click();
  await expect(current).toHaveText('e5');
  await expect(page.locator('#hintLevel')).toHaveText('Hints 1250–1300');
  await expect(page.locator('#levelDot')).toBeVisible();
  await expect(hints(page)).not.toHaveCount(0);
  await page.locator('#start').click();
  await redraw(tab, MATE.slice(0, 3)); // сделан ход
  await expect(current).toHaveText('g4');
  await expect(page.locator('#redo')).toBeDisabled();
});

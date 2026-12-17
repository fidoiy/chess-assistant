import { chromium, expect, test as base } from '@playwright/test';
import { build } from '../tools/build-extension.mjs';

const test = base.extend({
  // Настоящий Chromium с установленным расширением; ширина — как у боковой панели.
  context: async ({}, use, info) => {
    const dir = await build(info.outputPath('extension'));
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium', colorScheme: 'light', viewport: { width: 360, height: 860 },
      args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
    });
    await use(context);
    await context.close();
  },
  page: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    await use(page);
    expect(errors, 'ошибки на странице').toEqual([]);
  },
});

const hints = (page) => page.locator('button.hint');
const tap = async (page, s) => {
  const b = await page.locator(`.sq[data-sq="${s}"]`).boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
};

test('значок открывает сайт в боковой панели', async ({ context, page }) => {
  await expect(hints(page)).toHaveCount(3);
  const worker = context.serviceWorkers()[0];
  await expect.poll(() => worker.evaluate(() => chrome.sidePanel.getPanelBehavior())).toEqual({ openPanelOnActionClick: true });
  expect((await worker.evaluate(() => chrome.sidePanel.getOptions({}))).path).toContain('index.html');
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
  expect((await hints(page).first().boundingBox()).height).toBe(36);
  await hints(page).first().click();
  expect((await page.locator('#moves button').first().boundingBox()).height).toBe(22);
  await expect(page.locator('#moves button img').first()).toBeVisible(); // рядом с ходом его фигура
  expect(await page.locator('#moves button img').first().evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
});

test('разбор партии работает внутри расширения', async ({ page }) => {
  await page.locator('#openReview').click();
  await page.locator('#source').fill('[White "Anna"]\n[Black "Boris"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1');
  await page.locator('#reviewGo').click();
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
  await tab.close();
  await page.bringToFront();
  await expect(page.locator('#title')).toHaveText('White moves');
  await expect(page.locator('#moves button')).toHaveCount(0);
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

test('мат на странице партии: значок и конфетти', async ({ context, page }) => {
  await context.route('https://www.chess.com/**', (r) => r.fulfill({ contentType: 'text/html', body: liveBoard(MATE.slice(0, 3)) }));
  const tab = await context.newPage();
  await tab.goto('https://www.chess.com/play/computer');
  await tab.bringToFront();
  await expect(page.locator('#moves button')).toHaveCount(3);
  await redraw(tab, MATE);
  await expect(page.locator('#title')).toHaveText('Checkmate');
  await expect(page.locator('.mate svg')).toBeVisible();
  await expect(page.locator('canvas.salute--lost')).toHaveCount(1);
});

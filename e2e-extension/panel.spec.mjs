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

test('тема запоминается и стоит до отрисовки', async ({ page }) => {
  await page.locator('#theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload({ waitUntil: 'commit' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('расстановки позиции в панели нет, кнопки стоят отдельно', async ({ page }) => {
  await expect(hints(page)).toHaveCount(3);
  await expect(page.locator('#edit')).toBeHidden();
  for (const row of ['.bar--nav button', 'button.hint']) {
    const gaps = await page.locator(row).evaluateAll((all) => all.slice(1)
      .map((e, i) => Math.round(e.getBoundingClientRect().left - all[i].getBoundingClientRect().right)));
    expect(gaps.length).toBeGreaterThan(1);
    expect(new Set(gaps), row).toEqual(new Set([6]));
  }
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

import { expect, test as base } from '@playwright/test';

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Любая ошибка в скрипте страницы проваливает тест. */
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await use(page);
    expect(errors, 'ошибки JavaScript на странице').toEqual([]);
  },
});
export { expect };

/** Открывает сайт, при желании с уже сыгранными ходами. */
export async function open(page, { moves, start = START, ...store } = {}) {
  const saved = { ...store };
  if (moves) saved.game = { start, moves, cursor: moves.length };
  await page.addInitScript((s) => {
    if (sessionStorage.seeded) return; // после перезагрузки сохранённое не трогаем
    sessionStorage.seeded = '1';
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, k === 'theme' ? v : JSON.stringify(v));
  }, saved);
  await page.goto('/');
}

export const square = (page, sq) => page.locator(`.sq[data-sq="${sq}"]`);
export const hints = (page) => page.locator('button.hint');

/** Нажатие пальцем на телефоне, мышью на компьютере. Фигуры лежат поверх клеток, поэтому бьём по координатам. */
export async function press(page, target, hasTouch) {
  await target.scrollIntoViewIfNeeded();
  const b = await target.boundingBox();
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  if (hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** Страница после анимаций появления: иначе координаты ещё плывут. */
export const settled = (page) => page.waitForFunction(() => document.getAnimations()
  .every((a) => a.playState !== 'running' || a.effect.getTiming().iterations === Infinity));

export const box = async (page, selector) => {
  const b = await page.locator(selector).boundingBox();
  return { left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height, width: b.width, height: b.height };
};

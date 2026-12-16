import { expect, open, test } from './helpers.mjs';

const body = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const LIGHT = 'rgb(241, 241, 239)';
const DARK = 'rgb(10, 10, 10)';

test('тема переключается и запоминается', async ({ page }) => {
  await open(page);
  const sw = page.getByRole('switch', { name: 'Dark theme' });
  await expect(sw).toBeInViewport({ ratio: 1 });
  await expect(sw).not.toBeChecked();
  await sw.click();
  await expect(sw).toBeChecked();
  await expect.poll(() => body(page)).toBe(DARK);
  await page.reload();
  await expect(sw).toBeChecked();
  expect(await body(page)).toBe(DARK);
});

test('смена темы плавная и не нагружает телефон', async ({ page }) => {
  await open(page);
  const seen = await page.evaluate(() => new Promise((done) => {
    const colors = new Set();
    let fade = 0;
    const t0 = performance.now();
    document.getElementById('theme').click();
    (function tick() {
      colors.add(getComputedStyle(document.body).backgroundColor);
      const a = document.getAnimations().find((x) => x.effect.pseudoElement === '::view-transition-new(root)');
      if (a) fade = a.effect.getTiming().duration;
      if (performance.now() - t0 < 1500) requestAnimationFrame(tick);
      else done({ colors: [...colors], fade });
    }());
  }));
  // Плавность даёт наложение снимков. Сами цвета меняются один раз: промежуточные оттенки
  // означают пересчёт стилей всей страницы в каждом кадре, от него iPhone замирает.
  // Кадры не считаем: сервер GitHub без видеокарты рисует их один-два за переход.
  expect(seen.fade).toBe(400);
  expect(seen.colors).toEqual([LIGHT, DARK]);
  await expect(page.locator('html')).not.toHaveClass(/theming/);
});

test('быстрые повторные нажатия не теряются', async ({ page }) => {
  await open(page);
  const { x, y, width, height } = await page.locator('#theme').boundingBox();
  for (let i = 0; i < 3; i++) {
    await page.mouse.click(x + width / 2, y + height / 2);
    await page.waitForTimeout(150); // посреди перехода
  }
  await expect(page.getByRole('switch', { name: 'Dark theme' })).toBeChecked();
  await expect(page.locator('html')).not.toHaveClass(/theming/);
  expect(await body(page)).toBe(DARK);
});

test('при уменьшении движения тема меняется сразу', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await open(page);
  expect(await body(page)).toBe(LIGHT);
  await page.locator('#theme').click();
  expect(await body(page)).toBe(DARK);
});

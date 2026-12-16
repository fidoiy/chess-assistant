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
    let fades = 0;
    const t0 = performance.now();
    document.getElementById('theme').click();
    (function tick() {
      colors.add(getComputedStyle(document.body).backgroundColor);
      if (document.getAnimations().some((a) => a.effect.pseudoElement === '::view-transition-new(root)')) fades++;
      if (performance.now() - t0 < 1000) requestAnimationFrame(tick);
      else done({ colors: [...colors], fades });
    }());
  }));
  // Плавность даёт наложение снимков. Сами цвета меняются один раз: промежуточные оттенки
  // означают пересчёт стилей всей страницы в каждом кадре, от него iPhone замирает.
  expect(seen.fades).toBeGreaterThan(2);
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

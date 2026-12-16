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

test('цвета меняются плавно', async ({ page }) => {
  await open(page);
  const seen = await page.evaluate(() => new Promise((done) => {
    const colors = new Set();
    const t0 = performance.now();
    document.getElementById('theme').click();
    (function tick() {
      colors.add(getComputedStyle(document.body).backgroundColor);
      if (performance.now() - t0 < 800) requestAnimationFrame(tick);
      else done([...colors]);
    }());
  }));
  expect(seen.at(-1)).toBe(DARK);
  expect(seen.length, 'промежуточные оттенки').toBeGreaterThan(4);
  await expect(page.locator('html')).not.toHaveClass(/theming/);
});

test('при уменьшении движения тема меняется сразу', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await open(page);
  expect(await body(page)).toBe(LIGHT);
  await page.locator('#theme').click();
  expect(await body(page)).toBe(DARK);
});

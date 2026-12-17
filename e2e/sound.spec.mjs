import { expect, open, press, settled, square, test } from './helpers.mjs';

// WebKit в Playwright собран без звука, поэтому iPhone проверяется только вручную.
test.skip(({ browserName }) => browserName !== 'chromium', 'нет Web Audio');
test.beforeEach(({ page }) => page.addInitScript(() => {
  window.sounds = [];
  const P = AudioBufferSourceNode.prototype;
  const start = P.start;
  P.start = function (...a) { window.sounds.push(this.buffer.duration); return start.apply(this, a); };
}));
const count = (page) => page.evaluate(() => window.sounds.length);

test('самый первый ход нажатием на подсказку уже звучит', async ({ page, hasTouch }) => {
  await open(page);
  await expect(page.locator('button.hint')).toHaveCount(3);
  await settled(page);
  await press(page, page.locator('button.hint').first(), hasTouch);
  await expect.poll(() => count(page)).toBe(1);
});

test('ход и взятие звучат, шаг назад — нет', async ({ page, hasTouch }) => {
  await open(page, { moves: ['e2e4', 'd7d5'] });
  await settled(page);
  expect(await count(page)).toBe(0);
  await press(page, square(page, 'e4'), hasTouch);
  await press(page, square(page, 'd5'), hasTouch);
  await expect(page.locator('#moves button')).toHaveCount(3);
  await expect.poll(() => count(page)).toBe(1);
  await page.locator('#undo').click();
  await expect(page.locator('#title')).toHaveText('White moves');
  expect(await count(page)).toBe(1);
  await page.locator('#redo').click();
  await expect.poll(() => count(page)).toBe(2);
});

test('анализ партии звучит, пока растёт процент, и в конце', async ({ page }) => {
  await open(page);
  await settled(page);
  await page.locator('#openReview').click();
  await page.locator('#source').fill('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. d3 Be7 5. O-O O-O 6. Re1 d6');
  await page.locator('#reviewGo').click();
  await expect(page.locator('#review-report')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => count(page)).toBeGreaterThan(1);
  const done = await count(page);
  await page.waitForTimeout(500);
  expect(await count(page)).toBe(done); // после отчёта тишина
});

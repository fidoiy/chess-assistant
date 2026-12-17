import { box, expect, hints, open, settled, test } from './helpers.mjs';

const GAME = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'f3g5', 'd7d5', 'e4d5', 'f6d5'];
const near = (a, b, what) => expect(Math.abs(a - b), `${what}: ${a} и ${b}`).toBeLessThanOrEqual(1);
const isPortrait = (v) => v.width < 920 && v.height > 480;
const isDesktop = (v) => v.width >= 920;

/** Ничего не выходит за экран, текст не обрезан. */
async function checkFit(page) {
  const bad = await page.evaluate(() => {
    const out = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) out.push(`страница шире экрана на ${root.scrollWidth - root.clientWidth}`);
    for (const e of document.querySelectorAll('button:not(.sq), h1, .tag, .hint, .pick label, .checks label, .scale')) {
      const b = e.getBoundingClientRect();
      if (!b.width) continue;
      const name = e.id || e.className || e.textContent.trim();
      if (b.left < -0.5 || b.right > root.clientWidth + 0.5) out.push(`${name} за краем экрана`);
      if (!e.matches('input') && e.scrollWidth > e.clientWidth + 1) out.push(`${name} обрезан`);
    }
    return out;
  });
  expect(bad).toEqual([]);
}

test('партия помещается на экране и стоит по сетке', async ({ page, viewport }) => {
  await open(page, { moves: GAME });
  await expect(hints(page)).toHaveCount(3);
  await settled(page);
  await checkFit(page);

  const board = await box(page, '#board');
  near(board.width, board.height, 'доска квадратная');
  const theme = await box(page, '#theme');
  const [side, time] = [await box(page, '#side .pick'), await box(page, '#time .pick')];
  if (isDesktop(viewport)) {
    near(side.left, time.left, 'переключатели слева');
    near(side.right, time.right, 'переключатели справа');
  } else {
    near(side.top, time.top, 'переключатели в одну линию');
    near(side.width, time.width, 'переключатели одной ширины');
  }
  const nav = await box(page, '#play .bar--nav');
  near((await box(page, '#moves li:first-child button:last-child')).left, nav.left + nav.width / 2, 'колонка чёрных с середины');
  if (isPortrait(viewport)) {
    expect(board.width).toBeGreaterThan(viewport.width * 0.9);
    near(board.left, viewport.width - board.right, 'поля доски');
    for (const s of ['#hints', '#play .bar--nav', '#setup', '#eval']) {
      const b = await box(page, s);
      near(b.left, board.left, `${s} слева`);
      near(b.right, board.right, `${s} справа`);
    }
    const title = await box(page, '#title');
    const tag = await box(page, '#play .tag');
    const scale = await box(page, '#eval');
    expect(tag.top).toBeGreaterThanOrEqual(title.bottom - 1);
    expect(scale.top).toBeGreaterThanOrEqual(tag.bottom + 8);
    expect(board.top).toBeGreaterThanOrEqual(scale.bottom + 8);
    near(theme.right, board.right, 'переключатель темы справа');
  } else {
    near(theme.top, board.top, 'переключатель темы вровень с доской');
  }
  if (isDesktop(viewport)) near((await box(page, '#setup')).bottom, board.bottom, 'низ панели');
});

test('подсказки в одну строку, даже длинные ходы', async ({ page }) => {
  await open(page, { start: '3r1r2/4P3/8/8/7k/8/8/K7 w - - 0 1', moves: [] });
  await expect(hints(page)).toHaveCount(3);
  await expect(hints(page).filter({ hasText: '=' }).first()).toBeVisible();
  await settled(page);
  await checkFit(page);
  for (const h of await hints(page).all()) {
    const ok = await h.evaluate((e) => {
      const b = e.getBoundingClientRect();
      const parts = [...e.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width);
      const mid = (r) => (r.top + r.bottom) / 2;
      return parts.every((r) => r.left >= b.left && r.right <= b.right && Math.abs(mid(r) - mid(b)) < 2);
    });
    expect(ok, await h.textContent()).toBe(true);
  }
});

test('редактор помещается, доска не прыгает', async ({ page, viewport }) => {
  await open(page, { moves: GAME });
  await settled(page);
  const before = await box(page, '#board');
  await page.locator('#edit').click();
  await page.evaluate(() => scrollTo(0, 0));
  await settled(page);
  await checkFit(page);
  const after = await box(page, '#board');
  near(after.width, before.width, 'размер доски');
  if (!isDesktop(viewport)) {
    near(after.top, before.top, 'верх доски');
    await expect(page.locator('#done')).toBeInViewport({ ratio: 1 }); // закреплена внизу
  }
});

test('шах не сдвигает доску', async ({ page }) => {
  await open(page, { moves: ['e2e4', 'e7e5', 'd1h5', 'a7a6', 'h5f7'] });
  await expect(page.locator('#alert')).toBeVisible();
  await settled(page);
  await checkFit(page);
  const top = (await box(page, '#board')).top;
  await page.locator('#undo').click();
  await expect(page.locator('#alert')).toBeHidden();
  await page.evaluate(() => scrollTo(0, 0));
  near((await box(page, '#board')).top, top, 'верх доски');
});

// Снимки для README: node tools/readme-images.mjs (сайт должен быть запущен: node server.mjs).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const SITE = process.env.SITE || 'http://localhost:5173/';
const OUT = new URL('../docs/', import.meta.url);
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const OPENING = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6'];
const PGN = `[White "Adolf Anderssen"]
[Black "Lionel Kieseritzky"]
[Result "1-0"]

1. e4 e5 2. f4 exf4 3. Bc4 Qh4+ 4. Kf1 b5 5. Bxb5 Nf6 6. Nf3 Qh6 7. d3 Nh5 8. Nh4 Qg5 9. Nf5 c6 10. g4 Nf6 11. Rg1 cxb5 12. h4 Qg6 13. h5 Qg5 14. Qf3 Ng8 15. Bxf4 Qf6 16. Nc3 Bc5 17. Nd5 Qxb2 18. Bd6 Bxg1 19. e5 Qxa1+ 20. Ke2 Na6 21. Nxg7+ Kd8 22. Qf6+ Nxf6 23. Be7# 1-0`;

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
const image = (buffer) => `data:image/png;base64,${buffer.toString('base64')}`;
const font = image(await readFile(new URL('../public/fonts/inter-tight-latin.woff2', import.meta.url))).replace('image/png', 'font/woff2');
const still = (page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect.getTiming().iterations === Infinity));

async function page(theme, width, height, scale = 2) {
  const p = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, colorScheme: theme })).newPage();
  await p.addInitScript((game) => { localStorage.game = JSON.stringify(game); localStorage.time = '3000'; }, { start: START, moves: OPENING, cursor: OPENING.length });
  await p.goto(SITE);
  await p.locator('button.hint').nth(2).waitFor({ timeout: 30_000 });
  await still(p);
  return p;
}

async function review(p, move) {
  await p.locator('#openReview').click();
  // С доски открывается разбор текущей партии: ждём его и загружаем другую.
  await p.locator('#review-report').waitFor({ timeout: 60_000 });
  await p.locator('#reviewOther').click();
  await p.locator('#source').fill(PGN);
  await p.locator('#reviewGo').click();
  await p.locator('#review-wait').waitFor();
  await p.locator('#review-report').waitFor({ timeout: 120_000 });
  if (move) { await p.getByRole('radio', { name: 'Moves' }).check(); await p.locator('#scrub').fill(String(move)); }
  await p.mouse.move(0, 0);
  await p.evaluate(() => document.activeElement.blur());
  await still(p);
}

for (const theme of ['light', 'dark']) {
  const site = await page(theme, 1180, 720);
  await site.addStyleTag({ content: '.credit { visibility: hidden; }' });
  const play = image(await site.screenshot());

  // Учёба с ботом: слова тренера о ходе игрока.
  const learn = await page(theme, 320, 760);
  await learn.locator('#playBot').click();
  await learn.locator('[data-level=easy]').click();
  for (const sq of ['g2', 'g4']) {
    const b = await learn.locator(`.sq[data-sq="${sq}"]`).boundingBox();
    await learn.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  }
  await learn.locator('#botIcon em').waitFor({ timeout: 30_000 });
  await still(learn);
  const bot = image(await learn.locator('#bot').screenshot());

  const panel = await page(theme, 380, 760);
  await panel.addStyleTag({ url: 'data:text/css;base64,' + (await readFile(new URL('../extension/extension.css', import.meta.url))).toString('base64') });
  const part = async (selector) => image(await panel.locator(selector).screenshot());
  const width = (w) => panel.setViewportSize({ width: w, height: 760 }).then(() => still(panel)); // узкая панель: детали на плитках крупнее
  await width(320);
  const moves = await part('#hints');
  await width(380);
  await review(panel, 39);
  const steps = image(await panel.screenshot());
  await width(320);
  await panel.locator('#scrub').fill('40');
  await still(panel);
  const coach = await part('#review .coach');

  const dark = theme === 'dark';
  const [bg, fg, dim, line] = dark ? ['#141414', '#f2f2f2', '#a5a5a5', '#2c2c2c'] : ['#e2e2dd', '#1b1b1b', '#5c5c58', '#d0d0ca'];
  const frame = `@font-face { font-family: Inter; src: url(${font}); font-weight: 100 900; }
    * { margin: 0; box-sizing: border-box; } body { background: transparent; font-family: Inter; color: ${fg}; }
    img { display: block; border-radius: 14px; border: 1px solid ${line}; box-shadow: 0 18px 50px rgb(0 0 0 / ${dark ? 0.5 : 0.16}); }`;
  const art = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
  // Плитки под обложкой: деталь экрана по центру; кнопки — в цветах сайта.
  const tile = (src) => `<div id="art" style="width:320px;height:150px;border-radius:16px;background:${dark ? '#262626' : '#f7f7f5'};border:1px solid ${dark ? '#3a3a3a' : line};display:grid;place-items:center"><img src="${src}" style="width:292px;border:0;border-radius:12px;box-shadow:0 8px 24px rgb(0 0 0 / ${dark ? 0.4 : 0.1})"></div>`;
  const button = (text, main) => `<div id="art" style="display:inline-grid;place-items:center;height:48px;padding:0 28px;border-radius:24px;font-size:17px;font-weight:500;letter-spacing:-.01em;white-space:nowrap;${main ? `background:${fg};color:${dark ? '#0a0a0a' : '#fff'}` : `background:${dark ? '#2c2c2c' : bg}`}">${text}</div>`;
  const shoot = async (html, name) => {
    await art.setContent(`<style>${frame}</style>${html}`);
    await art.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
    await writeFile(new URL(`${name}-${theme}.png`, OUT), await art.locator('#art').screenshot({ omitBackground: true }));
  };
  await shoot(`<div id="art" style="position:relative;width:1280px;height:640px;overflow:hidden;border-radius:24px;background:${bg}">
    <div style="position:absolute;left:56px;top:56px;right:56px;display:flex;justify-content:space-between;align-items:end">
      <div style="font-size:52px;line-height:1.05;font-weight:500;letter-spacing:-.04em">Chess Assistant</div>
      <div style="font-size:20px;line-height:1.35;color:${dim};text-align:right">Best moves, Game Review and a bot,<br>right in your browser</div>
    </div>
    <img src="${play}" style="position:absolute;left:56px;top:152px;width:860px">
    <img src="${steps}" style="position:absolute;right:56px;top:152px;width:300px">
  </div>`, 'hero');
  await shoot(tile(moves), 'moves');
  await shoot(tile(coach), 'coach');
  await shoot(tile(bot), 'bot');
  await shoot(button('Open the site', true), 'open');
  await shoot(button('Download for Chrome'), 'download');
}
await browser.close();

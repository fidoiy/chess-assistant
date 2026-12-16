// Значки расширения: белый ферзь на зелёном. node tools/make-icons.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const queen = `data:image/svg+xml;base64,${(await readFile(new URL('../public/pieces/wQ.svg', import.meta.url))).toString('base64')}`;
const browser = await chromium.launch();
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}div{width:100vw;height:100vh;border-radius:22%;background:#1b7a43 url(${queen}) center/${size < 32 ? 96 : 84}% no-repeat}</style><div></div>`);
  await writeFile(new URL(`../extension/icons/${size}.png`, import.meta.url), await page.screenshot({ omitBackground: true }));
}
await browser.close();

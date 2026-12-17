// Значки расширения: белый конь на зелёных клетках. node tools/make-icons.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const knight = `data:image/svg+xml;base64,${(await readFile(new URL('../public/pieces/wN.svg', import.meta.url))).toString('base64')}`;
const browser = await chromium.launch();
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}div{width:100vw;height:100vh;border-radius:22%;background:url(${knight}) center/${size < 32 ? 96 : 84}% no-repeat,conic-gradient(rgb(255 255 255/.26) 25%,#0000 0 50%,rgb(255 255 255/.26) 0 75%,#0000 0) #2fa84f}</style><div></div>`);
  await writeFile(new URL(`../extension/icons/${size}.png`, import.meta.url), await page.screenshot({ omitBackground: true }));
}
await browser.close();

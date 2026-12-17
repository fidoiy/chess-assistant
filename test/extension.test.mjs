import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../tools/build-extension.mjs';

const site = fileURLToPath(new URL('../public', import.meta.url));
let dir;
before(async () => { dir = await build(join(await mkdtemp(join(tmpdir(), 'chess-ext-')), 'extension')); });
after(() => rm(join(dir, '..'), { recursive: true, force: true }));

test('расширение: весь сайт внутри, файлы не изменены', async () => {
  const files = (await readdir(site, { recursive: true, withFileTypes: true })).filter((f) => f.isFile())
    .map((f) => join(f.parentPath ?? f.path, f.name).slice(site.length + 1));
  assert.ok(files.length > 20);
  for (const f of files) {
    if (f === 'index.html' || f.startsWith('sounds') || f.endsWith('.zip')) continue;
    assert.ok((await readFile(join(site, f))).equals(await readFile(join(dir, f))), f);
  }
});

test('расширение: внутри есть инструкция и лицензия', async () => {
  assert.match(await readFile(join(dir, 'HOW TO INSTALL.txt'), 'utf8'), /chrome:\/\/extensions/);
  await access(join(dir, 'LICENSE.txt'));
});

test('расширение: звука нет', async () => {
  await assert.rejects(access(join(dir, 'sounds')));
});

test('расширение: на странице нет встроенных скриптов, вынесенные на месте', async () => {
  const html = await readFile(join(dir, 'index.html'), 'utf8');
  const tags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.equal(tags.length, 2);
  for (const [, attrs, code] of tags) {
    assert.equal(code, '');
    await access(join(dir, attrs.match(/src="([^"]+)"/)[1]));
  }
  assert.doesNotMatch(html, /\son\w+=/);
  assert.match(html, /href="style\.css">\s*<link rel="stylesheet" href="extension\.css">/); // после стилей сайта
});

test('расширение: файлы манифеста на месте, доступ только к Lichess и Chess.com', async () => {
  const m = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
  for (const f of [m.side_panel.default_path, m.background.service_worker, ...Object.values(m.icons), ...m.content_scripts[0].js]) await access(join(dir, f));
  assert.deepEqual(m.permissions, ['sidePanel', 'scripting']);
  const sites = ['https://www.chess.com/*', 'https://chess.com/*', 'https://lichess.org/*'];
  assert.deepEqual(m.host_permissions, sites);
  assert.deepEqual(m.content_scripts.map((s) => s.matches), [sites]);
  assert.match(m.content_security_policy.extension_pages, /connect-src 'self' https:\/\/lichess\.org https:\/\/fidoiy\.github\.io;/); // партии по ссылке и номер новой версии
});

test('новая версия: номера сравниваются числами', async () => {
  const { newer } = await import('../extension/update.js');
  assert.equal(newer('1.7.10', '1.7.9'), true);
  assert.equal(newer('1.8', '1.7.9'), true);
  assert.equal(newer('1.7.4', '1.7.4'), false);
  assert.equal(newer('1.7.3', '1.7.4'), false);
  assert.equal(newer('2.0.0', '10.0.0'), false);
});

// Собирает расширение: сайт из public/ как есть плюс манифест, значки, запуск и стили панели из extension/.
// Копий сайта в репозитории нет: после правок сайта достаточно собрать заново.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const INLINE = /<script>([\s\S]*?)<\/script>/g;

export async function build(out = join(root, 'dist', 'extension')) {
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  // Расширение беззвучное (см. sound.js), записи ему не нужны; готовый ZIP внутрь самого себя не кладём.
  await cp(join(root, 'public'), out, { recursive: true, filter: (f) => !/[\\/]public[\\/]sounds$|\.zip$/.test(f) });
  await cp(join(root, 'LICENSE'), join(out, 'LICENSE.txt'));
  await cp(join(root, 'extension'), out, { recursive: true, filter: (f) => !f.endsWith('.md') });

  // Chrome запрещает встроенные скрипты в расширениях: выносим их в файлы, порядок выполнения тот же.
  const page = join(out, 'index.html');
  const scripts = [];
  const source = await readFile(page, 'utf8');
  // Приложение запускает consent.js, и только после согласия с предупреждением.
  const APP = '<script type="module" src="js/app.js"></script>';
  if (!source.includes(APP)) throw new Error('index.html: app.js script not found');
  const html = source
    .replace(APP, '<script src="consent.js"></script>')
    .replace(INLINE, (_, code) => `<script src="inline-${scripts.push(code)}.js"></script>`)
    .replace('<link rel="stylesheet" href="style.css">', '$&\n<link rel="stylesheet" href="extension.css">');
  await writeFile(page, html);
  await Promise.all(scripts.map((code, i) => writeFile(join(out, `inline-${i + 1}.js`), `${code.trim()}\n`)));
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) console.log(`Extension is ready: ${await build()}`);

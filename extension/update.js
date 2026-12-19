// Расширение из ZIP Chrome сам не обновляет. Поэтому при открытии панели сверяем версию с сайтом
// и, если вышла новая, показываем сверху, как обновиться. Папка та же — настройки и партия остаются.
const SITE = 'https://fidoiy.github.io/chess-assistant/';
const LATER = 'updateLater'; // версия, о которой просили больше не напоминать

/** a новее b: сравнение «1.7.10» и «1.7.9» по числам, а не по буквам. */
export function newer(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}

const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

async function check() {
  const mine = chrome.runtime.getManifest().version;
  let latest;
  try {
    ({ version: latest } = await (await fetch(`${SITE}extension.json`, { cache: 'no-store' })).json());
  } catch { return; } // нет сети или сайта — молчим
  if (typeof latest !== 'string' || !/^\d+(\.\d+)*$/.test(latest) || !newer(latest, mine)) return;
  try { if (localStorage[LATER] === latest) return; } catch { /* хранилище закрыто — напомним */ }

  const box = document.createElement('aside');
  box.className = 'update';
  box.setAttribute('aria-label', 'Update available');
  box.innerHTML = `
    <div class="update__head">
      ${icon('M12 4v10M7.5 9.5 12 14l4.5-4.5M5 19h14')}
      <p><b>Version ${latest} is out</b><span>You have ${mine} · settings and game stay</span></p>
      <button class="update__close" aria-label="Remind me at the next version" title="Remind me at the next version">${icon('M7 7l10 10M17 7 7 17')}</button>
    </div>
    <ol class="update__steps" id="updateSteps">
      <li><a class="update__go" id="updateZip" href="${SITE}chess-assistant-extension.zip" download>Download</a><span>and unzip over the old folder</span></li>
      <li><button class="update__go" id="updatePage">Extensions page</button><span>and press ↻ reload</span></li>
    </ol>`;
  box.querySelector('.update__close').onclick = () => {
    try { localStorage[LATER] = latest; } catch { /* см. выше */ }
    box.remove();
  };
  box.querySelector('#updatePage').onclick = () => chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
  document.body.prepend(box);
  import('./js/icons.js').then(({ trimIcons }) => trimIcons(box));
}

if (globalThis.chrome?.runtime?.getManifest) check();

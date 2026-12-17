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
      <p><b>Update available</b><span>Version ${latest} · you have ${mine}</span></p>
      <button class="update__more" aria-expanded="false" aria-controls="updateSteps">Update</button>
      <button class="update__close" aria-label="Remind me at the next version" title="Remind me at the next version">${icon('M7 7l10 10M17 7 7 17')}</button>
    </div>
    <div class="update__steps" id="updateSteps"><div>
      <ol>
        <li>Download the new version and unzip it over your Chess Assistant folder.</li>
        <li>Open the extensions page and click the reload arrow on Chess Assistant.</li>
      </ol>
      <p class="update__keep">Your settings and game stay.</p>
      <div class="update__go">
        <a class="pill" id="updateZip" href="${SITE}chess-assistant-extension.zip" download>${icon('M12 4v10M7.5 9.5 12 14l4.5-4.5M5 19h14')}<span>Download</span></a>
        <button class="pill" id="updatePage">${icon('M9 5H6.5A1.5 1.5 0 0 0 5 6.5v11A1.5 1.5 0 0 0 6.5 19h11a1.5 1.5 0 0 0 1.5-1.5V15M13 5h6v6M19 5l-8 8')}<span>Extensions page</span></button>
      </div>
    </div></div>`;
  const more = box.querySelector('.update__more');
  more.onclick = () => {
    const open = more.getAttribute('aria-expanded') !== 'true';
    more.setAttribute('aria-expanded', open);
    box.classList.toggle('open', open);
  };
  box.querySelector('.update__close').onclick = () => {
    try { localStorage[LATER] = latest; } catch { /* см. выше */ }
    box.remove();
  };
  box.querySelector('#updatePage').onclick = () => chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
  document.body.prepend(box);
  import('./js/icons.js').then(({ trimIcons }) => trimIcons(box));
}

if (globalThis.chrome?.runtime?.getManifest) check();

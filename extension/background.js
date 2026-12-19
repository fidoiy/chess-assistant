// Нажатие на значок (или Alt+Shift+C) открывает панель для этой вкладки: она остаётся с ней,
// а на других вкладках её нет. Панель одна: открыли на другой вкладке — с прежней она уходит,
// иначе две панели перезаписывали бы друг другу сохранённую партию.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
chrome.sidePanel.setOptions({ enabled: false }); // общей панели для всех вкладок нет

const pinnedTo = (url) => Number(new URL(url).searchParams.get('tab'));

chrome.action.onClicked.addListener((tab) => {
  // Без await: панель открывается только сразу по нажатию
  chrome.sidePanel.setOptions({ tabId: tab.id, path: `index.html?tab=${tab.id}`, enabled: true });
  chrome.sidePanel.open({ tabId: tab.id }).catch((e) => console.debug('[Chess Assistant]', e));
  chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }).then((panels) => {
    for (const p of panels) {
      const id = pinnedTo(p.documentUrl);
      if (id && id !== tab.id) chrome.sidePanel.setOptions({ tabId: id, enabled: false }).catch(() => {});
    }
  });
});

// Chrome может заменить вкладку новой (другой номер, та же страница): панель переходит к ней.
chrome.tabs.onReplaced.addListener((added, removed) => {
  chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }).then((panels) => {
    if (!panels.some((p) => pinnedTo(p.documentUrl) === removed)) return;
    chrome.sidePanel.setOptions({ tabId: added, path: `index.html?tab=${added}`, enabled: true });
  });
});

// Нажатие на значок (или Alt+Shift+C) открывает панель в этом окне: она остаётся при переходе
// на другие вкладки и сайты. Следит панель за вкладкой, на которой её открыли (?tab=);
// нажатие на значок на другой вкладке переводит её туда.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });

chrome.action.onClicked.addListener((tab) => {
  // Без await: панель открывается только сразу по нажатию
  chrome.sidePanel.setOptions({ path: `index.html?tab=${tab.id}`, enabled: true });
  chrome.sidePanel.open({ windowId: tab.windowId }).catch((e) => console.debug('[Chess Assistant]', e));
});

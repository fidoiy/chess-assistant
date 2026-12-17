import './routes.js';
import { isNewGame, reconcile } from './state.js';

// Automatic connection to the active tab, without adding any panel controls.
export function connectRecognition(onPosition, onUnavailable) {
  let tabId = null, url = '', generation = 0, session = 0, previous = null, lastKey = '', seen = null;
  let injected = new Set();
  const reset = () => { previous = null; lastKey = ''; session++; onUnavailable(null); };
  function accept(data) {
    if (data && (data.url !== url || !globalThis.ChessRecognitionMode(url))) return;
    if (!data) { reset(); return; }
    if (data.pending) { if (lastKey !== 'pending') { lastKey = 'pending'; onUnavailable(data); } return; }
    try {
      const result = reconcile(previous, data.pieces, data.history, data.fen);
      const key = JSON.stringify([result.fen || result.field, data.orientation, result.moves]);
      if (key === lastKey) return;
      lastKey = key;
      if (!result.fen) { onUnavailable(data); return; }
      previous = result.fen;
      const now = { session, total: Math.max(data.history?.length || 0, result.moves?.length || 0) };
      const fresh = isNewGame({ url, start: result.start, ...now }, seen);
      seen = now;
      onPosition(result, data.orientation, session, fresh);
    } catch (error) { console.debug('[Chess recognition]', error); lastKey = ''; onUnavailable(data); }
  }
  async function refresh() {
    const token = ++generation;
    try {
      const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
      if (token !== generation) return;
      const nextUrl = tab?.url || '';
      if (tabId !== tab?.id || url !== nextUrl) { tabId = tab?.id; url = nextUrl; reset(); }
      if (tabId == null || !globalThis.ChessRecognitionMode(url)) return;
      let data;
      try { data = await chrome.tabs.sendMessage(tabId, {type:'recognition:read'}); }
      catch {
        // The tab was open before the extension was installed or reloaded.
        const key = `${tabId}|${url}`;
        if (injected.has(key)) { if (token === generation) reset(); return; }
        try {
          await chrome.scripting.executeScript({target:{tabId},files:['recognition/routes.js','recognition/adapters.js','recognition/observer.js']});
          injected.add(key);
          data = await chrome.tabs.sendMessage(tabId,{type:'recognition:read'});
        } catch { if (token === generation) reset(); return; }
      }
      if (token === generation) accept(data);
    } catch (error) { if (token === generation) reset(); console.debug('[Chess recognition]', error); }
  }
  chrome.runtime.onMessage.addListener((m,s) => {
    if (m.type !== 'recognition:update' || s.tab?.id !== tabId || s.frameId !== 0) return;
    if (m.data?.url && m.data.url !== url) { refresh(); return; }
    accept(m.data);
  });
  chrome.tabs.onActivated.addListener(refresh);
  chrome.tabs.onUpdated.addListener((id,change) => {
    if (id !== tabId) return;
    if (change.status === 'loading' || change.url) { generation++; injected.clear(); reset(); }
    if (change.url || change.status === 'complete') refresh();
  });
  chrome.windows.onFocusChanged.addListener(refresh);
  refresh();
}

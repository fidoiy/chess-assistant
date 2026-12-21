import './routes.js';
import { isBotGame, isNewGame, isNextMove, isOtherGame, reconcile } from './state.js';

// When a game ends, the site may change the address and rebuild its board: the game stays in the panel for this long.
const GRACE = 8000;
// A page may draw the moves of an old game in parts: only a move made later than this shows that the game is going on.
const SETTLE = 1000;

/** Страница партии (с человеком или с компьютером сайта), а не анализ: разбор — только когда партия кончилась. */
const isGamePage = (url) => globalThis.ChessRecognitionMode(url) === 'live' || isBotGame(url);

// Automatic connection to the active tab, without adding any panel controls.
export function connectRecognition(onPosition, onUnavailable) {
  let tabId = null, url = '', generation = 0, session = 0, previous = null, lastKey = '', seen = null;
  let injected = new Set();
  let known = [], other = false, met = 0; // known — last recorded moves seen on the page, kept when the board goes away; other — the page has moved on to another game, met — when it did
  let line = [], leaving = 0; // line — recorded moves of the followed game, leaving — timer of a board that went away
  const stay = () => { clearTimeout(leaving); leaving = 0; };
  const reset = () => { stay(); previous = null; line = []; lastKey = ''; session++; onUnavailable(null); };
  /** The board is gone, perhaps only for a moment. */
  const lose = () => {
    if (!previous || !globalThis.ChessRecognitionMode(url)) { reset(); return; }
    lastKey = '';
    if (!leaving) leaving = setTimeout(reset, GRACE);
  };
  function accept(data) {
    if (data && (data.url !== url || !globalThis.ChessRecognitionMode(url))) return;
    if (!data) { lose(); return; }
    if (data.pending) { if (leaving) return; if (lastKey !== 'pending') { lastKey = 'pending'; onUnavailable(data); } return; }
    try {
      let result = reconcile(previous, data.pieces, data.history, data.fen, data.ply);
      if (leaving) {
        stay();
        // The same game under another address goes on; any other board is a new connection.
        const same = result.line ? line.length > 0 && line.every((m, i) => m === result.line[i]) : result.fen === previous && !result.moves;
        if (!same) { previous = null; line = []; session++; result = reconcile(null, data.pieces, data.history, data.fen, data.ply); }
      }
      const key = JSON.stringify([result.fen || result.field, data.orientation, result.moves, result.line, data.ended, data.ratings, data.computer]);
      if (key === lastKey) return;
      lastKey = key;
      if (!result.fen) { onUnavailable(data); return; }
      previous = result.fen;
      if (result.line || result.moves) line = result.line || result.moves;
      const now = { session, total: Math.max(data.history?.length || 0, result.moves?.length || 0) };
      if (isOtherGame(result.line, known)) { other = true; met = Date.now(); }
      const playing = isGamePage(url) && !data.archive && !data.ended && Date.now() - met > SETTLE && isNextMove(result.line, known);
      // Its first moves were missed: a game between people is a new one once a move is made in it, a finished one was opened to look at.
      // The opponent's name may appear later than the moves: the other game is remembered until then.
      const fresh = isNewGame({ url, start: result.start, ...now }, seen) || (other && !!result.line?.length && (isBotGame(url, data.computer) || playing));
      if (fresh) other = false;
      seen = now;
      if (result.line?.length) known = result.line;
      onPosition(result, data.orientation, session, fresh, { game: isGamePage(url) && !data.archive, ended: data.ended || null, ratings: data.ratings || null });
    } catch (error) { console.debug('[Chess recognition]', error); lastKey = ''; onUnavailable(data); }
  }
  // Панель открыта для своей вкладки (?tab=): следит только за ней, другие вкладки её не уводят.
  let pinned = Number(new URLSearchParams(location.search).get('tab')) || null;
  // Chrome может заменить вкладку новой с другим номером: следим уже за ней.
  chrome.tabs.onReplaced.addListener((added, removed) => { if (removed === pinned) { pinned = added; refresh(); } });
  async function refresh() {
    const token = ++generation;
    try {
      const [tab] = pinned ? [await chrome.tabs.get(pinned).catch(() => null)] : await chrome.tabs.query({active:true,currentWindow:true});
      if (token !== generation) return;
      const nextUrl = tab?.url || '';
      if (tabId !== tab?.id || url !== nextUrl) { const moved = tabId === tab?.id; tabId = tab?.id; url = nextUrl; if (moved) lose(); else reset(); }
      if (tabId == null || !globalThis.ChessRecognitionMode(url)) return;
      let data;
      try { data = await chrome.tabs.sendMessage(tabId, {type:'recognition:read'}); }
      catch {
        // The tab was open before the extension was installed or reloaded.
        const key = `${tabId}|${url}`;
        if (injected.has(key)) { if (token === generation) lose(); return; }
        try {
          await chrome.scripting.executeScript({target:{tabId},files:['recognition/routes.js','recognition/adapters.js','recognition/observer.js']});
          injected.add(key);
          data = await chrome.tabs.sendMessage(tabId,{type:'recognition:read'});
        } catch { if (token === generation) lose(); return; }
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
    if (change.status === 'loading' || change.url) { generation++; injected.clear(); if (change.url) url = change.url; lose(); }
    if (change.url || change.status === 'complete') refresh();
  });
  chrome.windows.onFocusChanged.addListener(refresh);
  refresh();
}

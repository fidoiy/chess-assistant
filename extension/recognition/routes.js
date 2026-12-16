// Маршруты синхронизации отображаемой доски: анализ и живые партии.
(() => {
  const PAGES = {
    'lichess.org': /^\/(analysis|study)(\/|$)/,
    'chess.com': /^\/(analysis|play\/computer|game\/computer)(\/|$)/,
  };
  const LIVE = {
    'lichess.org': /^\/[A-Za-z0-9]{8}(?:[A-Za-z0-9]{4})?(?:\/(?:white|black))?\/?$/,
    'chess.com': /^\/(?:play(?:\/online(?:\/(?:watch|game\/\d+))?)?|live(?:\/game\/\d+)?|game\/(?:live\/)?\d+)\/?$/,
  };
  const LICHESS_SECTIONS = new Set(['training', 'practice', 'features', 'password', 'streamer']);
  globalThis.ChessRecognitionMode = (url) => {
    try {
      const { protocol, hostname, pathname } = new URL(url);
      if (protocol !== 'https:') return null;
      const host = hostname.replace(/^www\./, '');
      if (!Object.hasOwn(PAGES, host)) return null;
      if (PAGES[host].test(pathname)) return 'analysis';
      if (host === 'lichess.org' && LICHESS_SECTIONS.has(pathname.split('/')[1])) return null;
      return LIVE[host].test(pathname) ? 'live' : null;
    } catch { return null; }
  };
})();

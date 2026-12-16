// Маршрутизация распознавания доски. Остальные компоненты не изменены.
(() => {
  const ANALYSIS = {
    'lichess.org': /^\/(analysis|study)(\/|$)/,
    'chess.com': /^\/(analysis|play\/computer|game\/computer)(\/|$)/,
  };
  const LIVE = {
    'lichess.org': /^\/[A-Za-z0-9]{8}(?:[A-Za-z0-9]{4})?(?:\/(?:white|black))?\/?$/,
    'chess.com': /^(?:\/(?:game\/live\/\d+|game\/\d+|live\/game\/\d+|play\/online|live)\/?|\/play\/online\/game\/\d+\/?)$/,
  };
  globalThis.ChessRecognitionMode = (url) => {
    try {
      const { protocol, hostname, pathname } = new URL(url);
      if (protocol !== 'https:') return null;
      const host = hostname.replace(/^www\./, '');
      if (!Object.hasOwn(ANALYSIS, host)) return null;
      if (ANALYSIS[host].test(pathname)) return 'analysis';
      if (LIVE[host].test(pathname)) return 'live';
      return null;
    } catch { return null; }
  };
})();

// Где доску страницы можно читать: анализ, студии и игра с компьютером.
// Партии против людей сюда не входят: подсказки движка в них запрещены правилами сайтов.
(() => {
  const PAGES = {
    'lichess.org': /^\/(analysis|study)(\/|$)/,
    'chess.com': /^\/(analysis|play\/computer|game\/computer)(\/|$)/,
  };
  globalThis.ChessRecognitionMode = (url) => {
    try {
      const { protocol, hostname, pathname } = new URL(url);
      return protocol === 'https:' && PAGES[hostname.replace(/^www\./, '')]?.test(pathname) ? 'analysis' : null;
    } catch { return null; }
  };
})();

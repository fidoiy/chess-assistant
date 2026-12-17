// Первый запуск: предупреждение о риске. Приложение загружается только после согласия.
// Пока нет отметки data-accepted, extension.css прячет всё остальное.
const start = () => {
  document.documentElement.dataset.accepted = '';
  import('./js/app.js');
  import('./update.js'); // вышла ли новая версия
};

const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

let accepted = false;
try { accepted = localStorage.riskAccepted === '1'; } catch { /* хранилище закрыто — спросим каждый раз */ }

if (accepted) start();
else {
  const risk = document.createElement('section');
  risk.className = 'risk';
  risk.innerHTML = `
    <header>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path class="sign" d="M12 4.2 3 19.8h18Z"/><path d="M12 9.8v4.6M12 17.4v.1"/></svg>
      <strong>Warning</strong>
    </header>
    <h1>Use at your own risk!</h1>
    <ul>
      <li>${icon('M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM6.5 6.5l11 11')}<b>Not allowed in live games</b><span>Chess sites ban any help in games against other people.</span></li>
      <li>${icon('M7.5 11h9A1.5 1.5 0 0 1 18 12.5v5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 17.5v-5A1.5 1.5 0 0 1 7.5 11ZM8.5 11V8.5a3.5 3.5 0 0 1 7 0V11')}<b>You can lose your account</b><span>The site can close it if you use hints in such games.</span></li>
      <li class="fine">${icon('M6 12.5l4 4 8-9')}<b>Made for learning</b><span>Use it on analysis boards and to review finished games.</span></li>
    </ul>
    <footer>
      <button class="pill" id="riskAccept">${icon('M6 12.5l4 4 8-9')}<span>Accept</span></button>
      <button class="pill" id="riskReject">${icon('M7 7l10 10M17 7 7 17')}<span>Reject</span></button>
    </footer>`;
  document.body.prepend(risk);
  import('./js/icons.js').then(({ trimIcons }) => trimIcons(risk));
  document.getElementById('riskReject').onclick = () => window.close();
  document.getElementById('riskAccept').onclick = () => {
    try { localStorage.riskAccepted = '1'; } catch { /* см. выше */ }
    risk.remove();
    start();
  };
}

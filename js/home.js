// Saldwell Startseite: Laufband antippen zum Anhalten, Wartelisten-Links folgen dem Preis-Umschalter,
// echte Zahl freier Gründerplätze und die "heute"-Marke im Zeitstrahl. Ausgabe nur per textContent (CSP).
(() => {
  // Laufband (WCAG 2.2.2): hält bei Hover und Tastaturfokus per CSS an, Tippen hält es an oder lässt es weiterlaufen
  const ticker = document.querySelector('.ticker');
  if (ticker) {
    ticker.addEventListener('click', () => ticker.classList.toggle('paused'));
    // Tastatur wie Tippen: Enter oder Leertaste hält das Laufband dauerhaft an (auch nach Verlassen des Fokus)
    ticker.addEventListener('keydown', (e) => {
      if (e.target !== ticker || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      ticker.classList.toggle('paused');
    });
  }

  // Handy: Button "Kostenlos starten" oben einblenden, sobald der Hero-Button aus dem Bild ist
  const header = document.querySelector('[data-header]');
  const heroCta = document.querySelector('.hero-actions');
  if (header && heroCta && 'IntersectionObserver' in window) {
    new IntersectionObserver(([e]) => header.classList.toggle('show-cta', !e.isIntersecting && e.boundingClientRect.top < 0))
      .observe(heroCta);
  }

  // Wartelisten-Links übernehmen die gewählte Zahlweise
  const links = document.querySelectorAll('#preise a[data-base]');
  document.querySelectorAll('[data-billing]').forEach((btn) => btn.addEventListener('click', () => {
    const mode = btn.dataset.billing === 'monthly' ? 'monthly' : 'yearly';
    links.forEach((a) => { a.href = `${a.dataset.base}&billing=${mode}`; });
  }));

  // "heute" im Zeitstrahl aus dem Datum: 2025 = 0 %, 2027 = 50 %, 2028 = 75 %, Ende 2028 = 100 %
  const ruler = document.querySelector('[data-ruler]');
  if (ruler) {
    const now = new Date();
    const y = now.getFullYear() + now.getMonth() / 12;
    const pct = y < 2027 ? (y - 2025) * 25 : y < 2028 ? 50 + (y - 2027) * 25 : Math.min(100, 75 + (y - 2028) * 25);
    ruler.style.setProperty('--today', `${Math.max(0, pct).toFixed(1)}%`);
  }

  // Freie Gründerplätze, echte Zahl von /warteliste.php. Bei Fehler oder ohne Anmeldungen bleibt der Hinweis unsichtbar.
  const seats = document.querySelector('[data-founder-seats]');
  const tpl = seats ? seats.dataset.text : '';
  if (!seats || !tpl || !('fetch' in window)) return;
  const ctrl = 'AbortController' in window ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 5000) : 0;
  fetch('/warteliste.php?action=count', { headers: { Accept: 'application/json' }, signal: ctrl ? ctrl.signal : undefined, credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      if (!j || !Number.isInteger(j.confirmed) || !Number.isInteger(j.remaining)) return;
      if (j.confirmed < 1 || j.remaining < 1) return;
      const fmt = new Intl.NumberFormat(document.documentElement.lang || 'de').format(j.remaining);
      seats.textContent = tpl.replace('{n}', fmt);
      seats.hidden = false;
    })
    .catch(() => {})
    .finally(() => clearTimeout(timer));
})();

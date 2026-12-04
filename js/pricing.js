// Saldwell Preisseite: Umschalter monatlich / jährlich und Zahl der Wartelisten-Anmeldungen.
// Ohne JS zeigt die Seite beide Preise. Die Wahl wird nicht gespeichert, Standard ist jährlich.
(() => {
  const boxes = document.querySelectorAll('[data-pricing]');
  const box = boxes[0];
  if (!box) return;

  // Alle Umschalter (oben und im Vergleich) bleiben synchron
  const switches = document.querySelectorAll('[data-period-switch]');
  const radios = document.querySelectorAll('[data-period-switch] input[type="radio"]');
  const links = document.querySelectorAll('a[data-waitlist][data-base]');

  const setPeriod = (period, from) => {
    const mode = period === 'monthly' ? 'monthly' : 'yearly';
    boxes.forEach((b) => b.setAttribute('data-period', mode));
    radios.forEach((r) => { r.checked = r.value === mode; });
    links.forEach((a) => { a.href = `${a.dataset.base}&billing=${mode}`; });
    // Ansage für Screenreader nur im benutzten Umschalter, nicht beim Laden
    const live = from ? from.querySelector('[data-period-live]') : null;
    if (live) live.textContent = (mode === 'monthly' ? box.dataset.liveMonthly : box.dataset.liveYearly) || '';
  };

  if (switches.length && radios.length) {
    switches.forEach((sw) => { sw.hidden = false; });
    radios.forEach((r) => r.addEventListener('change', () => { if (r.checked) setPeriod(r.value, r.closest('[data-period-switch]')); }));
    setPeriod('yearly');
  }

  // Bestätigte Anmeldungen auf der Warteliste (von /warteliste.php). Bei Fehler bleibt alles unsichtbar.
  const out = box.querySelector('[data-founder-count]');
  const tpl = box.dataset.founderText;
  const tplOne = box.dataset.founderTextOne || tpl;
  if (!out || !tpl || !('fetch' in window)) return;
  const ctrl = 'AbortController' in window ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 5000) : 0;
  fetch('/warteliste.php?action=count', { headers: { Accept: 'application/json' }, signal: ctrl?.signal, credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      const n = j && Number.isInteger(j.confirmed) ? j.confirmed : -1;
      if (n < 1) return;
      const fmt = new Intl.NumberFormat(document.documentElement.lang || 'de').format(n);
      out.textContent = (n === 1 ? tplOne : tpl).replace('{n}', fmt);
      out.hidden = false;
    })
    .catch(() => {})
    .finally(() => clearTimeout(timer));
})();

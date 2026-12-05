// Läuft vor dem Rendern (klassisches Skript im <head>, kein Modul): als eigene Datei,
// damit die Content-Security-Policy keine Inline-Skripte erlauben muss.

// Standard: hell. Dunkel nur, wenn der Nutzer es eingeschaltet hat (→ kein Aufblitzen).
document.documentElement.dataset.theme = 'light';
// Ohne eigene Wahl in der App gilt die Wahl von der Website (gleiche Domain, Schlüssel saldwell-theme):
// Wer auf saldwell.com dunkel liest, landet nach „Kostenlos starten“ nicht in einer hellen App.
try {
  const wahl = localStorage.getItem('rechnungen:theme') ?? localStorage.getItem('saldwell-theme');
  if (wahl === 'dark') document.documentElement.dataset.theme = 'dark';
} catch { /* ignorieren */ }

// Erster Besuch (noch nichts gespeichert): Der Hinweis „Firmendaten eintragen“ steht gleich da (CSS .first-run),
// damit das Formular nicht nach unten springt, wenn app.js ihn einblendet. app.js nimmt die Klasse wieder weg.
// Gleiches gilt, wenn gespeicherte Firmendaten offensichtlich unvollständig sind (grobe Vorprüfung; app.js entscheidet endgültig).
try {
  const roh = localStorage.getItem('rechnungen:v3');
  const c = roh === null ? null : JSON.parse(roh)?.settings?.company ?? {};
  const fehlt = (v) => !String(v ?? '').trim();
  if (c === null || ['name', 'street', 'zip', 'city'].some((k) => fehlt(c[k])) || (fehlt(c.taxId) && fehlt(c.vatId))
    || (fehlt(c.legalForm) && /\b(GmbH|UG|AG|KG|OHG|eG|e\. ?K\.)(\b|$)/.test(String(c.name ?? '')))) {
    document.documentElement.classList.add('first-run');
  }
} catch { /* ignorieren */ }

// Ohne Zustimmung zur Datenschutzerklärung erscheint die Willkommensseite (onboarding.js). Bis dahin die App
// abdecken, damit sie nicht kurz aufblitzt. onboarding.js nimmt die Klasse wieder weg.
// Schlüssel wie in shared/speicher-schluessel.js (ONBOARDING_KEY, CLOUD_KEY); kein Modul, daher hier ausgeschrieben.
try {
  const merker = JSON.parse(localStorage.getItem('saldwell:onboarding:v1') || 'null');
  const konto = localStorage.getItem('saldwell:cloud:v1') !== null || document.querySelector('meta[name="saldwell-sitzung"]');
  if (!merker?.gast?.datenschutz && !konto) document.documentElement.classList.add('wk-vorab');
} catch { /* ignorieren */ }

// Startseite statt Editor (start.js): Klasse vor dem ersten Zeichnen setzen, damit der Editor nicht aufblitzt.
// Ausnahmen: Die Cloud-Brücke öffnet mit ?rechnung= oder ?angebot= (und ?kunde=) direkt den Editor, ?neu= (start.js)
// legt einen frischen Entwurf an und zeigt ebenfalls gleich den Editor, und nach einem
// Neuladen in diesem Tab bleibt man dort, wo man war (sessionStorage 'saldwell:ansicht').
// start-laedt hält Startseite und Fußzeile unsichtbar, bis start.js sie einmal gezeichnet hat (kein Layout-Sprung).
try {
  const p = new URLSearchParams(location.search);
  const ansicht = sessionStorage.getItem('saldwell:ansicht');
  if (!p.has('rechnung') && !p.has('angebot') && !p.has('neu') && !p.has('kunde') && ansicht !== 'editor') document.documentElement.classList.add('view-start', 'start-laedt');
} catch { /* ignorieren: dann eben der Editor */ }

// Immer die aktuelle Version zeigen: GitHub Pages erlaubt keine eigenen Cache-Regeln, und manche
// Browser (z. B. In-App-Browser) halten alte Seiten lange vor. Daher: aktuelle Versionsnummer am
// Cache vorbei abfragen und bei Abweichung die Seite einmal frisch laden.
(() => {
  const current = document.querySelector('meta[name="app-version"]')?.content;
  const key = `fresh:${location.pathname}`;
  fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      const latest = data && String(data.version);
      if (!latest || latest === current) { try { sessionStorage.removeItem(key); } catch { /* egal */ } return undefined; }
      try { if (sessionStorage.getItem(key) === latest) return undefined; sessionStorage.setItem(key, latest); } catch { return undefined; }
      // Seite im Browser-Cache durch die neue ersetzen, dann neu laden
      return fetch(location.href, { cache: 'reload' }).finally(() => location.reload());
    })
    .catch(() => { /* offline → einfach die vorhandene Version zeigen */ });
})();

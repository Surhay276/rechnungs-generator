// Seite „Kunden importieren“ (konto/kunden-import.html): CSV aus sevdesk, Lexware oder einer eigenen Tabelle
// wählen oder hineinziehen, Vorschau prüfen, übernehmen. Prüfung und Import wie in den Einstellungen
// (pruefeKundenCsv in umzug.js, POST /api/import/kunden). Ausgabe ins DOM nur über textContent (strenge CSP).
import { pruefeKundenCsv } from './umzug.js';
import { baueNavigation, ich } from './navigation.js';
import { ROUTEN } from './kunden-logik.js';

const $ = (id) => document.getElementById(id);

/** Die Seite gehört zum Bereich „Kunden“: dort in der Navigation markieren. */
function kundenAlsAktiv() {
  const teile = baueNavigation();
  for (const a of teile.nav.querySelectorAll('a[data-bereich="kunden"]')) a.setAttribute('aria-current', 'page');
  if (teile.fab) teile.fab.hidden = true;
}

/** Nach dem Import: Weg zurück zur Liste als Hauptknopf. */
function zuDenKunden() {
  const a = document.createElement('a');
  a.className = 'k-knopf';
  a.href = ROUTEN.seite;
  a.textContent = 'Zu den Kunden';
  const reihe = document.createElement('div');
  reihe.className = 'k-aktionen';
  reihe.append(a);
  $('csv-ergebnis').append(reihe);
  a.focus({ preventScroll: true });
}

function pruefe(datei) {
  if (!datei) return;
  pruefeKundenCsv(datei, $('csv-ergebnis'), { nachImport: zuDenKunden, gross: true });
}

kundenAlsAktiv();

const feld = $('ki-feld');
const eingabe = $('csv-datei');
eingabe.addEventListener('change', () => {
  const datei = eingabe.files?.[0];
  eingabe.value = '';
  pruefe(datei);
});

// Datei hineinziehen (wie beim Logo-Feld)
let tiefe = 0;
feld.addEventListener('dragenter', (e) => { e.preventDefault(); tiefe += 1; feld.classList.add('ist-ziehen'); });
feld.addEventListener('dragover', (e) => { e.preventDefault(); });
feld.addEventListener('dragleave', () => { tiefe = Math.max(0, tiefe - 1); if (!tiefe) feld.classList.remove('ist-ziehen'); });
feld.addEventListener('drop', (e) => {
  e.preventDefault();
  tiefe = 0;
  feld.classList.remove('ist-ziehen');
  pruefe(e.dataTransfer?.files?.[0]);
});

// Steuerberatung liest nur: keine Upload-Zone (data-schreibt), dafür ein kurzer Hinweis
ich().then((konto) => {
  if (konto?.company?.role === 'accountant') $('ki-lesen').hidden = false;
}).catch((err) => {
  if (err?.status === 401) location.replace(`/konto/anmelden.html?weiter=${encodeURIComponent(location.pathname)}`);
});

// Zentrales Speichern der Seite Einstellungen (konto/einstellungen.html).
// Die Reiter Firma, Rechnung, Erinnerungen und Konto sind ein Formular: Änderungen sammeln sich über alle
// Reiter, beim Wechsel geht nichts verloren (die Bereiche sind nur verborgen). Es gibt genau eine Leiste
// „Verwerfen | Speichern“ (#e-fuss, außerhalb der Formulare). Wer die Seite mit ungespeicherten Änderungen
// über einen Link verlässt, bekommt den Dialog #dlg-ungespeichert (Speichern, Verwerfen, Abbrechen);
// für Zurück, Neu laden und Tab schließen bleibt die Nachfrage des Browsers (beforeunload).
// Passwort, E-Mail und Konto löschen sind eigene Abläufe und nicht Teil davon.
//
// Jeder Teil meldet sich mit registriere() an:
//   geaendert(): string[]                         Reiter mit ungespeicherten Änderungen
//   pruefe(): { bereich, feld?, text? } | null    Fehler markieren, ersten Fehler melden
//   speichere(): Promise<void>                    speichern (wirft bei Fehler)
//   verwerfe(): void                              gespeicherten Stand wieder anzeigen
//   fehlerText?(err): string                      Text zu einem Fehler beim Speichern
// Ausgabe ins DOM nur über textContent (strenge CSP). Logik: einstellungen-sammeln-logik.js.
import { zeigeToast } from './zustaende.js';
import { BEREICHE } from './einstellungen-firma-logik.js';
import { TEXTE, geaenderteBereiche, verlaesstSeite } from './einstellungen-sammeln-logik.js';
import { zurAnmeldung } from './anmelde-weg.js';
import { bestaetige } from './bewegung.js';

const $ = (id) => document.getElementById(id);
const teile = [];
const bereiche = $('bereiche');
const fuss = $('e-fuss');
const status = $('status-einstellungen');
const knopfSpeichern = fuss.querySelector('[data-speichern]');
const knopfVerwerfen = fuss.querySelector('[data-verwerfen]');
const dlg = $('dlg-ungespeichert');

let laeuft = null; // laufendes Speichern (doppelte Klicks warten auf dasselbe Ergebnis)
let gehen = false; // wir verlassen die Seite selbst: keine zweite Nachfrage über beforeunload

/** Einen Teil der Seite anmelden. */
export function registriere(teil) {
  if (!teile.includes(teil)) teile.push(teil);
  aktualisiere();
}

/** Reiter mit ungespeicherten Änderungen. */
export function geaenderte() {
  return geaenderteBereiche(teile, BEREICHE);
}

export function hatAenderungen() {
  return geaenderte().length > 0;
}

/** Leiste und Reiter-Punkte nach jeder Eingabe auf den aktuellen Stand bringen. */
export function aktualisiere({ nachSpeichern = false } = {}) {
  const offen = geaenderte();
  const anders = offen.length > 0;
  bereiche.classList.toggle('ist-geaendert', anders);
  if (!laeuft) knopfSpeichern.disabled = !anders;
  knopfVerwerfen.hidden = !anders;
  for (const k of document.querySelectorAll('.e-reiter-knopf')) {
    k.toggleAttribute('data-geaendert', offen.includes(k.dataset.bereich));
  }
  // Nach einer Eingabe passt ein alter Fehler- oder Erfolgstext nicht mehr
  if (anders && !nachSpeichern && status.dataset.art === 'speichern') status.textContent = '';
}

/** Meldung in der Leiste (z. B. wenn etwas nicht geladen werden konnte). */
export function meldeStatus(text) {
  status.dataset.art = 'meldung';
  status.textContent = text ?? '';
}

function zeigeReiter(bereich) {
  const tab = $(`tab-${bereich}`);
  if (tab && tab.getAttribute('aria-selected') !== 'true') tab.click();
}

function zeigeFeld(feld) {
  if (!feld) return;
  feld.focus({ preventScroll: true });
  feld.scrollIntoView({ block: 'center' });
}

function beschaeftigt(an) {
  knopfSpeichern.disabled = an || !hatAenderungen();
  if (an) knopfSpeichern.setAttribute('aria-busy', 'true');
  else knopfSpeichern.removeAttribute('aria-busy');
  for (const k of dlg.querySelectorAll('button')) k.disabled = an;
}

/**
 * Alle geänderten Teile prüfen und speichern. Erst wenn alles gültig ist, wird geschrieben.
 * @returns {Promise<boolean>} true, wenn danach nichts Ungespeichertes mehr übrig ist
 */
export function speichereAlles() {
  laeuft ??= speichern().finally(() => {
    laeuft = null;
    beschaeftigt(false);
    aktualisiere({ nachSpeichern: true });
  });
  return laeuft;
}

async function speichern() {
  // In der Reihenfolge der Reiter (Firma, Rechnung, Erinnerungen, Konto)
  const rang = (t) => BEREICHE.indexOf(t.geaendert()[0]);
  const offen = teile.filter((t) => t.geaendert().length > 0).sort((x, y) => rang(x) - rang(y));
  if (!offen.length) return true;
  status.dataset.art = 'speichern';
  status.textContent = '';
  // 1. Prüfen: alle Teile markieren ihre Fehler, der erste Fehler bekommt Reiter und Fokus
  let erster = null;
  for (const t of offen) {
    const problem = t.pruefe();
    if (problem && !erster) erster = problem;
  }
  if (erster) {
    zeigeReiter(erster.bereich);
    zeigeFeld(erster.feld);
    status.textContent = erster.text || TEXTE.pruefen;
    return false;
  }
  // 2. Speichern, ein Teil nach dem anderen
  beschaeftigt(true);
  status.textContent = TEXTE.speichert;
  for (const t of offen) {
    try {
      await t.speichere();
    } catch (err) {
      if (err?.status === 401) { gehen = true; zurAnmeldung(); return false; }
      status.textContent = t.fehlerText?.(err) || TEXTE.fehler;
      // Serverfehler zusätzlich als Toast: die graue Zeile in der Leiste übersieht man leicht
      zeigeToast(status.textContent, { art: 'fehler' });
      const bereich = t.geaendert()[0];
      if (bereich) zeigeReiter(bereich);
      return false;
    }
  }
  status.textContent = '';
  bestaetige(status, TEXTE.gespeichert);
  return true;
}

/** Alle Teile auf den gespeicherten Stand zurücksetzen. */
export function verwerfeAlles() {
  for (const t of teile) if (t.geaendert().length) t.verwerfe();
  status.dataset.art = 'speichern';
  status.textContent = '';
  aktualisiere();
}

// ---------- Leiste ----------
knopfSpeichern.addEventListener('click', () => { speichereAlles(); });
knopfVerwerfen.addEventListener('click', () => {
  const fokusWeg = fuss.contains(document.activeElement);
  verwerfeAlles();
  // Verwerfen ist danach verborgen: Fokus nicht auf <body> fallen lassen
  if (fokusWeg) $(`tab-${aktiverReiter()}`)?.focus();
});
const aktiverReiter = () => document.querySelector('.e-reiter-knopf[aria-selected="true"]')?.dataset.bereich ?? 'konto';

// Enter in einem Feld speichert die ganze Seite, nicht nur ein Formular
for (const form of bereiche.querySelectorAll('form')) {
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    speichereAlles();
  });
}

// ---------- Verlassen mit ungespeicherten Änderungen ----------
let ziel = null;

function frageVorVerlassen(href) {
  ziel = href;
  if (!dlg.open) dlg.showModal();
  dlg.querySelector('[data-verlassen="speichern"]').focus();
}

function geheZu(href) {
  gehen = true;
  // Erst nach dem Schließen des Dialogs gehen: mit offenem Dialog bricht der Browser den Seitenübergang ab
  requestAnimationFrame(() => requestAnimationFrame(() => location.assign(href)));
}

// Links (Navigation, „Ändern“ bei E-Mail und Passwort, Team, Archiv …). Bubbling-Phase: Klicks, die
// andere schon abfangen (z. B. nach dem Wischen im Mehr-Blatt), kommen hier nicht an.
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || !hatAenderungen()) return;
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (!a || a.closest('dialog')) return;
  const klick = {
    href: a.getAttribute('href'),
    aktuell: location.href,
    target: a.target,
    download: a.hasAttribute('download'),
    button: e.button, strg: e.ctrlKey, meta: e.metaKey, umschalt: e.shiftKey, alt: e.altKey,
  };
  if (!verlaesstSeite(klick)) return;
  e.preventDefault();
  frageVorVerlassen(a.href);
});

dlg.addEventListener('click', async (e) => {
  const knopf = e.target instanceof Element ? e.target.closest('[data-verlassen]') : null;
  if (!knopf) {
    if (e.target === dlg) dlg.close(); // Klick neben den Dialog: wie Abbrechen
    return;
  }
  const wahl = knopf.dataset.verlassen;
  if (wahl === 'abbrechen') { dlg.close(); return; }
  if (wahl === 'verwerfen') {
    verwerfeAlles();
    dlg.close();
    if (ziel) geheZu(ziel);
    return;
  }
  const ok = await speichereAlles();
  dlg.close();
  if (ok && ziel) geheZu(ziel);
});
dlg.addEventListener('close', () => { if (!gehen) ziel = null; });

// Rückfall für Zurück, Neu laden, Tab schließen und Firmenwechsel: Nachfrage des Browsers
addEventListener('beforeunload', (e) => {
  if (gehen || !hatAenderungen()) return;
  e.preventDefault();
  e.returnValue = '';
});
// Aus dem Verlauf (bfcache) zurück: wieder normal nachfragen
addEventListener('pageshow', () => { gehen = false; });

/**
 * Barrierefreiheit (WCAG 2.1 AA): Sprunglink, Fokus nach Ansichts- und Schrittwechsel, Ansagen für Screenreader.
 * Ändert keine Daten und nichts an PDF oder XML, nur Fokus und eine unsichtbare Live-Region.
 *
 * - Sprunglink „Zum Inhalt“ (index.html): springt zur Überschrift der sichtbaren Ansicht.
 * - Weiter, Zurück, Summenleiste: Fokus auf die erste Überschrift des neuen Schritts (sonst bliebe er
 *   z. B. auf dem dann gesperrten „Zurück“ hängen und fiele auf <body>).
 * - Klick auf einen Schritt oben: Fokus bleibt dort, die Live-Region sagt „Schritt 2 von 3: Leistungen“.
 * - Startseite und „Weiter bearbeiten“: Fokus auf die Überschrift der neuen Ansicht.
 * - Rechnungsbetrag: nach einer kurzen Tipp-Pause einmal ansagen, wenn er sich geändert hat.
 * - Dialog zu oder Knopf neu gezeichnet und Fokus auf <body>: Überschrift der Schublade bzw. Ansicht.
 * - „Rückgängig“ im Hinweis bleibt auch bei offener Schublade erreichbar.
 */
import { $, $$, el } from './ui.js?v=36';

const root = document.documentElement;
const SCHRITTE = { 1: 'Rechnungsdetails', 2: 'Leistungen', 3: 'Zahlung und Texte' };

/** Unsichtbare Live-Region (höflich): Ansagen über textContent. */
const meldung = el('div', { className: 'nur-sr', id: 'sr-meldung' });
meldung.setAttribute('role', 'status');
meldung.setAttribute('aria-live', 'polite');
document.body.append(meldung);
let meldungTimer;
function sage(text) {
  // Erst leeren, dann setzen: Screenreader sagen auch denselben Text ein zweites Mal an
  meldung.textContent = '';
  clearTimeout(meldungTimer);
  meldungTimer = setTimeout(() => { meldung.textContent = text; }, 60);
}

/** Setzt den Fokus auf eine Überschrift (per Skript fokussierbar, nicht in der Tab-Reihenfolge). */
function fokussiere(node) {
  if (!node) return;
  if (!node.hasAttribute('tabindex')) node.setAttribute('tabindex', '-1');
  node.focus({ preventScroll: false });
}

const aktiverSchritt = () => Number($('.step[aria-current="step"]')?.dataset.step || 1);
const schrittUeberschrift = () => $$('.step-panel').find((p) => !p.hidden)?.querySelector('h2:not(.mobile-only), h2');
const inhaltsUeberschrift = () => (root.classList.contains('view-start') ? $('#start-titel') : schrittUeberschrift() || $('#doc-title'));

// ---------- Sprunglink ----------
$('#sprunglink')?.addEventListener('click', (e) => {
  e.preventDefault();
  fokussiere(inhaltsUeberschrift());
});

// ---------- Schrittwechsel ----------
for (const id of ['#next-step', '#sumbar-action', '#prev-step']) {
  $(id)?.addEventListener('click', () => {
    const vorher = aktiverSchritt();
    setTimeout(() => {
      const jetzt = aktiverSchritt();
      if (jetzt === vorher) return; // Fehler im Schritt (Fokus liegt schon am Feld) oder Export in Schritt 3
      fokussiere(schrittUeberschrift());
      sage(`Schritt ${jetzt} von 3: ${SCHRITTE[jetzt]}`);
    }, 0);
  });
}
$$('.stepper .step').forEach((b) => b.addEventListener('click', () => {
  setTimeout(() => { const n = aktiverSchritt(); sage(`Schritt ${n} von 3: ${SCHRITTE[n]}`); }, 0);
}));

// ---------- Startseite und Editor ----------
$('#open-start')?.addEventListener('click', () => setTimeout(() => fokussiere($('#start-titel')), 0));
$('#start-weiter')?.addEventListener('click', () => setTimeout(() => fokussiere(schrittUeberschrift()), 0));

// ---------- Rechnungsbetrag ansagen ----------
const summe = $('#sumbar-total');
if (summe) {
  let zuletzt = summe.textContent;
  let timer;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const wert = summe.textContent;
      if (wert === zuletzt || root.classList.contains('view-start')) return;
      zuletzt = wert;
      sage(`${$('#sumbar-label')?.textContent || 'Rechnungsbetrag'}: ${wert}`);
    }, 1500);
  }).observe(summe, { childList: true, characterData: true, subtree: true });
}

// ---------- Fokus nach dem Schließen eines Dialogs ----------
// <dialog> gibt den Fokus an den Auslöser zurück. Gab es keinen (Willkommen beim ersten Besuch) oder ist er
// inzwischen neu gezeichnet (Archiv, Kundenliste), landete der Fokus auf <body> und Tab begann am Seitenende.
// Dann auf die Überschrift der sichtbaren Ansicht. 'close' blubbert nicht, darum in der Capture-Phase.
document.addEventListener('close', (e) => {
  if (!(e.target instanceof HTMLDialogElement)) return;
  setTimeout(() => {
    const a = document.activeElement;
    if (a && a !== document.body && a.isConnected && a.offsetParent !== null) return;
    // Rückfrage über einer Schublade (z. B. Rechnung im Archiv löschen): in der Schublade bleiben
    const offen = [...document.querySelectorAll('dialog[open]')].pop();
    const ziel = offen ? offen.querySelector('h2') : inhaltsUeberschrift();
    if (!ziel) return;
    if (!ziel.hasAttribute('tabindex')) ziel.setAttribute('tabindex', '-1');
    ziel.focus({ preventScroll: true });
  }, 0);
}, true);

// ---------- Neu gezeichnete Knöpfe ----------
// Löschen im Archiv oder in der Kundenliste zeichnet die Liste neu, der geklickte Knopf ist danach weg und der
// Fokus fiele auf <body>. Dann auf die Überschrift der offenen Schublade bzw. der sichtbaren Ansicht.
document.addEventListener('click', (e) => {
  const knopf = e.target instanceof Element ? e.target.closest('button, a, [role="button"]') : null;
  if (!knopf) return;
  setTimeout(() => {
    const rueckgaengig = knopf.classList.contains('toast-action'); // Hinweis blendet sich danach aus
    if (knopf.isConnected && !rueckgaengig) return;
    const a = document.activeElement;
    if (a && a !== document.body && a.isConnected && !rueckgaengig) return;
    const offen = [...document.querySelectorAll('dialog[open]')].pop();
    const ziel = offen ? offen.querySelector('h2') : inhaltsUeberschrift();
    if (!ziel) return;
    if (!ziel.hasAttribute('tabindex')) ziel.setAttribute('tabindex', '-1');
    ziel.focus({ preventScroll: true });
  }, 0);
}, true);

// ---------- Hinweis mit „Rückgängig“ über offenen Schubladen ----------
// Ein modaler <dialog> macht alles außerhalb inert: „Rückgängig“ nach dem Löschen im Archiv wäre weder per
// Tastatur noch per Maus erreichbar. Solange ein Dialog offen ist, hängt der Hinweis darum im obersten Dialog
// (gleiche Optik, position: fixed), danach wieder am Ende von <body>.
const hinweis = $('#toast');
if (hinweis) {
  const platziere = () => {
    const offen = [...document.querySelectorAll('dialog[open]')].pop();
    const ziel = offen || document.body;
    if (hinweis.parentElement !== ziel) ziel.append(hinweis);
  };
  new MutationObserver(() => { if (hinweis.classList.contains('show')) platziere(); }).observe(hinweis, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('close', () => setTimeout(platziere, 0), true);
}

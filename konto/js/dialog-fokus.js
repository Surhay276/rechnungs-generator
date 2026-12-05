// Fokus nach dem Schließen eines Dialogs (WCAG 2.4.3 Fokus-Reihenfolge), für alle Konto-Seiten mit <dialog>.
//
// Ein natives <dialog> gibt den Fokus an den Auslöser zurück. Speichert der Dialog aber etwas (Zahlung erfassen,
// Serie bearbeiten, Person einladen), zeichnet die Seite die Liste neu und der Auslöser ist weg: der Fokus fiel
// auf <body> und Tab begann wieder oben. Dann suchen wir den gleichwertigen Knopf in der neuen Liste (gleiche
// Beschriftung, z. B. „Aktionen für RE-2026-0004“); gibt es ihn nicht mehr, die Hauptüberschrift der Seite.
// Ein Punkt aus einem Aktionsmenü zählt als dessen Menüknopf (das Menü ist nach dem Schließen zu).

const SUCHE_MS = 2500; // so lange warten wir höchstens auf das Neuzeichnen der Liste

let anker = null; // { el, name } des zuletzt fokussierten Elements außerhalb eines Dialogs

const nameVon = (e) => (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ');
const sichtbar = (e) => e && e.isConnected && e.offsetParent !== null && !e.disabled;

function ankerFuer(e) {
  const menue = e.closest('[role="menu"]');
  if (menue?.id) {
    const knopf = document.querySelector(`[aria-controls="${CSS.escape(menue.id)}"]`);
    if (knopf) return knopf;
  }
  return e;
}

document.addEventListener('focusin', (e) => {
  const t = e.target;
  if (!(t instanceof HTMLElement) || t.closest('dialog') || t === document.body) return;
  const a = ankerFuer(t);
  anker = { el: a, name: nameVon(a), tag: a.tagName };
}, true);

function ersatz() {
  if (!anker) return null;
  if (sichtbar(anker.el)) return anker.el;
  if (anker.name) {
    const gleich = [...document.querySelectorAll(`main ${anker.tag.toLowerCase()}`)]
      .find((k) => !k.closest('dialog') && sichtbar(k) && nameVon(k) === anker.name);
    if (gleich) return gleich;
  }
  return null;
}

function ueberschrift() {
  const h = document.querySelector('main h1') || document.querySelector('h1');
  if (h && !h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
  return h;
}

const fokusVerloren = () => {
  const a = document.activeElement;
  return !a || a === document.body || !a.isConnected || a.offsetParent === null;
};

// 'close' blubbert nicht: in der Capture-Phase am Dokument mithören
document.addEventListener('close', (e) => {
  if (!(e.target instanceof HTMLDialogElement)) return;
  const start = performance.now();
  // Bis SUCHE_MS weiter prüfen: Die Liste wird oft erst nach der Antwort des Servers neu gezeichnet
  // und nimmt dabei den eben fokussierten Knopf noch einmal weg.
  const pruefe = () => {
    const offen = Boolean(document.querySelector('dialog[open]')); // ein Folgedialog hat übernommen
    const vorbei = performance.now() - start >= SUCHE_MS;
    if (!offen && fokusVerloren()) {
      const ziel = ersatz();
      if (ziel) ziel.focus();
      else if (vorbei) ueberschrift()?.focus();
    }
    if (!offen && !vorbei) setTimeout(pruefe, 100);
  };
  setTimeout(pruefe, 0);
}, true);

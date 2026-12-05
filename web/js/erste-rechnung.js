/**
 * Erfolgskarte nach dem ersten Export: einmal pro Browser „Deine erste Rechnung ist fertig.“ (#erste-rechnung).
 *
 * Der Merker liegt bewusst in einem eigenen Schlüssel (ONBOARDING_KEY), nicht im Speicherstand der App:
 * Sonst landet er in Sicherungen, in der Cloud und wird beim Zurücksetzen ersetzt.
 * Technisch notwendig, daher ohne Einwilligung (§ 25 Abs. 2 Nr. 2 TDDDG).
 * Der Zeitpunkt steht wie bisher unter gast.ersterExport, damit vorhandene Merker weiter gelten
 * (konto/js/willkommen.js legt denselben Merker an).
 *
 * Die reinen Hilfsfunktionen oben laufen auch in Node (Tests); DOM nur in initErfolgsKarte.
 */
import { ONBOARDING_KEY } from '../../shared/speicher-schluessel.js?v=57';

export const ERSTER_EXPORT_TEXT = 'Deine erste Rechnung ist fertig.';

/** Merker lesen; fehlt oder kaputt → null. */
function leseFlag(storage) {
  try {
    const data = JSON.parse(storage.getItem(ONBOARDING_KEY));
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

/** true, solange in diesem Browser noch kein Export geklappt hat. */
const ersterExportOffen = (storage = globalThis.localStorage) => !leseFlag(storage)?.gast?.ersterExport;

/**
 * Merkt den ersten erfolgreichen Export. Liefert true nur beim allerersten Mal (dann die Erfolgskarte zeigen).
 * Fehler beim Speichern werden ignoriert (privater Modus oder Speicher voll).
 * @param {string} [jetzt] ISO-Zeit
 */
export function merkeErstenExport(storage = globalThis.localStorage, jetzt = new Date().toISOString()) {
  if (!ersterExportOffen(storage)) return false;
  const data = leseFlag(storage) ?? {};
  data.gast = { ...data.gast, ersterExport: jetzt };
  try { storage.setItem(ONBOARDING_KEY, JSON.stringify(data)); } catch { /* egal */ }
  return true;
}

const ERFOLG_SICHTBAR_MS = 8000;

/**
 * Zeigt einmal pro Browser die Karte „Deine erste Rechnung ist fertig.“ (#erste-rechnung).
 * Aufrufen nach jedem erfolgreichen Export; ab dem zweiten Mal passiert nichts.
 * @returns {{ nachExport: () => void }}
 */
export function initErfolgsKarte() {
  const karte = document.getElementById('erste-rechnung');
  if (!karte) return { nachExport: () => {} };
  const $ = (id) => document.getElementById(id);
  let timer;
  let vorher = null; // Element mit dem Fokus beim Zeigen (meist der Export-Knopf)

  const schliessen = () => {
    clearTimeout(timer);
    // Lag der Fokus in der Karte, zurück dorthin, wo er vorher war (sonst landet er im Nichts)
    if (karte.contains(document.activeElement)) (vorher?.isConnected ? vorher : document.body).focus?.({ preventScroll: true });
    karte.classList.remove('is-offen');
    // Nach dem Ausblenden wirklich verstecken (ohne Animation sofort)
    setTimeout(() => { if (!karte.classList.contains('is-offen')) karte.hidden = true; }, 250);
  };
  // Nicht wegblenden, solange jemand mit der Karte arbeitet oder das PDF im anderen Tab ansieht
  const starteTimer = () => {
    clearTimeout(timer);
    if (document.hidden || karte.matches(':hover, :focus-within')) return;
    timer = setTimeout(schliessen, ERFOLG_SICHTBAR_MS);
  };
  $('erfolg-zu').addEventListener('click', schliessen);
  karte.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); schliessen(); } });
  karte.addEventListener('mouseenter', () => clearTimeout(timer));
  karte.addEventListener('mouseleave', starteTimer);
  karte.addEventListener('focusout', starteTimer);
  document.addEventListener('visibilitychange', () => { if (!karte.hidden && karte.classList.contains('is-offen')) starteTimer(); });

  function zeigen() {
    vorher = document.activeElement;
    // Text erst setzen, wenn die Karte sichtbar ist: Screenreader lesen eine Statusmeldung
    // nur vor, wenn sich der Inhalt eines schon sichtbaren Bereichs ändert.
    $('erfolg-titel').textContent = '';
    karte.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      $('erfolg-titel').textContent = ERSTER_EXPORT_TEXT;
      karte.classList.add('is-offen');
    }));
    starteTimer();
  }

  return { nachExport: () => { if (merkeErstenExport()) zeigen(); } };
}

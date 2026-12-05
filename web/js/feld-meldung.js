/**
 * Meldungen an Eingabefeldern der kleinen Fenster (Willkommen in onboarding.js, fehlende Angaben beim Export in fehlende-angaben.js).
 * Aufbau im HTML: .wk-feld > .wk-eingabe > input (+ Haken .wk-ok), darunter p.field-error mit id „<input-id>-fehler“.
 * DOM nur innerhalb der Funktionen, damit die aufrufenden Module in Node (Tests) ladbar bleiben.
 */

/**
 * Zeigt die Meldung (oder keine) und den Haken, wenn das Feld berührt, gültig und gefüllt ist.
 * @param {HTMLInputElement} input
 * @param {string|undefined} meldung Fehlertext; nur übergeben, wenn er gezeigt werden soll
 * @param {boolean} beruehrt Feld wurde schon verlassen oder war vorbelegt
 */
export function zeigeFeldMeldung(input, meldung, beruehrt) {
  const hinweis = document.getElementById(`${input.id}-fehler`);
  hinweis.textContent = meldung ?? '';
  hinweis.hidden = !meldung;
  if (meldung) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
  input.closest('.wk-feld').classList.toggle('is-valid', beruehrt && !meldung && input.value.trim() !== '');
}

let zeigerUnten = false;
let nachDemKlick = [];
let beobachtet = false;

/** Merkt, ob gerade eine Maus- oder Fingertaste gedrückt ist; nach dem Loslassen laufen die aufgeschobenen Prüfungen. */
function beobachteZeiger() {
  if (beobachtet || !globalThis.document?.addEventListener) return;
  beobachtet = true;
  document.addEventListener('pointerdown', () => { zeigerUnten = true; }, true);
  const los = () => {
    zeigerUnten = false;
    const offen = nachDemKlick;
    nachDemKlick = [];
    // setTimeout: erst nach dem click-Ereignis, das auf pointerup folgt
    if (offen.length) setTimeout(() => offen.forEach((fn) => fn()));
  };
  document.addEventListener('pointerup', los, true);
  document.addEventListener('pointercancel', los, true);
}

/**
 * Prüft beim Verlassen und, sobald eine Meldung oder ein Haken da ist, bei jedem Tippen:
 * So verschwindet eine Meldung, sobald es passt, ohne dass vorher beim Tippen geschimpft wird.
 * @param {HTMLInputElement} input
 * @param {{ beimVerlassen: () => void, pruefen: () => void }} aktionen
 */
export function pruefeLaufend(input, { beimVerlassen, pruefen }) {
  beobachteZeiger();
  input.addEventListener('blur', () => {
    // Verlässt man das Feld per Klick (z. B. auf „Speichern“ oder „Abbrechen“), erst nach dem Klick prüfen:
    // Sonst schiebt die neue Meldung den Knopf zwischen Drücken und Loslassen weg und der Klick geht ins Leere.
    if (!zeigerUnten) { beimVerlassen(); return; }
    nachDemKlick.push(beimVerlassen);
  });
  input.addEventListener('input', () => {
    if (input.hasAttribute('aria-invalid') || input.closest('.wk-feld').classList.contains('is-valid')) pruefen();
  });
}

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

/**
 * Prüft beim Verlassen und, sobald eine Meldung oder ein Haken da ist, bei jedem Tippen:
 * So verschwindet eine Meldung, sobald es passt, ohne dass vorher beim Tippen geschimpft wird.
 * @param {HTMLInputElement} input
 * @param {{ beimVerlassen: () => void, pruefen: () => void }} aktionen
 */
export function pruefeLaufend(input, { beimVerlassen, pruefen }) {
  input.addEventListener('blur', beimVerlassen);
  input.addEventListener('input', () => {
    if (input.hasAttribute('aria-invalid') || input.closest('.wk-feld').classList.contains('is-valid')) pruefen();
  });
}

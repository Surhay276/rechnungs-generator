/**
 * Zurück zur Übersicht (#open-start) mit angefangenem Entwurf: erst fragen, ob er bleiben soll.
 * „Entwurf behalten“ geht wie bisher zur Übersicht im Konto, „Verwerfen“ löscht den Entwurf vorher,
 * Abbrechen, Esc oder ein Klick daneben bleiben im Editor. Leere Entwürfe und abgeschlossene
 * Rechnungen verlässt man ohne Frage. Entscheidung in entwurf-frage-logik.js.
 *
 * Der Klick wird in der Capture-Phase am Dokument abgefangen, also vor start.js.
 * Nach der Wahl löst das Modul denselben Knopf noch einmal aus und lässt diesen Klick durch.
 */
import { $ } from './ui.js?v=54';
import { state, invoice, settings, newInvoice, persist } from './store.js?v=54';
import { frageNoetig, ohneEntwurf } from './entwurf-frage-logik.js?v=54';

export function initEntwurfFrage() {
  const dialog = $('#entwurf-frage');
  if (!dialog) return;
  let durchlassen = false;

  /** Bisheriges Verhalten: start.js (zur Übersicht) hängt am Klick. */
  function zumStart() {
    const knopf = $('#open-start');
    if (!knopf) return;
    durchlassen = true;
    knopf.click();
    durchlassen = false;
  }

  /** Entwurf löschen, dann wie „Behalten“ zur Übersicht. Die Cloud-Brücke gleicht die Löschung über den Speicherstand ab. */
  function verwerfen() {
    const inv = invoice();
    const { store, verworfen } = ohneEntwurf(structuredClone(state.store), inv?.id, newInvoice);
    if (verworfen) {
      state.store = store;
      persist();
    }
    zumStart();
  }

  document.addEventListener('click', (e) => {
    if (durchlassen || !e.target.closest?.('#open-start')) return;
    if (!frageNoetig(invoice(), settings())) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    dialog.returnValue = '';
    dialog.showModal();
  }, true);

  // Klick neben das Fenster (auf den Hintergrund) = Abbrechen
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(''); });
  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'behalten') zumStart();
    else if (dialog.returnValue === 'verwerfen') verwerfen();
  });
}

/**
 * Zurück zum Start (#open-start) mit angefangenem Entwurf: erst fragen, ob er bleiben soll.
 * „Entwurf behalten“ wechselt wie bisher zum Start, „Verwerfen“ löscht den Entwurf vorher,
 * Abbrechen, Esc oder ein Klick daneben bleiben im Editor. Leere Entwürfe und abgeschlossene
 * Rechnungen verlässt man ohne Frage. Entscheidung in entwurf-frage-logik.js.
 *
 * Der Klick wird in der Capture-Phase am Dokument abgefangen, also vor start.js und barrierefrei.js.
 * Nach der Wahl löst das Modul denselben Knopf noch einmal aus und lässt diesen Klick durch.
 */
import { $, toast } from './ui.js?v=47';
import { state, invoice, settings, newInvoice, persist } from './store.js?v=47';
import { frageNoetig, ohneEntwurf } from './entwurf-frage-logik.js?v=47';

/** @param app { resetEditor() } */
export function initEntwurfFrage(app) {
  const dialog = $('#entwurf-frage');
  if (!dialog) return;
  let durchlassen = false;

  /** Bisheriges Verhalten: start.js (Start anzeigen) und barrierefrei.js (Fokus) hängen am Klick. */
  function zumStart() {
    const knopf = $('#open-start');
    if (!knopf) return;
    durchlassen = true;
    knopf.click();
    durchlassen = false;
  }

  function verwerfen() {
    const inv = invoice();
    const vorher = state.store;
    const { store, verworfen } = ohneEntwurf(structuredClone(vorher), inv?.id, newInvoice);
    if (verworfen) {
      state.store = store;
      persist(); // auch für die Cloud-Brücke: sie gleicht Löschungen über den gespeicherten Stand ab
      app.resetEditor();
    }
    zumStart();
    if (!verworfen) return;
    toast('Entwurf verworfen', {
      label: 'Rückgängig',
      run: () => {
        state.store = vorher;
        persist();
        app.resetEditor();
        if (document.documentElement.classList.contains('view-start')) zumStart(); // Startseite neu zeichnen
      },
    });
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

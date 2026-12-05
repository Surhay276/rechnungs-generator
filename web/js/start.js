/**
 * Start des Editors. Die App läuft nur mit Konto: Ihre Übersicht ist /konto/, der Editor öffnet beim Laden direkt.
 * - „Übersicht“ (#open-start) führt zurück zur Übersicht im Konto.
 * - Direkter Weg aus dem Konto oder von außen: /?neu=rechnung (auch angebot, serie) legt einen frischen Entwurf an.
 * Rechenteile ohne DOM in start-logik.js.
 */
import { $ } from './ui.js?v=56';
import { state, persist } from './store.js?v=56';
import { neuerWeg, ohneNeu } from './start-logik.js?v=56';

const UEBERSICHT = '/konto/';
// Übergabe an die Cloud-Brücke: ?neu=angebot oder ?neu=serie, mit der id des frischen Entwurfs
const NEU_KEY = 'saldwell:neu';

/** @param app { neueRechnung({ leise }) } */
export function initStart(app) {
  $('#open-start').addEventListener('click', () => location.assign(UEBERSICHT));

  // Genau einmal: Der Parameter verschwindet sofort aus der Adresse, ein Neuladen legt also nichts doppelt an.
  const weg = neuerWeg(location.search);
  if (!weg) return;
  app.neueRechnung({ leise: true }); // ein leerer offener Entwurf reicht, sonst ein frischer (ohne Toast)
  persist(); // sofort, damit die Cloud-Brücke den frischen Entwurf schon beim ersten Abgleich sieht
  try {
    if (weg === 'rechnung') sessionStorage.removeItem(NEU_KEY);
    else sessionStorage.setItem(NEU_KEY, JSON.stringify({ weg, id: state.store.currentId, zeit: Date.now() }));
  } catch { /* ohne sessionStorage: nur die neue Rechnung */ }
  history.replaceState(history.state, '', ohneNeu(location.pathname, location.search, location.hash));
  $('[data-field="customer.name"]')?.focus({ preventScroll: true });
}

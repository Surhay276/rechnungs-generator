// Firmenwechsel und der Speicher des Editors (ohne DOM, Tests: server/test/firmenwechsel-logik.test.js).
//
// Der Editor (Gratis-App mit Cloud-Brücke) hält Rechnungen, Kunden und Einstellungen in 'rechnungen:v3' und
// den Abgleichstand in 'saldwell:cloud:v1'. Beide gehören zur Person, nicht zur Firma (sync-logik.js). Nach
// einem Wechsel würde die Brücke den Stand der alten Firma deshalb in die neue hochladen: Einstellungen
// (lokal gewinnt), Kunden und Rechnungen (in der neuen Firma unbekannt, also neu angelegt).
// Darum vor dem Wechsel: Ist im Browser noch etwas nicht in der Cloud, wird nicht gewechselt (Hinweis,
// erst im Editor sichern). Sonst werden Editor-Speicher, Abgleichstand und das Register der Angebote
// geleert: alles liegt in der Cloud, der Editor lädt danach den Stand der neuen Firma.
import { STORE_KEY, CLOUD_KEY, ermittleAenderungen } from './sync-logik.js';
import { REGISTER_KEY, ladeRegister, ohneAngebote, angebotAenderungen } from './angebote-editor.js';
import { leseStore, leseGemerkt } from './cloud-upload.js';

/** Schlüssel, die beim Firmenwechsel geleert werden (Editor-Stand der alten Firma). */
export const FIRMEN_SCHLUESSEL = Object.freeze([STORE_KEY, CLOUD_KEY, REGISTER_KEY]);

/**
 * Wie viel im Editor-Speicher noch nicht in der Cloud liegt (Rechnungen, Kunden, Löschungen, Einstellungen,
 * offene Angebote). 0 = gefahrlos wechseln. Leere Entwürfe zählen nicht (die lädt die Brücke nie hoch).
 * @param {Storage} storage localStorage oder Ersatz
 * @param {string} nutzer user.id
 */
export function ungesichertVorWechsel(storage, nutzer) {
  const { store } = leseStore(storage);
  if (!store) return 0;
  const gemerkt = leseGemerkt(storage, nutzer);
  let register;
  try { register = ladeRegister(storage.getItem(REGISTER_KEY), nutzer); } catch { register = ladeRegister(null, nutzer); }
  const a = ermittleAenderungen(ohneAngebote(store, register), gemerkt);
  return a.rechnungen.length + a.kunden.length + a.loeschen.rechnungen.length + a.loeschen.kunden.length
    + (a.einstellungen ? 1 : 0) + angebotAenderungen(store, register).length;
}

/** Editor-Stand der alten Firma entfernen. Fehler des Speichers sind egal. */
export function raeumeFirmaAuf(storage) {
  for (const k of FIRMEN_SCHLUESSEL) {
    try { storage?.removeItem(k); } catch { /* egal */ }
  }
}

/** Hinweis, wenn nicht gewechselt wird. */
export function ungesichertText(n) {
  return `Änderungen im Editor, die noch nicht in der Cloud sind: ${n}. Öffne den Editor und warte, bis „Cloud: gespeichert“ steht. Dann kannst du die Firma wechseln.`;
}

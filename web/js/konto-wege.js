/**
 * Wege aus dem Editor ins Konto: Einstellungen und Kunden pflegt nur das Konto (ein Menü für alles).
 * Vorher sichern, damit die Cloud-Brücke den aktuellen Stand kennt.
 */
import { persist } from './store.js?v=53';

export const KONTO_EINSTELLUNGEN = '/konto/einstellungen.html';
export const KONTO_KUNDEN = '/konto/kunden.html';

/**
 * Adresse der Einstellungen, auf Wunsch gleich bei einem Feld (z. B. company.iban).
 * Ohne Feld öffnet sich der Reiter „Rechnung“: aus dem Editor will man meist Logo, Farbe oder Nummern ändern.
 * @param {string} [feld]
 */
export const einstellungenAdresse = (feld) => (feld
  ? `${KONTO_EINSTELLUNGEN}?feld=${encodeURIComponent(feld)}`
  : `${KONTO_EINSTELLUNGEN}#rechnung`);

/** Einstellungen im Konto öffnen. @param {string} [feld] */
export function oeffneEinstellungen(feld) {
  persist();
  location.assign(einstellungenAdresse(feld));
}

/** Kundenliste im Konto öffnen. */
export function oeffneKunden() {
  persist();
  location.assign(KONTO_KUNDEN);
}

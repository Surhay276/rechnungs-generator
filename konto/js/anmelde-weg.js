// Gemeinsame Wege rund um Anmeldung, Abmeldung und Firmenwechsel für alle Konto-Seiten und die Cloud-Brücke.
// Ohne DOM: Adresse und Speicher kommen als Parameter (Standard: location und localStorage).
// Tests: server/test/anmelde-weg.test.js

const ANMELDEN = '/konto/anmelden.html';

/** localStorage-Schlüssel, die beim Abmelden und nach dem Löschen des Kontos weg müssen. */
export const LOKALE_KONTO_SCHLUESSEL = Object.freeze([
  'saldwell:cloud:v1',
  'saldwell-archiv-hochgeladen',
  'saldwell:einrichtung:aus',
]);

/** Aktuelle Adresse ohne Herkunft: Pfad, Query und Anker. */
export function hierAdresse(ort = globalThis.location) {
  return `${ort?.pathname ?? '/'}${ort?.search ?? ''}${ort?.hash ?? ''}`;
}

/**
 * Adresse der Anmeldung mit Rücksprung auf genau diese Seite (samt Query und Anker).
 * @param {{ pathname: string, search?: string, hash?: string }} [ort]
 */
export function anmeldeUrl(ort = globalThis.location) {
  return `${ANMELDEN}?weiter=${encodeURIComponent(hierAdresse(ort))}`;
}

/** Zur Anmeldung springen, ohne die abgelaufene Seite im Verlauf zu behalten. */
export function zurAnmeldung(ort = globalThis.location) {
  ort.replace(anmeldeUrl(ort));
}

/** Lokale Cloud-Merker entfernen (Abmelden, Konto gelöscht). Fehler des Speichers sind egal. */
export function raeumeLokalAuf(speicher = globalThis.localStorage) {
  for (const k of LOKALE_KONTO_SCHLUESSEL) {
    try { speicher?.removeItem(k); } catch { /* egal */ }
  }
}

/** Seiten, die einen Datensatz zeigen, und die Liste, zu der sie gehören. */
const LISTE_ZU = Object.freeze({
  '/konto/senden.html': '/konto/rechnungen.html',
});

/**
 * Ziel nach einem Firmenwechsel. Ein Datensatz (?id=) gehört zur alten Firma: dann zur Liste der Seite.
 * @param {string} adresse Pfad mit Query und Anker (z. B. '/konto/senden.html?id=x')
 * @returns {string|null} neues Ziel oder null, wenn einfach neu geladen werden kann
 */
export function zielNachFirmenwechsel(adresse) {
  let url;
  try { url = new URL(String(adresse ?? ''), 'https://saldwell.invalid'); } catch { return null; }
  const liste = LISTE_ZU[url.pathname];
  if (liste) return liste;
  if (url.searchParams.has('id')) return url.pathname;
  return null;
}

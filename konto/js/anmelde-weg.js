// Gemeinsame Wege rund um Anmeldung, Abmeldung und Firmenwechsel für alle Konto-Seiten und die Cloud-Brücke.
// Ohne DOM: Adresse und Speicher kommen als Parameter (Standard: location und localStorage).
// Tests: server/test/anmelde-weg.test.js

import { STORE_KEY, CLOUD_KEY, ONBOARDING_KEY } from '../../shared/speicher-schluessel.js';

const ANMELDEN = '/konto/anmelden.html';

/**
 * localStorage-Schlüssel, die beim Abmelden und nach dem Löschen des Kontos weg müssen: Editor-Daten der App
 * (Rechnungen, Kunden, Einstellungen), Cloud-Abgleich, Einrichtung, Angebote, Serien-Entwurf und beiseitegelegte
 * Gastdaten. Bleiben dürfen reine Anzeige-Vorlieben (Sprache, Design, ausgeblendete Hinweise).
 */
export const LOKALE_KONTO_SCHLUESSEL = Object.freeze([
  CLOUD_KEY,
  'saldwell-archiv-hochgeladen',
  'saldwell:einrichtung:aus',
  STORE_KEY,
  ONBOARDING_KEY,
  'saldwell:angebote:v1',
  'saldwell:serie-entwurf',
  'saldwell:cloud:neu-geladen',
  'saldwell:cloud:uebernahme',
  'saldwell:gast:abgelegt',
]);

/** IndexedDB der App mit den Originalen (PDF/XML), siehe web/js/originals.js. */
export const ORIGINALE_DB = 'rechnungen-originale';
const IDB_WARTEN_MS = 1500;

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

/**
 * Lokale Daten des Kontos im Browser entfernen (Abmelden, Konto gelöscht): die Schlüssel oben sofort,
 * dazu die IndexedDB der Originale. Das Versprechen erfüllt sich, wenn die Datenbank weg ist, spätestens
 * nach IDB_WARTEN_MS (blockiert ein anderer Tab, löscht der Browser sie, sobald der Tab zu ist).
 * Fehler des Speichers sind egal.
 */
export function raeumeLokalAuf(speicher = globalThis.localStorage, idb = globalThis.indexedDB) {
  for (const k of LOKALE_KONTO_SCHLUESSEL) {
    try { speicher?.removeItem(k); } catch { /* egal */ }
  }
  return new Promise((fertig) => {
    let req;
    try { req = idb?.deleteDatabase?.(ORIGINALE_DB); } catch { req = null; }
    if (!req) { fertig(); return; }
    const uhr = setTimeout(fertig, IDB_WARTEN_MS);
    const ende = () => { clearTimeout(uhr); fertig(); };
    req.onsuccess = ende;
    req.onerror = ende;
    req.onblocked = ende;
  });
}

/**
 * Wie viele Rechnungen und Kunden liegen nur in diesem Browser (noch nicht in der Cloud)? Etwa offline
 * bearbeitet oder wegen der Monatsgrenze nur lokal gespeichert. Braucht die Logik der Cloud-Brücke
 * (sync-logik.js), die der Aufrufer übergibt, damit sie nicht jede Seite mitlädt.
 * @returns {{ rechnungen: number, kunden: number }}
 */
export function nurLokal(sync, speicher = globalThis.localStorage) {
  const leer = { rechnungen: 0, kunden: 0 };
  let store;
  let gemerktText = null;
  try {
    store = JSON.parse(speicher?.getItem(STORE_KEY) ?? 'null');
    gemerktText = speicher?.getItem(CLOUD_KEY) ?? null;
  } catch { return leer; }
  if (!store || typeof store !== 'object' || !Array.isArray(store.invoices)) return leer;
  let nutzer = null;
  try { nutzer = JSON.parse(gemerktText)?.nutzer ?? null; } catch { /* kein Abgleich bisher */ }
  const a = sync.ermittleAenderungen(store, sync.ladeZustand(gemerktText, nutzer));
  return { rechnungen: a.rechnungen.length, kunden: a.kunden.length };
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

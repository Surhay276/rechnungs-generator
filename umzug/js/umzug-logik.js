/**
 * Umzugsseite (saldwell.com/app/ nach dem Wechsel zur Konto-App): reine Logik ohne DOM.
 *
 * Wer bisher die statische Gratis-App unter saldwell.com/app/ benutzt hat, hat seine Daten im
 * localStorage dieser Domain. Die Konto-App läuft auf einer eigenen Adresse und kann sie dort nicht
 * lesen. Diese Seite liest den Speicherstand und baut daraus eine Sicherung in genau dem Format von
 * web/js/export.js (exportBackup), das „Daten mitbringen“ im Konto einliest (server/import/sicherung.js).
 */
import { STORE_KEY } from '../../shared/speicher-schluessel.js';

/** Merker der Umzugsseite: wann zuletzt gesichert wurde. Getrennt vom Speicherstand der App. */
export const UMZUG_KEY = 'saldwell:umzug:v1';

/**
 * Größte Sicherung in Bytes, die das Konto in einem Rutsch einliest. Der Server nimmt bis 25 MB
 * (LIMIT_SICHERUNG in server/import/index.js), mit Abstand für den Umschlag der Anfrage.
 */
export const SICHERUNG_GRENZE = 20 * 1024 * 1024;

const istObjekt = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const gefuellt = (x) => String(x ?? '').trim() !== '';

/**
 * Liest den Speicherstand der Gratis-App. Gibt null zurück, wenn nichts Brauchbares da ist
 * (kein Eintrag, kaputtes JSON, falsche Form). Wirft nie.
 * @param {Storage} storage
 */
export function leseStand(storage) {
  let roh;
  try { roh = storage?.getItem(STORE_KEY); } catch { return null; }
  if (typeof roh !== 'string' || !roh) return null;
  let stand;
  try { stand = JSON.parse(roh); } catch { return null; }
  if (!istObjekt(stand) || !istObjekt(stand.settings) || !Array.isArray(stand.invoices)) return null;
  return stand;
}

/** Entwurf ohne Kunde und ohne Positionen: legt die App beim ersten Start von selbst an. */
export function istLeererEntwurf(inv) {
  if (!istObjekt(inv) || inv.status === 'erstellt') return false;
  if (gefuellt(inv.customer?.name)) return false;
  const posten = Array.isArray(inv.items) ? inv.items : [];
  return posten.every((it) => !gefuellt(it?.description) && !gefuellt(it?.unitPrice));
}

/**
 * Was liegt im Speicherstand?
 * @returns {{ rechnungen: number, erstellt: number, entwuerfe: number, kunden: number, firma: boolean }}
 */
export function zaehle(stand) {
  const leer = { rechnungen: 0, erstellt: 0, entwuerfe: 0, kunden: 0, firma: false };
  if (!stand) return leer;
  const echte = stand.invoices.filter((inv) => istObjekt(inv) && !istLeererEntwurf(inv));
  const erstellt = echte.filter((inv) => inv.status === 'erstellt').length;
  const kunden = Array.isArray(stand.customers) ? stand.customers.filter((k) => istObjekt(k) && gefuellt(k.name)).length : 0;
  return {
    rechnungen: echte.length,
    erstellt,
    entwuerfe: echte.length - erstellt,
    kunden,
    firma: gefuellt(stand.settings.company?.name),
  };
}

/** Lohnt sich eine Sicherung? Ja, sobald Rechnungen, Kunden oder Firmendaten da sind. */
export function hatDaten(stand) {
  const z = zaehle(stand);
  return z.rechnungen > 0 || z.kunden > 0 || z.firma;
}

/** Kurzer Satz für die Seite, z. B. „3 Rechnungen (2 abgeschlossen, 1 Entwurf) und 4 Kunden“. */
export function beschreibe(z) {
  const teile = [];
  if (z.rechnungen) {
    const art = [];
    if (z.erstellt) art.push(`${z.erstellt} abgeschlossen`);
    if (z.entwuerfe) art.push(`${z.entwuerfe} ${z.entwuerfe === 1 ? 'Entwurf' : 'Entwürfe'}`);
    teile.push(`${z.rechnungen} ${z.rechnungen === 1 ? 'Rechnung' : 'Rechnungen'} (${art.join(', ')})`);
  }
  if (z.kunden) teile.push(`${z.kunden} ${z.kunden === 1 ? 'Kunde' : 'Kunden'}`);
  if (!teile.length) return z.firma ? 'deine Firmendaten' : '';
  const satz = teile.join(' und ');
  return z.firma ? `${satz} sowie deine Firmendaten` : satz;
}

/** Bytes als Base64 (wie toBase64 in web/js/export.js). */
export function zuBase64(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Sicherung im Format der Gratis-App (web/js/export.js exportBackup):
 * { app: 'rechnungs-generator', format: 1, exportedAt, store, originals: [{ ..., pdf: base64 }] }
 * @param {object} stand Speicherstand (leseStand)
 * @param {object[]} [originale] Einträge aus der IndexedDB „rechnungen-originale“
 * @param {Date} [jetzt]
 */
export function baueSicherung(stand, originale = [], jetzt = new Date()) {
  return {
    app: 'rechnungs-generator',
    format: 1,
    exportedAt: jetzt.toISOString(),
    store: stand,
    originals: (Array.isArray(originale) ? originale : [])
      .filter(istObjekt)
      .map((o) => ({ ...o, pdf: o.pdf ? zuBase64(o.pdf) : null })),
  };
}

const tag = (jetzt) => jetzt.toISOString().slice(0, 10);

/**
 * Die Dateien zum Herunterladen. Passt alles unter die Grenze: eine Datei wie in der App.
 * Sonst zwei: die Sicherung fürs Konto ohne PDF-Originale (die liest das Konto ohnehin nicht ein)
 * und die vollständige Sicherung samt Originalen zum Aufbewahren.
 * @returns {{ name: string, text: string, art: 'sicherung'|'konto'|'originale' }[]}
 */
export function sicherungsDateien(sicherung, { jetzt = new Date(), grenze = SICHERUNG_GRENZE } = {}) {
  const voll = JSON.stringify(sicherung);
  const name = `rechnungen-sicherung-${tag(jetzt)}.json`;
  if (!sicherung.originals?.length || bytes(voll) <= grenze) return [{ name, text: voll, art: 'sicherung' }];
  return [
    { name, text: JSON.stringify({ ...sicherung, originals: [] }), art: 'konto' },
    { name: `rechnungen-originale-${tag(jetzt)}.json`, text: voll, art: 'originale' },
  ];
}

const bytes = (text) => new TextEncoder().encode(text).length;

/**
 * Prüft und vereinheitlicht die Adresse der Konto-App: https (http nur für localhost),
 * ohne Zugangsdaten, Suche und Anker, ohne Schrägstrich am Ende. Wirft bei Unsinn.
 * @param {string} roh z. B. 'https://app.saldwell.com'
 */
export function pruefeAppUrl(roh) {
  const text = String(roh ?? '').trim();
  if (!text) throw new Error('APP_URL fehlt.');
  let url;
  try { url = new URL(text); } catch { throw new Error(`APP_URL ist keine gültige Adresse: ${roh}`); }
  const lokal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && lokal)) throw new Error('APP_URL muss mit https:// beginnen.');
  if (url.username || url.password) throw new Error('APP_URL darf keine Zugangsdaten enthalten.');
  if (url.search || url.hash) throw new Error('APP_URL darf keine Suche und keinen Anker enthalten.');
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/** Sprachen der Konto-App. */
export const SPRACHEN = Object.freeze(['de', 'en', 'tr']);

/**
 * Sprache für die Links in die Konto-App: ?lang= dieser Seite, sonst die Sprache des Browsers, sonst de.
 * @param {string} [suche] location.search
 * @param {string} [browser] navigator.language
 */
export function spracheAus(suche = '', browser = '') {
  let wunsch = '';
  try { wunsch = String(new URLSearchParams(String(suche ?? '')).get('lang') ?? '').slice(0, 2).toLowerCase(); } catch { /* egal */ }
  if (SPRACHEN.includes(wunsch)) return wunsch;
  const b = String(browser ?? '').slice(0, 2).toLowerCase();
  return SPRACHEN.includes(b) ? b : 'de';
}

/** Herkunft für die Konto-App (Vertrag mit der Website): ?lang=<sprache>&von=umzug. */
const herkunft = (sprache) => `?lang=${SPRACHEN.includes(sprache) ? sprache : 'de'}&von=umzug`;

/** Ziele in der Konto-App. */
export const registrierenUrl = (appUrl, sprache = 'de') => `${pruefeAppUrl(appUrl)}/konto/registrieren.html${herkunft(sprache)}`;
export const anmeldenUrl = (appUrl, sprache = 'de') => `${pruefeAppUrl(appUrl)}/konto/anmelden.html${herkunft(sprache)}`;

// ---------- Übergabe an das Konto (ohne Datei) ----------
// Einstellungen > Daten mitbringen im Konto öffnet diese Seite mit ?an=konto als Fenster (window.open).
// Ablauf (postMessage, nur zwischen dieser Seite und genau der Konto-App aus APP_URL):
//   Seite → Konto  { typ: bereit } oder { typ: leer }   (Ziel-Origin = Origin von APP_URL)
//   Konto → Seite  { typ: anfrage }                      (geprüft: Origin = APP_URL, Absender = window.opener)
//   Seite → Konto  { typ: sicherung, sicherung }         erst nach Klick auf „Übergeben“
//   Konto → Seite  { typ: erhalten }
// Gleiche Typen in konto/js/umzug-empfang-logik.js (tests/umzug.test.js gleicht beide ab).
export const NACHRICHT = Object.freeze({
  bereit: 'saldwell-umzug-bereit',
  leer: 'saldwell-umzug-leer',
  anfrage: 'saldwell-umzug-anfrage',
  sicherung: 'saldwell-umzug-sicherung',
  erhalten: 'saldwell-umzug-erhalten',
});

/** Wurde diese Seite vom Konto zum Übergeben geöffnet (?an=konto)? */
export function istKontoModus(suche = '') {
  try { return new URLSearchParams(String(suche ?? '')).get('an') === 'konto'; } catch { return false; }
}

/** Origin der Konto-App (Ziel und erlaubter Absender aller Nachrichten). Wirft bei falscher APP_URL. */
export const appOrigin = (appUrl) => new URL(pruefeAppUrl(appUrl)).origin;

/**
 * Ist das eine Anfrage genau der Konto-App, die diese Seite geöffnet hat?
 * @param {{ origin: string, source: unknown, data: unknown }} ereignis MessageEvent
 * @param {{ origin: string, opener: unknown }} erwartet
 */
export function istKontoAnfrage(ereignis, { origin, opener }) {
  if (!ereignis || !opener || ereignis.source !== opener) return false;
  if (typeof origin !== 'string' || ereignis.origin !== origin) return false;
  return istObjekt(ereignis.data) && ereignis.data.typ === NACHRICHT.anfrage;
}

/**
 * Sicherung für die Übergabe: ohne PDF-Originale (das Konto liest sie ohnehin nicht ein, und so bleibt die
 * Nachricht klein). Wer die Originale aufbewahren will, lädt die Sicherung zusätzlich herunter.
 */
export function uebergabeSicherung(stand, jetzt = new Date()) {
  return { ...baueSicherung(stand, [], jetzt), originals: [] };
}

/** Merker lesen: { gesichertAm: ISO } oder null. */
export function leseMerker(storage) {
  try {
    const m = JSON.parse(storage?.getItem(UMZUG_KEY) ?? 'null');
    return istObjekt(m) && typeof m.gesichertAm === 'string' ? m : null;
  } catch {
    return null;
  }
}

/** Merker schreiben; scheitert still (z. B. voller Speicher). */
export function merkeGesichert(storage, jetzt = new Date()) {
  try { storage?.setItem(UMZUG_KEY, JSON.stringify({ gesichertAm: jetzt.toISOString() })); return true; } catch { return false; }
}

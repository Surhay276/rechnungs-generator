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

// Wörter für beschreibe(): [Einzahl, Mehrzahl]
const WORTE = {
  de: { erstellt: 'abgeschlossen', entwurf: ['Entwurf', 'Entwürfe'], rechnung: ['Rechnung', 'Rechnungen'], kunde: ['Kunde', 'Kunden'], und: ' und ', firma: 'Ihre Firmendaten', sowie: ' sowie Ihre Firmendaten' },
  en: { erstellt: 'finalised', entwurf: ['draft', 'drafts'], rechnung: ['invoice', 'invoices'], kunde: ['customer', 'customers'], und: ' and ', firma: 'your business details', sowie: ' as well as your business details' },
  tr: { erstellt: 'tamamlanmış', entwurf: ['taslak', 'taslak'], rechnung: ['fatura', 'fatura'], kunde: ['müşteri', 'müşteri'], und: ' ve ', firma: 'firma bilgileriniz', sowie: ' ile firma bilgileriniz' },
};

/** Kurzer Satz für die Seite, z. B. „3 Rechnungen (2 abgeschlossen, 1 Entwurf) und 4 Kunden“. */
export function beschreibe(z, sprache = 'de') {
  const w = WORTE[sprache] || WORTE.de;
  const zahl = (n, [eins, viele]) => `${n} ${n === 1 ? eins : viele}`;
  const teile = [];
  if (z.rechnungen) {
    const art = [];
    if (z.erstellt) art.push(`${z.erstellt} ${w.erstellt}`);
    if (z.entwuerfe) art.push(zahl(z.entwuerfe, w.entwurf));
    teile.push(`${zahl(z.rechnungen, w.rechnung)} (${art.join(', ')})`);
  }
  if (z.kunden) teile.push(zahl(z.kunden, w.kunde));
  if (!teile.length) return z.firma ? w.firma : '';
  const satz = teile.join(w.und);
  return z.firma ? `${satz}${w.sowie}` : satz;
}

/** Sprachen der Seite. */
export const SPRACHEN = ['de', 'en', 'tr'];
/** Von der alten Gratis-App gemerkte Sprache (app/js/lang.js, de oder en). */
export const SPRACH_KEY = 'saldwell:app-lang';

/**
 * Sprache der Umzugsseite: 1. ?lang= in der Adresse, 2. in der alten App gemerkte Sprache,
 * 3. Browser auf Türkisch, 4. Domain: saldwell.de Deutsch, saldwell.com Englisch, sonst Deutsch.
 * sofort.js enthält dieselbe Regel als klassisches Skript (der Test gleicht beide ab).
 */
export function waehleSprache({ suche = '', gemerkt = '', host = '', browser = '' } = {}) {
  let q = null;
  try { q = new URLSearchParams(String(suche)).get('lang'); } catch { q = null; }
  if (SPRACHEN.includes(q)) return q;
  if (SPRACHEN.includes(gemerkt)) return gemerkt;
  if (/^tr(-|$)/i.test(String(browser))) return 'tr';
  if (/(^|\.)saldwell\.de$/i.test(String(host))) return 'de';
  if (/(^|\.)saldwell\.com$/i.test(String(host))) return 'en';
  return 'de';
}

/** Adresse in die Konto-App mit Sprache und Herkunft, z. B. ?lang=en&von=umzug. */
export const mitHerkunft = (ziel, sprache, von) => `${ziel}?lang=${encodeURIComponent(sprache)}&von=${encodeURIComponent(von)}`;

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

/** Ziele in der Konto-App. */
export const registrierenUrl = (appUrl) => `${pruefeAppUrl(appUrl)}/konto/registrieren.html`;
export const anmeldenUrl = (appUrl) => `${pruefeAppUrl(appUrl)}/konto/anmelden.html`;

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

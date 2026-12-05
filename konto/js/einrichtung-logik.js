// Reine Logik der Einrichtung (konto/willkommen.html), ohne DOM und ohne fetch.
// Läuft im Browser (willkommen.js) und in Node (server/test/einrichtung-unit.test.js).
// Speicher (localStorage) wird als Parameter übergeben, damit die Tests ihn ersetzen können.
import { STORE_KEY, istLeererEntwurf } from './sync-logik.js';
import { leseStore, leseGemerkt } from './cloud-upload.js';
import { angezeigteSteuerkennung, wendeSteuerkennungAn, mindestangabenVollstaendig, teileSteuerkennung as teileSteuerkennungIntern } from '../../shared/firma-minimum.js';
import { TARIFE, NAECHSTER, aboUrl, sichereUpgradeUrl } from './tarife.js';

// Steuernummer oder USt-IdNr. in einem Feld: gleiche Regeln wie im Gast-Onboarding der App
export { teileSteuerkennung, angezeigteSteuerkennung, wendeSteuerkennungAn } from '../../shared/firma-minimum.js';

/** Wahl "Daten aus diesem Browser übernehmen": 'ja' oder 'nein' (liest auch die Cloud-Brücke). */
export const UEBERNAHME_KEY = 'saldwell:cloud:uebernahme';
/** Bei "Neu starten" legen wir den Gaststand hier ab (wird nie hochgeladen, geht nicht verloren). */
export const ABGELEGT_KEY = 'saldwell:gast:abgelegt';

export const ZAHLUNGSZIELE = Object.freeze([0, 14, 30]);

// Grundeinstellungen wie in der Gratis-App (web/js/store.js emptySettings). Design und Nummernkreis
// ergänzt die App selbst (normalize), deshalb fehlen sie hier.
const BASIS = Object.freeze({
  company: Object.freeze({
    name: '', contact: '', street: '', zip: '', city: '', country: 'DE', taxId: '', vatId: '', email: '', phone: '',
    iban: '', bic: '', bank: '', logo: '', legalForm: '', registerCourt: '', registerNumber: '', officers: '',
  }),
  kleinunternehmer: false,
  zugferd: true,
  defaults: Object.freeze({
    intro: 'Sehr geehrte Damen und Herren,\nhiermit stelle ich Ihnen folgende Leistungen in Rechnung:',
    note: 'Vielen Dank für Ihren Auftrag.\n\nMit freundlichen Grüßen',
    paymentDays: 14,
  }),
});

const istObjekt = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = (x) => (typeof x === 'string' ? x.trim() : '');

/** Einstellungen mit allen Feldern, die die Einrichtung braucht (Eingabe bleibt unverändert). */
export function vollstaendig(settings) {
  const s = istObjekt(settings) ? structuredClone(settings) : {};
  s.company = { ...BASIS.company, ...(istObjekt(s.company) ? s.company : {}) };
  s.defaults = { ...BASIS.defaults, ...(istObjekt(s.defaults) ? s.defaults : {}) };
  s.kleinunternehmer = s.kleinunternehmer === true;
  s.zugferd ??= BASIS.zugferd;
  return s;
}

// ---------- Formular "Deine Firma" ----------

/**
 * Übernimmt die Eingaben in die Einstellungen (neues Objekt).
 * @param {object} settings bisherige Einstellungen
 * @param {{ name, street, zip, city, steuer, kleinunternehmer }} f
 */
export function mitFirma(settings, f) {
  const s = vollstaendig(settings);
  s.company = wendeSteuerkennungAn(
    { ...s.company, name: text(f.name), street: text(f.street), zip: text(f.zip), city: text(f.city) },
    f.steuer,
  );
  s.kleinunternehmer = f.kleinunternehmer === true;
  return s;
}

/** Werte für das Formular aus Einstellungen. */
export function firmaFelder(settings) {
  const c = vollstaendig(settings).company;
  return {
    name: c.name, street: c.street, zip: c.zip, city: c.city,
    steuer: angezeigteSteuerkennung(c).wert,
    kleinunternehmer: istObjekt(settings) && settings.kleinunternehmer === true,
  };
}

// ---------- Formular "Bezahlt werden" ----------

export const ibanKompakt = (eingabe) => text(eingabe).replace(/\s+/g, '').toUpperCase();

/** IBAN in Vierergruppen zum Anzeigen. */
export const ibanLesbar = (eingabe) => ibanKompakt(eingabe).replace(/(.{4})(?=.)/g, '$1 ');

export function mitBezahlung(settings, { iban, paymentDays }) {
  const s = vollstaendig(settings);
  s.company.iban = ibanKompakt(iban);
  if (ZAHLUNGSZIELE.includes(paymentDays)) s.defaults.paymentDays = paymentDays;
  return s;
}

// ---------- Daten aus diesem Browser (Gratis-App) ----------

/**
 * Was liegt im Speicher der Gratis-App? Leere Entwürfe und Kunden ohne Namen zählen nicht.
 * @returns {{ rechnungen: number, kunden: number, firma: boolean, leer: boolean }}
 */
export function zaehleGastDaten(storage) {
  const s = leseStore(storage).store;
  if (!s) return { rechnungen: 0, kunden: 0, firma: false, leer: true };
  const rechnungen = s.invoices.filter((i) => istObjekt(i) && !istLeererEntwurf(i)).length;
  const kunden = (Array.isArray(s.customers) ? s.customers : []).filter((k) => text(k?.name)).length;
  const firma = Boolean(text(s.settings.company?.name));
  return { rechnungen, kunden, firma, leer: !rechnungen && !kunden && !firma };
}

/** Einstellungen aus der Gratis-App (zum Vorbelegen), sonst null. */
export function gastEinstellungen(storage) {
  return leseStore(storage).store?.settings ?? null;
}

/** Hat die Cloud-Brücke diese Person in diesem Browser schon abgeglichen? Dann ist nichts mehr zu fragen. */
export function schonAbgeglichen(storage, userId) {
  const z = leseGemerkt(storage, userId);
  return Object.keys(z.rechnungen).length > 0 || Object.keys(z.kunden).length > 0 || z.einstellungen !== null;
}

/** Ist die Frage nach der Übernahme zu stellen? Nur mit Daten, ohne frühere Wahl, ohne früheren Abgleich. */
export function uebernahmeFragen(storage, userId) {
  if (gespeicherteWahl(storage)) return false;
  if (schonAbgeglichen(storage, userId)) return false;
  return !zaehleGastDaten(storage).leer;
}

export function gespeicherteWahl(storage) {
  try {
    const w = storage.getItem(UEBERNAHME_KEY);
    return w === 'ja' || w === 'nein' ? w : null;
  } catch {
    return null;
  }
}

/**
 * Merkt die Wahl. Bei 'nein' wird der Gaststand vorher beiseitegelegt (ABGELEGT_KEY):
 * Die Gratis-App startet dann leer, die Cloud-Brücke lädt nur das Konto und findet nichts
 * Altes zum Hochladen. Das ist einfacher und sicherer als eine Sonderregel in der Brücke.
 * @returns {boolean} false, wenn der Speicher nicht mitgespielt hat (dann nichts geändert)
 */
export function merkeWahl(storage, wahl) {
  if (wahl !== 'ja' && wahl !== 'nein') return false;
  try {
    if (wahl === 'nein') {
      const alt = storage.getItem(STORE_KEY);
      if (alt !== null) {
        // erst entfernen, dann kopieren: sonst läge der Stand kurz doppelt im Speicher (Kontingent)
        storage.removeItem(STORE_KEY);
        try {
          storage.setItem(ABGELEGT_KEY, alt);
        } catch {
          storage.setItem(STORE_KEY, alt);
          return false;
        }
      }
    }
    storage.setItem(UEBERNAHME_KEY, wahl);
    return true;
  } catch {
    return false;
  }
}

/**
 * Nach dem Speichern in der Cloud: dieselben Einstellungen auch in den Speicher der Gratis-App,
 * damit die Cloud-Brücke beim nächsten Öffnen keinen Unterschied sieht und nichts Altes zurückschreibt.
 * Nur, wenn es dort einen Stand gibt.
 */
export function einstellungenInGast(storage, settings) {
  const s = leseStore(storage).store;
  if (!s || !istObjekt(settings)) return false;
  s.settings = structuredClone(settings);
  try {
    storage.setItem(STORE_KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

// ---------- Ablauf ----------

/**
 * Schritte der Seite in ihrer Reihenfolge: Übernahme (nur wenn es etwas zu übernehmen gibt), Steuer
 * (Kleinunternehmer oder mit Umsatzsteuer), Firma, Bezahlung. Steuer und Firma gehören zusammen: erst die Wahl,
 * dann das passende Steuerfeld. Mit settings fallen erledigte Schritte weg: vollständige Firmendaten fragen
 * wir nicht noch einmal, eine eingetragene IBAN auch nicht. Ein ausdrücklich angesprungener Schritt
 * (ziel, z. B. #schritt=firma aus den Einstellungen) bleibt immer, die Steuerfrage davor dann auch.
 * @param {{ mitUebernahme: boolean, settings?: object|null, ziel?: string|null }} p
 */
export function ablauf({ mitUebernahme, settings, ziel = null }) {
  const pruefen = settings !== undefined;
  const firmaFertig = pruefen && mindestangabenVollstaendig(vollstaendig(settings));
  const bankFertig = pruefen && text(settings?.company?.iban) !== '';
  const mitFirmaSchritt = !firmaFertig || ziel === 'firma' || ziel === 'steuer';
  return [
    ...(mitUebernahme ? ['uebernahme'] : []),
    ...(mitFirmaSchritt ? ['steuer', 'firma'] : []),
    ...(!bankFertig || ziel === 'bezahlung' ? ['bezahlung'] : []),
  ];
}

/** Bekannte Schritte für #schritt=… */
export const SCHRITTE = Object.freeze(['uebernahme', 'steuer', 'firma', 'bezahlung']);

/**
 * Steuerstatus zum Vorbelegen: 'klein' oder 'mit', null wenn noch nie gewählt.
 * Als gewählt gilt er, sobald die Firma einen Namen hat (dann wurde er in der App oder hier gespeichert).
 */
export function steuerWahl(settings) {
  if (!istObjekt(settings)) return null;
  if (settings.kleinunternehmer === true) return 'klein';
  return text(settings.company?.name) ? 'mit' : null;
}

/** Nur der Steuerstatus geändert (neues Objekt). */
export function mitSteuerWahl(settings, wahl) {
  const s = vollstaendig(settings);
  s.kleinunternehmer = wahl === 'klein';
  return s;
}

/**
 * Inhalt der Live-Vorschau (Rechnungskopf) aus den Eingaben. Leere Felder zeigen ihren Platzhalter.
 * @param {{ name?: string, street?: string, zip?: string, city?: string, steuer?: string, iban?: string }} e
 * @param {{ klein?: boolean }} [o]
 * @returns {{ name: { text: string, leer: boolean }, strasse: {...}, ort: {...}, steuer: {...}, bank: {...}, initial: string, ust: string }}
 */
export function vorschauDaten(e = {}, { klein = false } = {}) {
  const feld = (wert, platzhalter) => (text(wert) ? { text: text(wert), leer: false } : { text: platzhalter, leer: true });
  const ort = [text(e.zip), text(e.city)].filter(Boolean).join(' ');
  const kennung = teileSteuerkennungIntern(e.steuer);
  const steuerText = kennung.feld === 'vatId' ? `USt-IdNr.: ${kennung.wert}` : kennung.feld ? `Steuernummer: ${kennung.wert}` : '';
  const iban = ibanLesbar(e.iban);
  return {
    name: feld(e.name, 'Deine Firma'),
    strasse: feld(e.street, 'Straße und Hausnummer'),
    ort: feld(ort, 'PLZ Ort'),
    steuer: feld(steuerText, 'Steuernummer'),
    bank: feld(iban ? `IBAN ${iban}` : '', 'IBAN'),
    initial: ([...text(e.name)][0] ?? 'S').toUpperCase(),
    ust: klein ? 'Kein Ausweis der Umsatzsteuer, § 19 UStG.' : 'zzgl. 19 % USt.',
  };
}

/** Schritt aus dem Fragment (#schritt=firma). Nur bekannte Schritte, sonst null. */
export function schrittAusHash(hash, schritte) {
  const roh = String(hash ?? '').replace(/^#/, '');
  const wert = new URLSearchParams(roh).get('schritt');
  return wert && schritte.includes(wert) ? wert : null;
}

/** Zähltext "Schritt 1 von 3". */
export const schrittText = (index, anzahl) => `Schritt ${index + 1} von ${anzahl}`;

/** "Wir haben 3 Rechnungen, 2 Kunden und deine Firmendaten in diesem Browser gefunden." */
export function fundText({ rechnungen, kunden, firma }) {
  const teile = [];
  if (rechnungen) teile.push(rechnungen === 1 ? '1 Rechnung' : `${rechnungen} Rechnungen`);
  if (kunden) teile.push(kunden === 1 ? '1 Kunden' : `${kunden} Kunden`);
  if (firma) teile.push('deine Firmendaten');
  if (!teile.length) return '';
  const liste = teile.length === 1 ? teile[0] : `${teile.slice(0, -1).join(', ')} und ${teile.at(-1)}`;
  return `Wir haben ${liste} in diesem Browser gefunden.`;
}

// ---------- Übernahme: Ergebnis und alte Browser-Daten ----------

const anzahlText = (n, eins, viele) => (n === 1 ? `1 ${eins}` : `${n} ${viele}`);
const aufzaehlung = (teile) => (teile.length === 1 ? teile[0] : `${teile.slice(0, -1).join(', ')} und ${teile.at(-1)}`);

/**
 * "3 Rechnungen, 2 Kunden und deine Firmendaten übernommen" (Ergebnis von uebernimmGastDaten).
 * Die Firmendaten stehen nur dabei, wenn sie wirklich ins Konto gegangen sind.
 */
export function uebernahmeText({ rechnungen = 0, kunden = 0, einstellungen = false, schonDa = 0 } = {}) {
  const teile = [];
  if (rechnungen) teile.push(anzahlText(rechnungen, 'Rechnung', 'Rechnungen'));
  if (kunden) teile.push(anzahlText(kunden, 'Kunde', 'Kunden'));
  if (teile.length && einstellungen) teile.push('deine Firmendaten');
  if (teile.length) return `${aufzaehlung(teile)} übernommen`;
  if (einstellungen) return 'Deine Firmendaten übernommen';
  if (schonDa) return 'Deine Daten sind schon in deinem Konto';
  return 'Nichts Neues zu übernehmen';
}

/**
 * Ruhiger Hinweis, wenn etwas im Browser geblieben ist (Grenze erreicht oder Verbindung weg).
 * @returns {{ text: string, link: { href: string, text: string }|null }|null}
 */
export function uebernahmeHinweis({ imBrowser = { rechnungen: 0, kunden: 0 }, grenze = null, unterbrochen = false } = {}) {
  const r = imBrowser.rechnungen ?? 0;
  const k = imBrowser.kunden ?? 0;
  if (!r && !k) return null;
  const rest = aufzaehlung([...(r ? [anzahlText(r, 'Rechnung', 'Rechnungen')] : []), ...(k ? [anzahlText(k, 'Kunde', 'Kunden')] : [])]);
  const bleibt = r + k === 1 ? 'bleibt' : 'bleiben';
  if (unterbrochen) {
    return { text: `${rest} ${bleibt} vorerst in deinem Browser und ${r + k === 1 ? 'kommt' : 'kommen'} beim nächsten Öffnen des Editors in dein Konto.`, link: null };
  }
  if (grenze && (grenze.code === 'free_limit' || grenze.code === 'plan_limit') && r) {
    const plan = TARIFE[grenze.plan] ? grenze.plan : 'free';
    const zahl = Number.isInteger(grenze.grenze) ? grenze.grenze : TARIFE[plan].grenze;
    const naechster = NAECHSTER[plan];
    const anfang = `Du hast diesen Monat ${zahl} Rechnungen in der Cloud erstellt. ${rest} ${bleibt} sicher in deinem Browser.`;
    if (!naechster) return { text: `${anfang} Wenn du mehr brauchst, schreib uns an kontakt@saldwell.com.`, link: null };
    const n = TARIFE[naechster];
    return {
      text: `${anfang} Mit ${n.name} speicherst du bis zu ${n.grenze} Rechnungen im Monat in der Cloud.`,
      link: { href: sichereUpgradeUrl(grenze.upgradeUrl, aboUrl(naechster)), text: `${n.name} ansehen` },
    };
  }
  if (grenze?.code === 'draft_limit' && r) {
    const zahl = Number.isInteger(grenze.grenze) ? String(grenze.grenze) : 'sehr viele';
    return { text: `In der Cloud liegen schon ${zahl} offene Entwürfe. ${rest} ${bleibt} sicher in deinem Browser.`, link: null };
  }
  return { text: `${rest} ${bleibt} sicher in deinem Browser.`, link: null };
}

/** Gibt es einen bei "Neu starten" beiseitegelegten Gaststand? */
export function hatAbgelegt(storage) {
  try {
    const s = JSON.parse(storage.getItem(ABGELEGT_KEY));
    return istObjekt(s) && Array.isArray(s.invoices);
  } catch {
    return false;
  }
}

/**
 * Holt den beiseitegelegten Gaststand zurück in die Gratis-App und merkt die Wahl 'ja'.
 * Nur, wenn die App inzwischen keine eigenen Daten hat (sonst würde nichts überschrieben).
 * @returns {boolean} true, wenn zurückgeholt
 */
export function holeAbgelegtZurueck(storage) {
  if (!hatAbgelegt(storage) || !zaehleGastDaten(storage).leer) return false;
  try {
    const alt = storage.getItem(ABGELEGT_KEY);
    const vorher = storage.getItem(STORE_KEY);
    // erst entfernen, dann schreiben (Kontingent), bei Fehler alles wie vorher
    storage.removeItem(ABGELEGT_KEY);
    try {
      storage.setItem(STORE_KEY, alt);
      storage.setItem(UEBERNAHME_KEY, 'ja');
    } catch {
      if (vorher === null) storage.removeItem(STORE_KEY); else storage.setItem(STORE_KEY, vorher);
      storage.setItem(ABGELEGT_KEY, alt);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// Reine Logik der Einrichtung (konto/willkommen.html), ohne DOM und ohne fetch.
// Läuft im Browser (willkommen.js) und in Node (server/test/einrichtung-unit.test.js).
// Speicher (localStorage) wird als Parameter übergeben, damit die Tests ihn ersetzen können.
import { STORE_KEY, CLOUD_KEY, ladeZustand, istLeererEntwurf } from './sync-logik.js';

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

// ---------- Steuernummer oder USt-IdNr. ----------

/**
 * Ein Feld für beides: zwei Buchstaben und dann Ziffern = USt-IdNr. (z. B. DE123456789),
 * sonst Steuernummer (z. B. 12/345/67890).
 * @returns {{ feld: 'vatId'|'taxId'|null, wert: string }}
 */
export function teileSteuerkennung(eingabe) {
  const t = text(eingabe);
  if (!t) return { feld: null, wert: '' };
  const kompakt = t.replace(/[\s.-]/g, '').toUpperCase();
  if (/^[A-Z]{2}\d/.test(kompakt)) return { feld: 'vatId', wert: kompakt };
  return { feld: 'taxId', wert: t };
}

/** Welche Kennung zeigt das eine Feld an? Steuernummer zuerst, sonst USt-IdNr. */
export function angezeigteSteuerkennung(company = {}) {
  if (text(company.taxId)) return { feld: 'taxId', wert: text(company.taxId) };
  if (text(company.vatId)) return { feld: 'vatId', wert: text(company.vatId) };
  return { feld: null, wert: '' };
}

/**
 * Setzt die Eingabe ins passende Feld. Das andere Feld bleibt, außer es war das angezeigte
 * (dann hat die Person die Kennung ersetzt, z. B. Steuernummer gegen USt-IdNr.).
 */
export function wendeSteuerkennungAn(company, eingabe) {
  const c = { ...company };
  const vorher = angezeigteSteuerkennung(company).feld;
  const { feld, wert } = teileSteuerkennung(eingabe);
  if (vorher) c[vorher] = '';
  if (feld) c[feld] = wert;
  return c;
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

function leseStore(storage) {
  try {
    const s = JSON.parse(storage.getItem(STORE_KEY));
    return istObjekt(s) && istObjekt(s.settings) && Array.isArray(s.invoices) ? s : null;
  } catch {
    return null;
  }
}

/**
 * Was liegt im Speicher der Gratis-App? Leere Entwürfe und Kunden ohne Namen zählen nicht.
 * @returns {{ rechnungen: number, kunden: number, firma: boolean, leer: boolean }}
 */
export function zaehleGastDaten(storage) {
  const s = leseStore(storage);
  if (!s) return { rechnungen: 0, kunden: 0, firma: false, leer: true };
  const rechnungen = s.invoices.filter((i) => istObjekt(i) && !istLeererEntwurf(i)).length;
  const kunden = (Array.isArray(s.customers) ? s.customers : []).filter((k) => text(k?.name)).length;
  const firma = Boolean(text(s.settings.company?.name));
  return { rechnungen, kunden, firma, leer: !rechnungen && !kunden && !firma };
}

/** Einstellungen aus der Gratis-App (zum Vorbelegen), sonst null. */
export function gastEinstellungen(storage) {
  return leseStore(storage)?.settings ?? null;
}

/** Hat die Cloud-Brücke diese Person in diesem Browser schon abgeglichen? Dann ist nichts mehr zu fragen. */
export function schonAbgeglichen(storage, userId) {
  let z;
  try { z = ladeZustand(storage.getItem(CLOUD_KEY), userId); } catch { return false; }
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
  const s = leseStore(storage);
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

/** Schritte der Seite in ihrer Reihenfolge (die Übernahme nur, wenn es etwas zu übernehmen gibt). */
export function ablauf({ mitUebernahme }) {
  return [...(mitUebernahme ? ['uebernahme'] : []), 'firma', 'bezahlung'];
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

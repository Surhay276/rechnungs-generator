/**
 * Mindestangaben zur eigenen Firma fürs Onboarding (Gast und Konto).
 *
 * Gefragt wird nur, was auf jeder Rechnung stehen muss (§ 14 Abs. 4 Nr. 1 und 2 UStG):
 * Name, Anschrift, Steuernummer oder USt-IdNr. Dazu die Frage Kleinunternehmer ja/nein (§ 19 UStG),
 * weil sie den Steuerausweis bestimmt. Alles andere (IBAN, Telefon, E-Mail, Logo) fragt die App erst,
 * wenn es gebraucht wird, z. B. beim Export einer E-Rechnung.
 *
 * Die Prüfung nutzt dieselbe Logik wie der Export (checkInvoice), damit es keine zweite Wahrheit gibt.
 */
import { checkInvoice, isError } from './validate.js?v=54';

/** Felder in der Reihenfolge, in der das Onboarding sie zeigt. */
export const MINDESTFELDER = Object.freeze([
  'company.name', 'company.street', 'company.zip', 'company.city', 'company.taxId', 'company.vatId',
]);

const LEERE_RECHNUNG = Object.freeze({ customer: {}, items: [] });

/**
 * Fehler in den Mindestangaben.
 * @param {object} settings Einstellungen wie im Store ({ company, kleinunternehmer, ... })
 * @returns {{ field: string, message: string }[]} leer, wenn alles passt
 */
export function fehlendeMindestangaben(settings = {}) {
  const issues = checkInvoice(LEERE_RECHNUNG, settings, { others: [] });
  const gesehen = new Set();
  return issues
    .filter((i) => isError(i) && MINDESTFELDER.includes(i.field))
    .filter((i) => (gesehen.has(i.field) ? false : gesehen.add(i.field)))
    .map(({ field, message }) => ({ field, message }));
}

/** true, wenn alle Mindestangaben gültig vorhanden sind. */
export const mindestangabenVollstaendig = (settings) => fehlendeMindestangaben(settings).length === 0;

/** true, wenn die Firma einen Namen hat (dann gilt sie als eingerichtet, z. B. für das Vorbelegen). */
export const hatFirmenname = (settings) => String(settings?.company?.name ?? '').trim() !== '';

// ---------- Steuernummer oder USt-IdNr. in einem Feld ----------

const STEUERFELD_KLEIN = Object.freeze({
  label: 'Steuernummer',
  platzhalter: '12/345/67890',
  hinweis: 'Steht auf dem Brief vom Finanzamt.',
  fehlt: 'Bitte deine Steuernummer angeben.',
});
const STEUERFELD_REGEL = Object.freeze({
  label: 'Steuernummer oder USt-IdNr.',
  platzhalter: '12/345/67890',
  hinweis: 'Eine von beiden reicht.',
  fehlt: 'Bitte Steuernummer oder USt-IdNr. angeben.',
});

/**
 * Texte des Steuerfelds je nach Steuerstatus, damit alle Oberflächen gleich sprechen.
 * Kleinunternehmer (§ 19 UStG) haben in aller Regel nur eine Steuernummer: Die USt-IdNr. wird dann nicht
 * beworben, eine eingegebene aber weiter akzeptiert (teileSteuerkennung). Pflicht bleibt eins von beiden
 * (§ 14 Abs. 4 Nr. 2 UStG).
 * @param {boolean} klein true bei Kleinunternehmer
 * @returns {Readonly<{ label: string, platzhalter: string, hinweis: string, fehlt: string }>}
 */
export const steuerfeldTexte = (klein) => (klein ? STEUERFELD_KLEIN : STEUERFELD_REGEL);

const text = (x) => String(x ?? '').trim();

/**
 * Ein Eingabefeld für beides: zwei Buchstaben und danach (nach weiteren Buchstaben) eine Ziffer gelten
 * als USt-IdNr. (z. B. DE123456789, ATU12345678), einheitlich groß und ohne Leerzeichen, Punkte, Bindestriche.
 * Alles andere ist eine Steuernummer (z. B. 12/345/67890) und bleibt, wie eingegeben.
 * @returns {{ feld: 'vatId'|'taxId'|null, wert: string }} feld null bei leerer Eingabe
 */
export function teileSteuerkennung(eingabe) {
  const roh = text(eingabe);
  if (!roh) return { feld: null, wert: '' };
  const kompakt = roh.replace(/[\s.-]/g, '').toUpperCase();
  if (/^[A-Z]{2}[A-Z0-9+*]*\d/.test(kompakt)) return { feld: 'vatId', wert: kompakt };
  return { feld: 'taxId', wert: roh };
}

/** Welche Kennung zeigt das eine Feld an? Die Steuernummer zuerst, sonst die USt-IdNr. */
export function angezeigteSteuerkennung(company = {}) {
  if (text(company?.taxId)) return { feld: 'taxId', wert: text(company.taxId) };
  if (text(company?.vatId)) return { feld: 'vatId', wert: text(company.vatId) };
  return { feld: null, wert: '' };
}

/**
 * Setzt die Eingabe ins passende Feld (neues Objekt). Das angezeigte Feld wird ersetzt: Wer die Steuernummer
 * gegen eine USt-IdNr. tauscht oder das Feld leert, löscht die Steuernummer. Das andere Feld bleibt.
 * @param {object} company bisherige Firmendaten
 * @param {string} eingabe Inhalt des Felds
 * @param {'taxId'|'vatId'|null} [angezeigt] Feld, das beim Öffnen im Eingabefeld stand
 */
export function wendeSteuerkennungAn(company, eingabe, angezeigt = angezeigteSteuerkennung(company).feld) {
  const c = { ...company };
  const { feld, wert } = teileSteuerkennung(eingabe);
  if (angezeigt) c[angezeigt] = '';
  if (feld) c[feld] = wert;
  return c;
}

/** Schlüssel der Firmendaten, die die kleinen Fenster (Willkommen, fehlende Angaben) ändern können. */
export const EINGABE_SCHLUESSEL = Object.freeze(['name', 'street', 'zip', 'city', 'taxId', 'vatId', 'email', 'phone', 'iban']);

/**
 * Firmendaten nach den Eingaben in einem kleinen Fenster (neues Objekt, Eingabe bleibt unverändert).
 * Textfelder werden getrimmt, „steuer“ geht über wendeSteuerkennungAn ins passende Feld.
 * @param {object} company bisherige Firmendaten
 * @param {{ name?: string, street?: string, zip?: string, city?: string, steuer?: string, email?: string, phone?: string, iban?: string }} eingaben
 * @param {'taxId'|'vatId'|null} angezeigt Feld, das beim Öffnen im Steuerfeld stand
 */
export function firmaAusEingaben(company = {}, eingaben = {}, angezeigt = null) {
  const next = { ...company };
  for (const key of ['name', 'street', 'zip', 'city', 'email', 'phone', 'iban']) if (key in eingaben) next[key] = text(eingaben[key]);
  return 'steuer' in eingaben ? wendeSteuerkennungAn(next, eingaben.steuer, angezeigt) : next;
}

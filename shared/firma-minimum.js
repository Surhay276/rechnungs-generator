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
import { checkInvoice, isError } from './validate.js?v=31';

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

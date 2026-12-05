/**
 * Startseite der Gratis-App: reine Berechnung ohne DOM (Kennzahlen, letzte Rechnungen, Statussatz).
 * Läuft im Browser und in Node (Tests). Geld immer in ganzen Cent.
 *
 * Wichtig: Lokal gibt es keinen Status „bezahlt“. „Fällig“ und „Überfällig“ leiten sich daher nur aus dem
 * Zahlungsziel abgeschlossener Rechnungen ab, die weder Stornorechnung sind noch storniert wurden.
 */
import { isLocked, settingsFor, invoiceTotals, dueDate, kindOf } from '../../shared/invoice.js?v=29';

const WAEHRUNG = 'EUR';

/** Hat ein Entwurf schon Inhalt (Kunde oder eine Leistung)? Leere Entwürfe zählen nicht. */
export function hatInhalt(inv) {
  if (!inv) return false;
  if (String(inv.customer?.name ?? '').trim()) return true;
  return (inv.items ?? []).some((i) => String(i.description ?? '').trim() || String(i.unitPrice ?? '').trim());
}

/** Summen oder null bei ungültigen Eingaben (wie store.totalsOf, aber ohne Speicherstand). */
function summen(inv, settings) {
  try { return invoiceTotals(inv, settingsFor(inv, settings)); } catch { return null; }
}

/** Nummern abgeschlossener Rechnungen, zu denen es eine abgeschlossene Stornorechnung gibt. */
function stornierteNummern(invoices) {
  return new Set(invoices.filter((o) => o.kind === 'storno' && isLocked(o) && o.reference?.number).map((o) => o.reference.number));
}

/**
 * Status für die Anzeige: entwurf | erstellt | storniert | ueberfaellig.
 * Stornorechnungen selbst gelten als „erstellt“ und werden nie überfällig.
 */
export function statusVon(inv, heute, storniert = stornierteNummern([inv])) {
  if (!isLocked(inv)) return 'entwurf';
  if (kindOf(inv).key === 'storno') return 'erstellt';
  if (storniert.has(inv.number)) return 'storniert';
  const faellig = dueDate(inv);
  return faellig && faellig < heute ? 'ueberfaellig' : 'erstellt';
}

export const STATUS_TEXT = Object.freeze({
  entwurf: 'Entwurf', erstellt: 'Erstellt', storniert: 'Storniert', ueberfaellig: 'Überfällig',
});

/**
 * Kennzahlen für die drei Kacheln.
 * - monat: abgeschlossene Rechnungen mit Rechnungsdatum im laufenden Monat (ohne Stornorechnungen und
 *   ohne stornierte Rechnungen), Summe = Rechnungsbetrag
 * - faellig / ueberfaellig: abgeschlossen, nicht storniert, Zahlungsziel noch nicht / schon überschritten,
 *   Summe = Zahlbetrag (nach Abschlägen)
 * Summen nur in Euro; Rechnungen in anderer Währung werden mitgezählt (anzahl), fließen aber nicht in die
 * Summe ein (andere), damit keine Beträge verschiedener Währungen addiert werden.
 * @param {object[]} invoices
 * @param {string} heute  ISO-Datum JJJJ-MM-TT
 * @param {object} [settings]  aktuelle Einstellungen (für Kleinunternehmer bei Entwürfen)
 */
export function kennzahlen(invoices, heute, settings = {}) {
  const leer = () => ({ anzahl: 0, summe: 0, andere: 0 });
  const result = { monat: leer(), faellig: leer(), ueberfaellig: leer(), entwuerfe: 0 };
  const storniert = stornierteNummern(invoices);
  const monat = heute.slice(0, 7);
  const add = (topf, cents, inv) => {
    topf.anzahl += 1;
    if ((inv.currency || WAEHRUNG) === WAEHRUNG) topf.summe += cents ?? 0;
    else topf.andere += 1;
  };
  for (const inv of invoices) {
    const status = statusVon(inv, heute, storniert);
    if (status === 'entwurf') { if (hatInhalt(inv)) result.entwuerfe += 1; continue; }
    if (status === 'storniert' || kindOf(inv).key === 'storno') continue;
    const t = summen(inv, settings);
    if (String(inv.date ?? '').slice(0, 7) === monat) add(result.monat, t?.total, inv);
    add(status === 'ueberfaellig' ? result.ueberfaellig : result.faellig, t?.payable, inv);
  }
  return result;
}

/**
 * Bis zu `max` zuletzt bearbeitete Rechnungen für die Liste (leere Entwürfe ausgelassen).
 * Zeile: { id, nummer, kunde, datum, betrag (Cent, bei Storno negativ) | null, waehrung, status, statusText }
 */
export function letzte(invoices, heute, settings = {}, max = 5) {
  const storniert = stornierteNummern(invoices);
  return invoices
    .filter((inv) => isLocked(inv) || hatInhalt(inv))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    .slice(0, max)
    .map((inv) => {
      const status = statusVon(inv, heute, storniert);
      const t = summen(inv, settings);
      const vorzeichen = kindOf(inv).key === 'storno' ? -1 : 1;
      return {
        id: inv.id,
        nummer: status === 'entwurf' ? 'Entwurf' : inv.number || 'Ohne Nummer',
        kunde: String(inv.customer?.name ?? '').trim() || 'Kein Kunde',
        datum: inv.date ?? '',
        betrag: t ? vorzeichen * t.total : null,
        waehrung: inv.currency || WAEHRUNG,
        status,
        statusText: STATUS_TEXT[status],
      };
    });
}

/** Noch nichts angefangen: nur leere Entwürfe vorhanden. */
export const istLeer = (invoices) => !invoices.some((inv) => isLocked(inv) || hatInhalt(inv));

const mehrzahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;

/** Ein Satz unter „Hallo“. */
export function statusSatz(zahlen, leer) {
  if (leer) return 'Schreib deine erste Rechnung in 5 Minuten.';
  const offen = zahlen.faellig.anzahl + zahlen.ueberfaellig.anzahl;
  if (offen) {
    const satz = `Du hast ${mehrzahl(offen, 'offene Rechnung', 'offene Rechnungen')}.`;
    if (!zahlen.ueberfaellig.anzahl) return satz;
    return `${satz} ${zahlen.ueberfaellig.anzahl === 1 ? 'Davon ist 1 überfällig.' : `Davon sind ${zahlen.ueberfaellig.anzahl} überfällig.`}`;
  }
  if (zahlen.entwuerfe) return `Du hast ${mehrzahl(zahlen.entwuerfe, 'Entwurf', 'Entwürfe')} in Arbeit.`;
  return 'Keine offenen Rechnungen. Schön.';
}

/**
 * Startseite der Gratis-App: reine Berechnung ohne DOM (Kennzahlen, letzte Rechnungen, Statussatz).
 * Läuft im Browser und in Node (Tests). Geld immer in ganzen Cent.
 *
 * Wichtig: Lokal gibt es keinen Status „bezahlt“. Die Startseite zeigt daher nur, was sicher feststeht:
 * erstellte Rechnungen je Monat und Jahr und die Zahl der Entwürfe. Nichts über Fälligkeit oder Verzug.
 */
import { isLocked, settingsFor, invoiceTotals, kindOf } from '../../shared/invoice.js?v=49';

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
 * Status für die Anzeige: entwurf | erstellt | storniert.
 * Stornorechnungen selbst gelten als „erstellt“.
 */
export function statusVon(inv, storniert = stornierteNummern([inv])) {
  if (!isLocked(inv)) return 'entwurf';
  if (kindOf(inv).key === 'storno') return 'erstellt';
  return storniert.has(inv.number) ? 'storniert' : 'erstellt';
}

export const STATUS_TEXT = Object.freeze({ entwurf: 'Entwurf', erstellt: 'Erstellt', storniert: 'Storniert' });

/**
 * Kennzahlen für die drei Kacheln.
 * - monat / jahr: abgeschlossene Rechnungen mit Rechnungsdatum im laufenden Monat bzw. Jahr
 *   (ohne Stornorechnungen und ohne stornierte Rechnungen), Summe = Rechnungsbetrag
 * - entwuerfe: Zahl der Entwürfe mit Inhalt
 * Summen nur in Euro; Rechnungen in anderer Währung werden mitgezählt (anzahl), fließen aber nicht in die
 * Summe ein (andere), damit keine Beträge verschiedener Währungen addiert werden.
 * @param {object[]} invoices
 * @param {string} heute  ISO-Datum JJJJ-MM-TT
 * @param {object} [settings]  aktuelle Einstellungen (für Kleinunternehmer bei Entwürfen)
 */
export function kennzahlen(invoices, heute, settings = {}) {
  const leer = () => ({ anzahl: 0, summe: 0, andere: 0 });
  const result = { monat: leer(), jahr: leer(), entwuerfe: 0 };
  const storniert = stornierteNummern(invoices);
  const monat = heute.slice(0, 7);
  const jahr = heute.slice(0, 4);
  const add = (topf, cents, inv) => {
    topf.anzahl += 1;
    if ((inv.currency || WAEHRUNG) === WAEHRUNG) topf.summe += cents ?? 0;
    else topf.andere += 1;
  };
  for (const inv of invoices) {
    const status = statusVon(inv, storniert);
    if (status === 'entwurf') { if (hatInhalt(inv)) result.entwuerfe += 1; continue; }
    if (status === 'storniert' || kindOf(inv).key === 'storno') continue;
    const datum = String(inv.date ?? '');
    if (datum.slice(0, 4) !== jahr) continue;
    const t = summen(inv, settings);
    add(result.jahr, t?.total, inv);
    if (datum.slice(0, 7) === monat) add(result.monat, t?.total, inv);
  }
  return result;
}

/**
 * Bis zu `max` zuletzt bearbeitete Rechnungen für die Liste (leere Entwürfe ausgelassen).
 * Zeile: { id, nummer, kunde, datum, betrag (Cent, bei Storno negativ) | null, waehrung, status, statusText }
 */
export function letzte(invoices, settings = {}, max = 5) {
  const storniert = stornierteNummern(invoices);
  return invoices
    .filter((inv) => isLocked(inv) || hatInhalt(inv))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    .slice(0, max)
    .map((inv) => {
      const status = statusVon(inv, storniert);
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

/** „1 Rechnung“ / „2 Rechnungen“ */
export const anzahlRechnungen = (n) => `${n} ${n === 1 ? 'Rechnung' : 'Rechnungen'}`;

/**
 * Ein Satz unter dem Gruß. Angemeldet ist das Konto schon eingerichtet: dann keine Aufforderung zur „ersten“ Rechnung.
 * @param {boolean} [angemeldet]
 */
export function statusSatz(zahlen, leer, angemeldet = false) {
  if (leer) return angemeldet ? 'Leg hier eine neue Rechnung an.' : 'Schreib deine erste Rechnung in 5 Minuten.';
  const n = zahlen.monat.anzahl;
  if (!n) return 'Diesen Monat noch keine Rechnung.';
  return `Diesen Monat hast du ${anzahlRechnungen(n)} erstellt.`;
}

/** Untertext der Entwürfe-Kachel. */
export const entwuerfeInfo = (n) => (n ? 'noch nicht fertig' : 'Alles erledigt');

// ---------- Direkte Wege (?neu=…) ----------
/** Erlaubte Werte für ?neu=: neue Rechnung, neues Angebot, neue Serie. */
export const NEU_WEGE = Object.freeze(['rechnung', 'angebot', 'serie']);

/**
 * Liest ?neu= aus der Adresse (z. B. location.search). Unbekannte Werte zählen nicht.
 * @returns {'rechnung'|'angebot'|'serie'|null}
 */
export function neuerWeg(suche) {
  let wert;
  try { wert = new URLSearchParams(String(suche ?? '')).get('neu'); } catch { return null; }
  const w = String(wert ?? '').trim().toLowerCase();
  return NEU_WEGE.includes(w) ? w : null;
}

/** Adresse ohne ?neu= (für history.replaceState); andere Parameter und der Anker bleiben. */
export function ohneNeu(pfad, suche, anker = '') {
  const p = new URLSearchParams(String(suche ?? ''));
  p.delete('neu');
  const rest = p.toString();
  return `${pfad}${rest ? `?${rest}` : ''}${anker ?? ''}`;
}

/**
 * Kann der offene Eintrag als frischer Entwurf dienen? Nur ein Entwurf ohne Inhalt.
 * So legt ?neu=rechnung nicht bei jedem Klick einen weiteren leeren Entwurf an.
 */
export function leererEntwurf(inv) {
  return Boolean(inv) && !isLocked(inv) && kindOf(inv).key === 'invoice' && !hatInhalt(inv);
}

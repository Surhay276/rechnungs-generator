/**
 * Startseite der Gratis-App: reine Berechnung ohne DOM (Kennzahlen, letzte Rechnungen, Statussatz).
 * Läuft im Browser und in Node (Tests). Geld immer in ganzen Cent.
 *
 * Wichtig: Lokal gibt es keinen Status „bezahlt“. Die Startseite zeigt daher nur, was sicher feststeht:
 * erstellte Rechnungen je Monat und Jahr und die Zahl der Entwürfe. Nichts über Fälligkeit oder Verzug.
 */
import { isLocked, settingsFor, invoiceTotals, kindOf } from '../../shared/invoice.js?v=50';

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

// ---------- Erste Schritte (Gast) ----------
/** Zeilen der Karte „Erste Schritte“ in fester Reihenfolge. */
export const ERSTE_SCHRITTE = Object.freeze({
  firma: 'Firma eintragen',
  rechnung: 'Erste Rechnung schreiben',
  pdf: 'Als PDF speichern',
});

/**
 * Stand der Karte „Erste Schritte“. Nur abgeleitet, nichts zusätzlich gespeichert.
 * Eine abgeschlossene Rechnung zählt auch als geschrieben. Die nächste offene Zeile ist die erste offene
 * in der Reihenfolge oben: Wer im Onboarding „Später“ wählt, sieht also „Firma eintragen“ als Nächstes.
 * Die Karte verschwindet mit der ersten fertigen Rechnung (dann ist auch das PDF erledigt).
 * @param {{ firma: boolean, rechnung: boolean, pdf: boolean }} erledigt
 * @returns {{ schritte: { key: string, label: string, erledigt: boolean, naechster: boolean }[], fertig: number, gesamt: number, sichtbar: boolean }}
 */
export function ersteSchritte({ firma = false, rechnung = false, pdf = false } = {}) {
  const stand = { firma: Boolean(firma), rechnung: Boolean(rechnung || pdf), pdf: Boolean(pdf) };
  const keys = Object.keys(ERSTE_SCHRITTE);
  const naechster = keys.find((k) => !stand[k]) ?? null;
  const schritte = keys.map((key) => ({ key, label: ERSTE_SCHRITTE[key], erledigt: stand[key], naechster: key === naechster }));
  const fertig = schritte.filter((s) => s.erledigt).length;
  return { schritte, fertig, gesamt: schritte.length, sichtbar: !stand.pdf };
}

/**
 * Erledigt-Stand aus dem Speicherstand der App.
 * @param {{ invoices?: object[] }} store
 * @param {{ firma: boolean, exportiert?: boolean }} extra  firma: Mindestangaben vollständig; exportiert: Merker „erster Export“
 */
export function ersteSchritteAus(store = {}, { firma = false, exportiert = false } = {}) {
  const invoices = store.invoices ?? [];
  const abgeschlossen = invoices.some((i) => isLocked(i));
  return ersteSchritte({
    firma,
    rechnung: abgeschlossen || invoices.some((i) => hatInhalt(i)),
    pdf: abgeschlossen || Boolean(exportiert),
  });
}

/** Zähler „1 von 3“. */
export const schritteZaehler = (fertig, gesamt) => `${fertig} von ${gesamt}`;

/** Satz unter dem Gruß, solange die Karte „Erste Schritte“ sichtbar ist. */
export function schritteSatz(offen) {
  if (offen >= 3) return 'Schreib deine erste Rechnung in 5 Minuten.';
  if (offen === 1) return 'Noch ein Schritt bis zur ersten Rechnung.';
  return `Noch ${offen} Schritte bis zur ersten Rechnung.`;
}

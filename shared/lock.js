/**
 * Festschreibung (GoBD): Eine ausgestellte Rechnung wird nicht mehr verändert.
 *
 * Beim Abschließen wird alles eingefroren, was von außen auf die Rechnung wirkt: Firmendaten,
 * Kleinunternehmer-Status, Design. Spätere Änderungen in den Einstellungen gelten nur für neue Rechnungen.
 * Korrekturen laufen über eine neue Rechnung (Kopie oder Stornorechnung) mit eigener Nummer.
 */
import { formatDate } from './dates.js?v=55';

/** Ist die Rechnung abgeschlossen (festgeschrieben)? */
export const isLocked = (inv) => inv?.status === 'erstellt';

/** Schließt eine Rechnung ab: Status + eingefrorene Kopie der Einstellungen. Gibt eine neue Rechnung zurück. */
export function finalizeInvoice(inv, current, { design = null, now = Date.now() } = {}) {
  if (isLocked(inv)) return inv;
  const settings = settingsFor(inv, current);
  const snapshot = structuredClone({ company: settings.company, kleinunternehmer: Boolean(settings.kleinunternehmer), design });
  return { ...structuredClone(inv), status: 'erstellt', lockedAt: now, snapshot };
}

/**
 * Einstellungen, mit denen eine Rechnung dargestellt/exportiert wird: eingefroren oder aktuell.
 * Ein Entwurf mit eigener Steuerbasis (`taxBasis`, z. B. eine Stornorechnung) behält den
 * Kleinunternehmer-Status der Originalrechnung, auch wenn er sich in den Einstellungen geändert hat.
 */
export function settingsFor(inv, current) {
  if (isLocked(inv) && inv.snapshot) return { ...current, ...inv.snapshot };
  if (typeof inv?.taxBasis?.kleinunternehmer === 'boolean') return { ...current, kleinunternehmer: inv.taxBasis.kleinunternehmer };
  return current;
}

/** Steuerbasis einer Rechnung (für Stornorechnungen): eingefroren, aus dem Entwurf oder unbekannt (null). */
function taxBasisOf(inv) {
  if (isLocked(inv) && inv.snapshot) return { kleinunternehmer: Boolean(inv.snapshot.kleinunternehmer) };
  if (typeof inv?.taxBasis?.kleinunternehmer === 'boolean') return { kleinunternehmer: inv.taxBasis.kleinunternehmer };
  return null;
}

/** Kopie als neuer Entwurf mit neuer Nummer: das Original bleibt unverändert. */
export function copyAsDraft(inv, { id, number, date }) {
  const { snapshot, lockedAt, ...rest } = structuredClone(inv);
  return { ...rest, id, number, date, status: 'entwurf', dueDate: inv.paymentDays === 'custom' ? '' : rest.dueDate, updatedAt: Date.now() };
}

/**
 * Stornorechnung zu einer abgeschlossenen Rechnung: gleiche Positionen, Verweis auf das Original (BT-25/26).
 * Für eine Teilkorrektur lassen sich die Positionen im Entwurf noch anpassen.
 */
export function createStorno(inv, { id, number, date }) {
  const { snapshot, lockedAt, prepayments, taxBasis: _, ...rest } = structuredClone(inv);
  // Die Stornorechnung folgt der Steuerbasis des Originals (§ 19 UStG ja/nein), nicht den heutigen Einstellungen
  const taxBasis = taxBasisOf(inv);
  return {
    ...rest,
    ...(taxBasis ? { taxBasis } : {}),
    id,
    number,
    date,
    kind: 'storno',
    status: 'entwurf',
    reference: { number: inv.number, date: inv.date },
    paymentDays: 0,
    dueDate: '',
    skonto: { ...(rest.skonto ?? {}), enabled: false },
    giroCode: false,
    intro: `Hiermit stornieren wir die Rechnung ${inv.number} vom ${formatDate(inv.date)} in voller Höhe.`,
    updatedAt: Date.now(),
  };
}

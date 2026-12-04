// Leitet aus dem Rechnungs- bzw. Kunden-Objekt der Gratis-App die Spalten zum
// Suchen, Sortieren und Zählen ab. Reine Funktionen, keine Datenbank.
// Geldbeträge kommen aus der geteilten Rechenlogik (Cent als ganze Zahl).
import { invoiceTotals } from '../../shared/calc.js';
import { settingsFor } from '../../shared/lock.js';
import { isValidIsoDate } from '../../shared/dates.js';

export const CLIENT_ID_MUSTER = /^[A-Za-z0-9_-]{1,64}$/;
export const STATUS = Object.freeze(['entwurf', 'erstellt']);

const istObjekt = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export { istObjekt };

/** Text kürzen; leer oder kein Text → null. */
function text(wert, max) {
  if (typeof wert !== 'string' && typeof wert !== 'number') return null;
  const s = String(wert).trim();
  return s ? [...s].slice(0, max).join('') : null;
}

/**
 * Bruttobetrag (Rechnungsbetrag inkl. Rundung) in Cent oder null, wenn die
 * Rechnung sich nicht berechnen lässt. Bei abgeschlossenen Rechnungen gelten
 * die eingefrorenen Einstellungen (snapshot).
 */
export function bruttoCent(data, firmenEinstellungen) {
  try {
    if (!Array.isArray(data?.items)) return null;
    const summen = invoiceTotals(data, settingsFor(data, istObjekt(firmenEinstellungen) ? firmenEinstellungen : {}));
    const betrag = summen.total;
    if (typeof betrag === 'bigint') return betrag;
    return Number.isSafeInteger(betrag) ? betrag : null;
  } catch {
    return null;
  }
}

/** Spalten der Tabelle invoices aus data. */
export function rechnungsSpalten(data, firmenEinstellungen) {
  const kind = typeof data.kind === 'string' && /^[a-z_-]{1,32}$/.test(data.kind) ? data.kind : 'invoice';
  const currency = typeof data.currency === 'string' && /^[A-Z]{3}$/.test(data.currency) ? data.currency : 'EUR';
  const brutto = bruttoCent(data, firmenEinstellungen);
  return {
    number: text(data.number, 64),
    status: data.status,
    kind,
    issue_date: typeof data.date === 'string' && isValidIsoDate(data.date) ? data.date : null,
    customer_name: text(data.customer?.name, 200),
    currency,
    total_gross_cents: brutto === null ? null : String(brutto),
  };
}

/** Spalten der Tabelle customers aus data. */
export function kundenSpalten(data) {
  const email = text(data.email, 254);
  return { name: text(data.name, 200) ?? '', email };
}

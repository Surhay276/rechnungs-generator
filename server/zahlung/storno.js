// Stornierte Rechnungen: Eine Rechnung gilt als storniert, wenn es in derselben Firma eine
// abgeschlossene, nicht gelöschte Stornorechnung gibt, deren reference.number die Nummer der
// Rechnung nennt (final_number, sonst number). So prüft es auch die App (web/js/archive-panel.js).
// Eine Stornorechnung im Entwurf storniert noch nicht. Jede Abfrage ist auf company_id beschränkt.
// Der Vergleich läuft in JavaScript bzw. gegen einen Parameter, damit es keine Probleme mit
// unterschiedlichen Kollationen von JSON-Werten und Spalten gibt (MySQL 8 und MariaDB).

import { anfragefehler } from '../lib/fehler.js';

const REFERENZ = "JSON_UNQUOTE(JSON_EXTRACT(data, '$.reference.number'))";
const STORNO_ABGESCHLOSSEN = "kind = 'storno' AND status = 'erstellt' AND deleted_at IS NULL";

/** Nummer, unter der eine Stornorechnung auf die Zeile verweist. */
export const rechnungsNummer = (z) => z?.final_number ?? z?.number ?? null;

/**
 * Nummern aller stornierten Rechnungen der Firma.
 * @param {{ query: Function }} conn  Pool oder Verbindung
 * @returns {Promise<Set<string>>}
 */
export async function stornierteNummern(conn, companyId) {
  const [zeilen] = await conn.query(
    `SELECT DISTINCT ${REFERENZ} AS nummer FROM invoices WHERE company_id = ? AND ${STORNO_ABGESCHLOSSEN}`, [companyId]);
  const out = new Set();
  for (const { nummer } of zeilen) if (typeof nummer === 'string' && nummer !== '' && nummer !== 'null') out.add(nummer);
  return out;
}

/**
 * Ist die Rechnung (Zeile aus invoices) storniert? Stornorechnungen selbst sind nie storniert.
 * @returns {Promise<boolean>}
 */
export async function istStorniert(conn, companyId, z) {
  const nummer = rechnungsNummer(z);
  if (!nummer || (z.kind ?? z.data?.kind) === 'storno') return false;
  const [[t]] = await conn.query(
    `SELECT 1 AS ja FROM invoices WHERE company_id = ? AND ${STORNO_ABGESCHLOSSEN} AND ${REFERENZ} = ? LIMIT 1`,
    [companyId, String(nummer)]);
  return Boolean(t);
}

/** Zeile in der Menge aus stornierteNummern()? (ohne Datenbank) */
export function inStornierten(stornierte, z) {
  const nummer = rechnungsNummer(z);
  return Boolean(nummer) && z.kind !== 'storno' && stornierte instanceof Set && stornierte.has(String(nummer));
}

/**
 * Vor dem Abschluss einer Stornorechnung (server/daten/rechnung-speichern.js): Die Referenz muss
 * eine abgeschlossene, nicht gelöschte Rechnung derselben Firma sein, die selbst kein Storno ist,
 * und für sie darf es noch kein abgeschlossenes Storno geben. Der Aufrufer hält die Firmensperre,
 * damit zwei gleichzeitige Stornos derselben Rechnung nacheinander laufen.
 * @param {{ query: Function }} conn  Verbindung in der Transaktion
 * @param {string} companyId
 * @param {object} data  Rechnungsobjekt der App (kind 'storno', reference.number)
 * @throws 409 storno_reference_missing oder already_cancelled
 */
export async function stornoPruefen(conn, companyId, data) {
  const nummer = typeof data?.reference?.number === 'string' ? data.reference.number.trim() : '';
  if (!nummer) {
    throw anfragefehler(409, 'storno_reference_missing',
      'Gib bei der Stornorechnung die Nummer der Rechnung an, die du stornieren willst.');
  }
  const [[ziel]] = await conn.query(
    `SELECT id FROM invoices
      WHERE company_id = ? AND status = 'erstellt' AND deleted_at IS NULL AND kind <> 'storno'
        AND (final_number = ? OR (final_number IS NULL AND number = ?))
      LIMIT 1`,
    [companyId, nummer, nummer]);
  if (!ziel) {
    throw anfragefehler(409, 'storno_reference_missing',
      `Die Rechnung ${nummer} haben wir unter deinen abgeschlossenen Rechnungen nicht gefunden. Du kannst nur abgeschlossene Rechnungen stornieren. Prüfe die Nummer im Feld „Zu Rechnung“.`);
  }
  const [[schon]] = await conn.query(
    `SELECT client_id FROM invoices WHERE company_id = ? AND ${STORNO_ABGESCHLOSSEN} AND ${REFERENZ} = ? LIMIT 1`,
    [companyId, nummer]);
  if (schon) {
    throw anfragefehler(409, 'already_cancelled',
      `Die Rechnung ${nummer} ist schon storniert. Eine Rechnung kann nur einmal storniert werden.`,
      { stornoClientId: schon.client_id });
  }
}

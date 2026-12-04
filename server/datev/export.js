// DATEV-Export mit Datenbank: Einstellungen lesen und speichern, Buchungen sammeln,
// Dateien bauen (Buchungsstapel, Debitoren, ZIP), Protokoll in datev_exports und audit_log.
// Jede Abfrage ist auf company_id beschränkt.
import { createHash } from 'node:crypto';
import { anfragefehler } from '../lib/fehler.js';
import { ulid } from '../lib/ids.js';
import * as repo from '../daten/repo.js';
import { zipErstellen } from '../archiv/zip.js';
import { buchungsstapelDatei, debitorenDatei } from './format.js';
import { rechnungsBuchungen, zahlungsBuchung, kundenSchluessel } from './buchungen.js';
import { einstellungenMitVorgaben, einstellungenPruefen, vollstaendig, wirtschaftsjahr, debitorBereich } from './konten.js';

export const ARTEN = Object.freeze(['zip', 'buchungen', 'debitoren']);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const tag = (wert) => (wert instanceof Date ? wert.toISOString().slice(0, 10) : wert ?? null);

/** Gültiges ISO-Datum? */
function isoGueltig(s) {
  if (typeof s !== 'string' || !ISO.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * Zeitraum prüfen: gültige Daten, von ≤ bis, beide im selben Wirtschaftsjahr (das Belegdatum
 * im Buchungsstapel hat kein Jahr, DATEV ordnet es dem Wirtschaftsjahr aus der Kopfzeile zu).
 * @returns {{ von, bis, wjBeginn }}
 */
export function zeitraumPruefen(von, bis, wjBeginn = '01-01') {
  if (!isoGueltig(von) || !isoGueltig(bis)) {
    throw anfragefehler(400, 'invalid_period', 'Gib den Zeitraum als von und bis im Format JJJJ-MM-TT an.');
  }
  if (von > bis) throw anfragefehler(400, 'invalid_period', 'Das Datum „von“ liegt nach „bis“.');
  const wj = wirtschaftsjahr(von, wjBeginn);
  if (bis > wj.ende) {
    throw anfragefehler(422, 'datev_period_fiscal_year',
      `Der Zeitraum muss in einem Wirtschaftsjahr liegen (hier bis ${wj.ende}). Exportiere die Jahre bitte einzeln.`,
      { wjBeginn: wj.beginn, wjEnde: wj.ende });
  }
  return { von, bis, wjBeginn: wj.beginn };
}

// ---------- Einstellungen ----------

/** Firma mit Einstellungen der Gratis-App und pro_settings.datev. */
export async function firmaLesen(conn, companyId, { sperren = false } = {}) {
  const [zeilen] = await conn.query(
    `SELECT id, name, settings, pro_settings FROM companies WHERE id = ?${sperren ? ' FOR UPDATE' : ''}`, [companyId]);
  const z = zeilen[0];
  if (!z) throw anfragefehler(404, 'not_found', 'Nicht gefunden.');
  const pro = repo.jsonLesen(z.pro_settings) ?? {};
  const roh = pro.datev && typeof pro.datev === 'object' ? pro.datev : {};
  return { name: z.name, firmenSettings: repo.jsonLesen(z.settings) ?? {}, roh, einstellungen: einstellungenMitVorgaben(roh) };
}

/** Nur $.datev in pro_settings schreiben (andere Module bleiben unberührt). */
async function datevSchreiben(conn, companyId, roh) {
  await conn.query(
    "UPDATE companies SET pro_settings = JSON_SET(COALESCE(pro_settings, JSON_OBJECT()), '$.datev', JSON_EXTRACT(?, '$')) WHERE id = ?",
    [JSON.stringify(roh), companyId]);
}

/** Einstellungen prüfen und speichern. @returns neue Einstellungen (mit Vorgaben) */
export async function einstellungenSpeichern(pool, { companyId, userId, eingabe }) {
  return repo.inTransaktion(pool, async (conn) => {
    const { roh } = await firmaLesen(conn, companyId, { sperren: true });
    const neu = einstellungenPruefen(eingabe, roh);
    await datevSchreiben(conn, companyId, neu);
    await repo.protokoll(conn, { companyId, userId, action: 'datev.einstellungen', entity: 'company', entityId: companyId, details: null });
    return einstellungenMitVorgaben(neu);
  });
}

// ---------- Daten sammeln ----------

async function rechnungenLesen(conn, companyId, von, bis) {
  const [zeilen] = await conn.query(
    `SELECT id, client_id, number, final_number, issue_date, due_date, data FROM invoices
      WHERE company_id = ? AND status = 'erstellt' AND deleted_at IS NULL AND issue_date BETWEEN ? AND ?
      ORDER BY issue_date, COALESCE(final_number, number), id`, [companyId, von, bis]);
  return zeilen.map((z) => ({
    id: z.id, nummer: z.final_number ?? z.number ?? '', datum: tag(z.issue_date), faellig: tag(z.due_date), data: repo.jsonLesen(z.data) ?? {},
  }));
}

async function zahlungenLesen(conn, companyId, von, bis) {
  const [zeilen] = await conn.query(
    `SELECT p.id, p.amount_cents, p.paid_on, i.number, i.final_number, i.data FROM invoice_payments p
       JOIN invoices i ON i.id = p.invoice_id AND i.company_id = p.company_id
      WHERE p.company_id = ? AND p.deleted_at IS NULL AND p.paid_on BETWEEN ? AND ?
        AND i.status = 'erstellt' AND i.deleted_at IS NULL
      ORDER BY p.paid_on, p.id`, [companyId, von, bis]);
  return zeilen.map((z) => ({
    cents: Number(z.amount_cents), datum: tag(z.paid_on), nummer: z.final_number ?? z.number ?? '', data: repo.jsonLesen(z.data) ?? {},
  }));
}

async function kundenLesen(conn, companyId, ids) {
  if (!ids.length) return new Map();
  const [zeilen] = await conn.query(
    'SELECT client_id, data FROM customers WHERE company_id = ? AND deleted_at IS NULL AND client_id IN (?)', [companyId, ids]);
  return new Map(zeilen.map((z) => [z.client_id, repo.jsonLesen(z.data) ?? {}]));
}

/**
 * Debitor-Zuordnung: Sammelkonto oder je Kunde ab debitorStart, fortlaufend in der Reihenfolge des
 * ersten Auftretens (Rechnungsdatum, Nummer). Einmal vergebene Nummern bleiben (pro_settings.datev.debitorZuordnung).
 */
function debitorVergabe(e) {
  const zuordnung = { ...e.debitorZuordnung };
  const bereich = debitorBereich(e.sachkontenlaenge);
  let naechster = Math.max(e.naechsterDebitor ?? e.debitorStart, e.debitorStart, ...Object.values(zuordnung).map((n) => n + 1));
  let geaendert = false;
  return {
    fuer(kunde) {
      if (e.debitoren !== 'kunde') return e.sammeldebitor;
      const s = kundenSchluessel(kunde);
      if (!zuordnung[s]) {
        if (naechster > bereich.max) {
          throw anfragefehler(422, 'datev_debitors_full', `Die Debitorennummern sind aufgebraucht (höchstens ${bereich.max}).`);
        }
        zuordnung[s] = naechster++;
        geaendert = true;
      }
      return zuordnung[s];
    },
    get geaendert() { return geaendert; },
    stand: () => ({ debitorZuordnung: zuordnung, naechsterDebitor: naechster }),
  };
}

/**
 * Sammelt alle Buchungen und Debitoren für den Zeitraum.
 * @returns {Promise<{ buchungen, debitoren, anzahl, zahlungen, summen, warnungen, vergabe }>}
 */
export async function sammeln(conn, { companyId, von, bis, einstellungen: e, firmenSettings }) {
  const rechnungen = await rechnungenLesen(conn, companyId, von, bis);
  const zahlungen = e.zahlungen ? await zahlungenLesen(conn, companyId, von, bis) : [];
  const vergabe = debitorVergabe(e);
  const buchungen = [];
  const warnungen = [];
  const summen = { netto: 0, steuer: 0, brutto: 0 };
  const debitorDaten = new Map(); // Konto → Kunde (letzte Rechnung gewinnt)
  let anzahl = 0;

  for (const r of rechnungen) {
    const kunde = r.data.customer ?? {};
    const debitor = vergabe.fuer(kunde);
    const ergebnis = rechnungsBuchungen(r, { einstellungen: e, firmenSettings, debitor });
    warnungen.push(...ergebnis.warnungen);
    if (!ergebnis.exportiert) continue;
    anzahl += 1;
    buchungen.push(...ergebnis.buchungen);
    for (const k of Object.keys(summen)) summen[k] += ergebnis.summen[k];
    debitorDaten.set(debitor, kunde);
  }
  let zahlungAnzahl = 0;
  for (const z of zahlungen) {
    const kunde = z.data.customer ?? {};
    const debitor = vergabe.fuer(kunde);
    const { buchung, warnungen: w } = zahlungsBuchung(z, { einstellungen: e, debitor });
    warnungen.push(...w);
    if (!buchung) continue;
    zahlungAnzahl += 1;
    buchungen.push(buchung);
    if (!debitorDaten.has(debitor)) debitorDaten.set(debitor, kunde);
  }

  // Stammdaten: Adressbuch (customers) vor den Angaben aus der Rechnung
  const adressbuch = await kundenLesen(conn, companyId, [...new Set([...debitorDaten.values()].map((k) => k.id).filter(Boolean))]);
  const debitoren = [...debitorDaten.entries()].sort((a, b) => a[0] - b[0]).map(([konto, k]) => {
    if (e.debitoren !== 'kunde') return { konto, name: 'Kunden (Sammeldebitor)' };
    const d = { ...k, ...(k.id && adressbuch.get(k.id) ? adressbuch.get(k.id) : {}) };
    return { konto, name: d.name || 'Kunde', ustId: d.vatId, strasse: d.street, plz: d.zip, ort: d.city, land: d.country || 'DE', email: d.email };
  });

  if (!rechnungen.length && !zahlungen.length) {
    warnungen.push({ code: 'keine_rechnungen', text: 'Im Zeitraum gibt es keine abgeschlossenen Rechnungen.' });
  }
  return { buchungen, debitoren, anzahl, zahlungen: zahlungAnzahl, summen, warnungen, vergabe };
}

// ---------- Vorschau und Export ----------

/** Vorschau ohne Speichern. */
export async function datevVorschau(pool, { companyId, von, bis }) {
  const { einstellungen, firmenSettings } = await firmaLesen(pool, companyId);
  zeitraumPruefen(von, bis, einstellungen.wjBeginn);
  const s = await sammeln(pool, { companyId, von, bis, einstellungen, firmenSettings });
  const warnungen = [...s.warnungen];
  if (!vollstaendig(einstellungen)) {
    warnungen.unshift({ code: 'einstellungen_fehlen', text: 'Trage zuerst Berater- und Mandantennummer ein.' });
  }
  return {
    anzahl: s.anzahl,
    zahlungen: s.zahlungen,
    buchungen: s.buchungen.length,
    debitoren: s.debitoren.length,
    summen: s.summen,
    warnungen,
  };
}

const kompakt = (iso) => iso.replace(/-/g, '');
const dateinamen = (von, bis) => ({
  buchungen: `EXTF_Buchungsstapel_${kompakt(von)}_${kompakt(bis)}.csv`,
  debitoren: `EXTF_Debitoren_Kreditoren_${kompakt(von)}_${kompakt(bis)}.csv`,
  zip: `DATEV_Export_${kompakt(von)}_${kompakt(bis)}.zip`,
});

/**
 * Baut die Dateien aus gesammelten Daten (rein, ohne Datenbank).
 * @returns {{ bytes: Buffer, dateiname: string, mime: string }}
 */
export function dateienBauen({ art = 'zip', einstellungen: e, von, bis, wjBeginn, jetzt, buchungen, debitoren }) {
  const kopf = {
    jetzt, beraternummer: e.beraternummer, mandantennummer: e.mandantennummer, wjBeginn, sachkontenlaenge: e.sachkontenlaenge,
    von, bis, bezeichnung: 'Saldwell Ausgangsrechnungen', kontenrahmen: e.kontenrahmen,
  };
  const namen = dateinamen(von, bis);
  const csv = 'text/csv; charset=windows-1252';
  if (art === 'buchungen') return { bytes: buchungsstapelDatei(kopf, buchungen), dateiname: namen.buchungen, mime: csv };
  if (art === 'debitoren') return { bytes: debitorenDatei(kopf, debitoren), dateiname: namen.debitoren, mime: csv };
  const bytes = zipErstellen([
    { name: namen.buchungen, bytes: buchungsstapelDatei(kopf, buchungen), datum: jetzt },
    { name: namen.debitoren, bytes: debitorenDatei(kopf, debitoren), datum: jetzt },
  ]);
  return { bytes, dateiname: namen.zip, mime: 'application/zip' };
}

/**
 * DATEV-Export erzeugen und protokollieren (eine Transaktion; sperrt die Firmenzeile, damit
 * Debitorennummern nicht doppelt vergeben werden).
 * @param {import('mysql2/promise').Pool} pool
 * @param {{ companyId: string, userId?: string|null, von: string, bis: string, art?: 'zip'|'buchungen'|'debitoren', jetzt?: Date }} p
 * @returns {Promise<{ id, bytes: Buffer, dateiname, mime, anzahl, sha256, warnungen }>}
 */
export async function erzeugeDatevExport(pool, { companyId, userId = null, von, bis, art = 'zip', jetzt = new Date() }) {
  if (!ARTEN.includes(art)) throw anfragefehler(400, 'invalid_type', 'Wähle als Art zip, buchungen oder debitoren.');
  return repo.inTransaktion(pool, async (conn) => {
    const { roh, einstellungen: e, firmenSettings } = await firmaLesen(conn, companyId, { sperren: true });
    if (!vollstaendig(e)) {
      throw anfragefehler(422, 'datev_settings_missing', 'Trage zuerst Berater- und Mandantennummer in den DATEV-Einstellungen ein.');
    }
    const { wjBeginn } = zeitraumPruefen(von, bis, e.wjBeginn);
    const s = await sammeln(conn, { companyId, von, bis, einstellungen: e, firmenSettings });
    if (!s.buchungen.length) {
      throw anfragefehler(422, 'datev_empty', 'Im Zeitraum gibt es nichts zu exportieren.', { warnungen: s.warnungen });
    }
    if (s.vergabe.geaendert) await datevSchreiben(conn, companyId, { ...roh, ...s.vergabe.stand() });

    const datei = dateienBauen({ art, einstellungen: e, von, bis, wjBeginn, jetzt, buchungen: s.buchungen, debitoren: s.debitoren });
    const sha256 = createHash('sha256').update(datei.bytes).digest('hex');
    const id = ulid(jetzt.getTime());
    await conn.query(
      `INSERT INTO datev_exports (id, company_id, created_by, period_from, period_to, invoice_count, file_sha256, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [id, companyId, userId, von, bis, s.anzahl, sha256, jetzt]);
    await repo.protokoll(conn, {
      companyId, userId, action: 'datev.export', entity: 'datev_export', entityId: id,
      details: { von, bis, art, anzahl: s.anzahl, buchungen: s.buchungen.length, sha256, dateiname: datei.dateiname },
    });
    return { id, ...datei, anzahl: s.anzahl, sha256, warnungen: s.warnungen };
  });
}

/** Letzte 50 Exporte der Firma. */
export async function exportListe(conn, companyId) {
  const [zeilen] = await conn.query(
    `SELECT d.id, d.period_from, d.period_to, d.invoice_count, d.file_sha256, d.created_at, d.created_by, u.email
       FROM datev_exports d LEFT JOIN users u ON u.id = d.created_by
      WHERE d.company_id = ? ORDER BY d.created_at DESC, d.id DESC LIMIT 50`, [companyId]);
  return zeilen.map((z) => ({
    id: z.id, von: tag(z.period_from), bis: tag(z.period_to), anzahl: Number(z.invoice_count), sha256: z.file_sha256,
    erstelltAm: repo.iso(z.created_at), erstelltVon: z.created_by ? { id: z.created_by, email: z.email ?? null } : null,
  }));
}

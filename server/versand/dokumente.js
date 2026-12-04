// Rechnungsdateien am Server: ZUGFeRD-PDF (PDF/A-3b mit eingebetteter E-Rechnung, Profil EN 16931)
// und XRechnung (CII), erzeugt mit denselben Modulen aus shared/ wie buildDocuments() in web/js/export.js.
// Deterministisch: Das Datum im PDF kommt aus der Rechnung (lockedAt beim Abschluss), nicht aus der Uhr.
// Gleiche Rechnung, gleiche Einstellungen: gleiche Bytes.
import { readFile } from 'node:fs/promises';
import { toCII, toXRechnung } from '../../shared/einvoice.js';
import { invoiceTotals } from '../../shared/calc.js';
import { settingsFor } from '../../shared/lock.js';
import { buildInvoiceView } from '../../shared/view.js';
import { createInvoicePdf } from '../../shared/invoice-pdf.js';
import { DEFAULT_COLOR, normalizeHex } from '../../shared/color.js';
import { isValidIsoDate } from '../../shared/dates.js';
import { logoRaster } from './logo.js';

const SHARED = new URL('../../shared/', import.meta.url);

let ressourcen = null;
/** Schriften (Inter 400, 600, 700) und sRGB-Profil einmal laden und behalten. */
export function ressourcenLaden() {
  ressourcen ??= Promise.all([
    readFile(new URL('fonts/inter-pdf-400.ttf', SHARED)),
    readFile(new URL('fonts/inter-pdf-600.ttf', SHARED)),
    readFile(new URL('fonts/inter-pdf-700.ttf', SHARED)),
    readFile(new URL('assets/sRGB.icc', SHARED)),
  ]).then(([regular, semibold, bold, icc]) => ({ fonts: { regular, semibold, bold }, icc: new Uint8Array(icc) }))
    .catch((err) => { ressourcen = null; throw err; });
  return ressourcen;
}

/** Wie design() in web/js/store.js. */
export function designVon(s) {
  const d = s?.design ?? {};
  return { color: normalizeHex(d.color) ?? DEFAULT_COLOR, head: d.head === 'light' ? 'light' : 'filled' };
}

/**
 * Zeitpunkt für Erstell- und Änderungsdatum im PDF: Abschluss der Rechnung (lockedAt),
 * sonst Rechnungsdatum 12:00 UTC, sonst 1.1.2000. Nie die aktuelle Uhrzeit.
 */
export function pdfDatum(data) {
  const ms = Number(data?.lockedAt);
  if (Number.isSafeInteger(ms) && ms > 0) return new Date(ms);
  if (isValidIsoDate(data?.date)) return new Date(`${data.date}T12:00:00Z`);
  return new Date(Date.UTC(2000, 0, 1));
}

/**
 * Erzeugt PDF und XRechnung einer Rechnung.
 * @param data      Rechnungsobjekt der Gratis-App (Logo schon eingesetzt, siehe server/daten/assets.js)
 * @param settings  aktuelle Firmeneinstellungen; abgeschlossene Rechnungen nutzen ihren Schnappschuss (settingsFor)
 * @param opts.datum  Datum im PDF (Standard: pdfDatum(data))
 * @returns {Promise<{ pdf: Buffer, xml: Buffer|null, pdfName: string, xmlName: string, zugferd: boolean, fehler: string|null }>}
 *   xml ist null (und zugferd false), wenn die Angaben für eine E-Rechnung nicht reichen; fehler nennt dann den Grund.
 */
export async function rechnungsDateien(data, settings, { datum = pdfDatum(data) } = {}) {
  if (!data || typeof data !== 'object') throw new TypeError('rechnungsDateien: Rechnung fehlt');
  const s = settingsFor(data, settings ?? {});
  // Prüfkontext: "heute" = Rechnungsdatum, damit das Ergebnis nicht vom Versandtag abhängt.
  // Die Eindeutigkeit der Nummer sichert die Datenbank (uq_invoices_final_number).
  const context = { others: [], today: isValidIsoDate(data.date) ? data.date : undefined };
  let totals = null;
  try { totals = invoiceTotals(data, s); } catch { totals = null; }
  const view = buildInvoiceView(data, s, totals, designVon(s));

  let eingebettet = null;
  if (settings?.zugferd !== false) {
    try { eingebettet = toCII(data, s, { profile: 'en16931', context }); } catch { eingebettet = null; }
  }
  let xml = null;
  let fehler = null;
  try { xml = toXRechnung(data, s, context); } catch (err) { fehler = err?.message ?? 'E-Rechnung nicht möglich'; }

  const { fonts, icc } = await ressourcenLaden();
  const logo = logoRaster(view.logo);
  const pdf = await createInvoicePdf(view, {
    fonts, logo, date: datum, iccProfile: icc, einvoice: eingebettet && { xml: eingebettet, conformance: 'EN 16931' },
  });
  return {
    pdf: Buffer.from(pdf.buffer, pdf.byteOffset, pdf.byteLength),
    xml: xml === null ? null : Buffer.from(xml, 'utf8'),
    pdfName: `${view.fileName}.pdf`,
    xmlName: `${data.number}.xml`,
    zugferd: Boolean(eingebettet),
    fehler,
  };
}

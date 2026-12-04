// Angebots-PDF mit den Bausteinen der Gratis-App (shared/view.js, shared/invoice-pdf.js).
// shared bleibt unverändert: Das Ansichtsmodell der Rechnung wird hier für das Angebot
// umgeschrieben (Titel, Angebotsnummer, Gültig bis, keine Zahlungsaufforderung, kein GiroCode,
// keine Fälligkeit). Nur PDF, keine E-Rechnung: ein Angebot ist keine Rechnung.
import { readFileSync } from 'node:fs';
import { buildInvoiceView } from '../../shared/view.js';
import { createInvoicePdf } from '../../shared/invoice-pdf.js';
import { invoiceTotals } from '../../shared/invoice.js';
import { addDays, isValidIsoDate, formatDate, serviceModeOf } from '../../shared/dates.js';
import { DEFAULT_COLOR, normalizeHex } from '../../shared/color.js';

export const GUELTIG_TAGE = 30;
export const SCHLUSSSATZ = 'Wir freuen uns auf Ihre Zusage.';

let schriften = null;
function fonts() {
  schriften ??= Object.fromEntries([['regular', 400], ['semibold', 600], ['bold', 700]]
    .map(([k, w]) => [k, readFileSync(new URL(`../../shared/fonts/inter-pdf-${w}.ttf`, import.meta.url))]));
  return schriften;
}

/** Gültig bis: data.offerValidUntil oder Angebotsdatum + 30 Tage (oder null ohne Datum). */
export function gueltigBis(data) {
  if (isValidIsoDate(data?.offerValidUntil)) return data.offerValidUntil;
  if (isValidIsoDate(data?.date)) return addDays(data.date, GUELTIG_TAGE);
  return null;
}

/** Design wie in der App (web/js/store.js design()). */
export function designAus(settings) {
  const d = settings?.design ?? {};
  return { color: normalizeHex(d.color) ?? DEFAULT_COLOR, head: d.head === 'light' ? 'light' : 'filled' };
}

/** Dateiname Angebot-<nummer>.pdf, nur sichere Zeichen. */
export function angebotDateiname(nummer) {
  const basis = String(nummer ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '').slice(0, 100);
  return `Angebot-${basis || 'ohne-Nummer'}.pdf`;
}

/** Angebot als Rechnungsobjekt für die Ansicht: ohne Zahlungsteile, Abschläge und Aufbewahrungshinweis. */
function alsVorlage(data) {
  const inv = structuredClone(data);
  Object.assign(inv, {
    kind: 'invoice',
    status: 'entwurf',
    prepayments: [],
    giroCode: false,
    skonto: { ...(inv.skonto ?? {}), enabled: false },
    retentionNotice: false,
    items: Array.isArray(inv.items) ? inv.items : [],
  });
  if (typeof data.offerIntro === 'string') inv.intro = data.offerIntro;
  return inv;
}

/**
 * Ansichtsmodell des Angebots (gleiche Felder wie buildInvoiceView, Texte für das Angebot).
 * @param {object} data Angebot (Rechnungsobjekt der Gratis-App)
 * @param {object} settings Firmeneinstellungen (mit eingesetztem Logo)
 */
export function angebotView(data, settings) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const inv = alsVorlage(data);
  let totals = null;
  try { totals = invoiceTotals(inv, s); } catch { totals = null; }
  const view = buildInvoiceView(inv, s, totals, designAus(s));
  const bis = gueltigBis(data);
  const meta = [];
  for (const [label, wert] of view.meta) {
    if (label === 'Fällig am') continue;
    if ((label === 'Leistungsdatum' || label === 'Leistungszeitraum') && (serviceModeOf(inv) === 'same' || wert === '-')) continue;
    if (label === 'Rechnungsnummer') { meta.push(['Angebotsnummer', wert]); continue; }
    if (label === 'Rechnungsdatum') {
      meta.push(['Angebotsdatum', wert]);
      if (bis) meta.push(['Gültig bis', formatDate(bis)]);
      continue;
    }
    meta.push([label, wert]);
  }
  const note = typeof data.offerNote === 'string'
    ? data.offerNote
    : [SCHLUSSSATZ, typeof data.note === 'string' ? data.note.trim() : ''].filter(Boolean).join('\n\n');
  return {
    ...view,
    kind: 'angebot',
    title: 'Angebot',
    fileName: angebotDateiname(inv.number).replace(/\.pdf$/, ''),
    meta,
    sums: view.sums?.map((z) => (z.label === 'Rechnungsbetrag' ? { ...z, label: 'Angebotssumme' } : z)) ?? null,
    payTexts: [],
    qr: null,
    qrMissing: null,
    note,
  };
}

/**
 * Angebots-PDF (ohne Logo-Bild: das Rastern braucht im Browser ein Canvas; im PDF steht dann der Firmenname).
 * @returns {Promise<{ pdf: Buffer, dateiname: string }>}
 */
export async function angebotPdf(data, settings, { jetzt = new Date() } = {}) {
  const view = angebotView(data, settings);
  const bytes = await createInvoicePdf(view, { fonts: fonts(), date: jetzt });
  return { pdf: Buffer.from(bytes), dateiname: angebotDateiname(data?.number) };
}

// Ansicht eines Angebots: reine Logik ohne DOM, läuft im Browser (Editor über die Cloud-Brücke)
// und in Node (server/angebote/pdf.js für das Angebots-PDF). So zeigt die Vorschau im Editor genau,
// was der Kunde im PDF bekommt.
// shared bleibt unverändert: Das Ansichtsmodell der Rechnung wird hier für das Angebot
// umgeschrieben (Titel, Angebotsnummer, Gültig bis, keine Zahlungsaufforderung, kein GiroCode,
// keine Fälligkeit). Nur PDF, keine E-Rechnung: ein Angebot ist keine Rechnung.
import { buildInvoiceView } from '../../shared/view.js';
import { invoiceTotals } from '../../shared/invoice.js';
import { addDays, isValidIsoDate, formatDate, serviceModeOf } from '../../shared/dates.js';
import { DEFAULT_COLOR, normalizeHex } from '../../shared/color.js';

export const GUELTIG_TAGE = 30;
export const SCHLUSSSATZ = 'Wir freuen uns auf Ihre Zusage.';
export const ANGEBOT_EINLEITUNG = 'Sehr geehrte Damen und Herren,\ngerne biete ich Ihnen folgende Leistungen an:';

// Vorgabetexte der Rechnung (web/js/store.js und shared/samples.mjs), die im Angebot nicht passen
const RECHNUNGS_EINLEITUNGEN = new Set([
  'Sehr geehrte Damen und Herren,\nhiermit stelle ich Ihnen folgende Leistungen in Rechnung:',
  'Sehr geehrte Damen und Herren,\nvielen Dank für Ihren Auftrag. Für die erbrachten Leistungen stelle ich Ihnen Folgendes in Rechnung:',
]);
const RECHNUNGS_SCHLUSS = { 'Vielen Dank für Ihren Auftrag.\n\nMit freundlichen Grüßen': 'Mit freundlichen Grüßen' };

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

/** Einleitung des Angebots: eigener Angebotstext, sonst der Text der Rechnung (Vorgabetext umformuliert). */
export function angebotEinleitung(data) {
  if (typeof data?.offerIntro === 'string') return data.offerIntro;
  const intro = typeof data?.intro === 'string' ? data.intro : '';
  return RECHNUNGS_EINLEITUNGEN.has(intro.trim()) ? ANGEBOT_EINLEITUNG : intro;
}

/** Schlusstext des Angebots: eigener Angebotstext, sonst Zusage-Satz und Anmerkung der Rechnung. */
export function angebotSchluss(data) {
  if (typeof data?.offerNote === 'string') return data.offerNote;
  const note = typeof data?.note === 'string' ? data.note.trim() : '';
  return [SCHLUSSSATZ, RECHNUNGS_SCHLUSS[note] ?? note].filter(Boolean).join('\n\n');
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
  inv.intro = angebotEinleitung(data);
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
    note: angebotSchluss(data),
  };
}

// ---------- Texte im Editor, solange ein Angebot offen ist ----------
/** Überschrift oben im Editor: „Angebot AN-…“ bzw. „Neues Angebot“. */
export function angebotTitel(nummer) {
  const n = String(nummer ?? '').trim();
  return n ? { praefix: 'Angebot ', nummer: n } : { praefix: '', nummer: 'Neues Angebot' };
}

/** Zeile unter dem Titel: aus „Entwurf · gespeichert um 01:44“ wird „Angebot · gespeichert um 01:44“. */
export function angebotSpeicherzeile(text) {
  return String(text ?? '').replace(/^Entwurf\b/, 'Angebot');
}

/** Knopf im letzten Schritt: „PDF exportieren“ heißt im Angebot „Angebot als PDF“. */
export const angebotKnopf = (text) => (String(text ?? '').trim() === 'PDF exportieren' ? 'Angebot als PDF' : null);

/**
 * Feste Beschriftungen im Editor, die im Angebot anders heißen: [Selektor, Text der Rechnung, Text im Angebot].
 * Ersetzt wird nur, wenn der Text der Rechnung dort steht. Die Brücke setzt ihn zurück, sobald kein Angebot mehr offen ist.
 */
export const ANGEBOT_BESCHRIFTUNGEN = Object.freeze([
  ['.step[data-step="1"] .step-label', 'Rechnungsdetails', 'Angebotsdetails'],
  ['.step-panel h2.panel-title', 'Rechnungsdetails', 'Angebotsdetails'],
  ['.field-label', 'Rechnungsnummer', 'Angebotsnummer'],
  ['#sumbar-label', 'Rechnungsbetrag', 'Angebotssumme'],
  ['#export-pdf strong', 'PDF exportieren', 'Angebot als PDF'],
  ['#export-pdf small', null, 'PDF ohne E-Rechnung, so wie dein Kunde das Angebot bekommt.'],
]);

/** Neuer Text für ein Element im Angebot oder null (nichts zu tun). */
export function angebotBeschriftung(alt, erwartet, neu) {
  const t = String(alt ?? '').trim();
  if (t === neu) return null;
  return erwartet === null || t === erwartet ? neu : null;
}

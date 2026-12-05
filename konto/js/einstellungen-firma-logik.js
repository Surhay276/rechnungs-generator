// Reine Logik der Bereiche „Firma“ und „Rechnung“ auf der Seite Einstellungen (konto/einstellungen.html).
// Ohne DOM, damit node --test sie prüfen kann. Die Seite ist der eine Ort für alle Einstellungen:
// angemeldet öffnet auch das Zahnrad der Gratis-App diese Seite (web/js/settings-panel.js).
// Geprüft wird mit derselben Logik wie beim Export (shared/firma-minimum.js, shared/checks.js).
import { fehlendeMindestangaben, steuerfeldTexte } from '../../shared/firma-minimum.js';
import { isValidEmail, isValidIBAN, isValidBIC, vatIdError, cleanIBAN, formatIBAN } from '../../shared/checks.js';
import { numberPatternError, nextInvoiceNumber, DEFAULT_NUMBER_FORMAT } from '../../shared/numbering.js';
import { LEGAL_FORMS } from '../../shared/tax.js';
import { DEFAULT_COLOR, PRESET_COLORS, normalizeHex } from '../../shared/color.js';

export { LEGAL_FORMS, PRESET_COLORS, DEFAULT_COLOR, normalizeHex, steuerfeldTexte };

/** Bereiche der Seite in ihrer Reihenfolge. Nur „konto“ sieht jede Rolle, die anderen schreiben. */
export const BEREICHE = Object.freeze(['firma', 'rechnung', 'erinnerungen', 'konto']);

/** Textfelder im Bereich „Firma“ (Schlüssel wie in den Einstellungen der Gratis-App). */
export const FIRMA_TEXTFELDER = Object.freeze([
  'company.name', 'company.street', 'company.zip', 'company.city', 'company.taxId', 'company.vatId',
  'company.legalForm', 'company.registerCourt', 'company.registerNumber', 'company.officers',
  'company.contact', 'company.email', 'company.phone', 'company.iban', 'company.bank', 'company.bic',
]);

/** Textfelder im Bereich „Rechnung“. */
export const RECHNUNG_TEXTFELDER = Object.freeze(['numberFormat.pattern', 'numberFormat.digits']);

const istObjekt = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => String(v ?? '').trim();

/** Wert an einem Pfad wie "company.name". */
export function lies(settings, pfad) {
  return pfad.split('.').reduce((o, k) => (istObjekt(o) ? o[k] : undefined), settings);
}

/** Setzt einen Wert an einem Pfad (verändert obj). */
function setze(obj, pfad, wert) {
  const teile = pfad.split('.');
  const letzter = teile.pop();
  let o = obj;
  for (const k of teile) {
    if (!istObjekt(o[k])) o[k] = {};
    o = o[k];
  }
  o[letzter] = wert;
}

/** Ergänzt fehlende Teile, ohne Vorhandenes zu verändern (neues Objekt). */
export function mitStandard(settings) {
  const s = istObjekt(settings) ? structuredClone(settings) : {};
  s.company = istObjekt(s.company) ? s.company : {};
  s.design = { color: DEFAULT_COLOR, head: 'filled', ...(istObjekt(s.design) ? s.design : {}) };
  s.numberFormat = { ...DEFAULT_NUMBER_FORMAT, ...(istObjekt(s.numberFormat) ? s.numberFormat : {}) };
  s.kleinunternehmer = s.kleinunternehmer === true;
  s.zugferd ??= true;
  s.addressLookup ??= true;
  return s;
}

/** Formularwerte aus den Einstellungen: Textfelder als Text, Schalter als boolean. */
export function formularWerte(settings, felder) {
  const s = mitStandard(settings);
  const werte = {};
  for (const f of felder) {
    const v = lies(s, f);
    werte[f] = f === 'company.iban' ? formatIBAN(v) : String(v ?? '');
  }
  return werte;
}

/**
 * Übernimmt Formularwerte in die Einstellungen (neues Objekt). Unbekannte Teile der Einstellungen
 * (z. B. defaults, geoBias) bleiben unverändert erhalten.
 * @param {object} settings bisheriger Stand
 * @param {Record<string, string|boolean>} werte Pfad → Wert
 */
export function uebernimm(settings, werte) {
  const s = mitStandard(settings);
  for (const [pfad, roh] of Object.entries(werte)) {
    let wert = typeof roh === 'string' ? roh.trim() : roh;
    if (pfad === 'company.iban') wert = cleanIBAN(wert);
    if (pfad === 'company.bic' || pfad === 'company.vatId') wert = String(wert).replace(/\s/g, '').toUpperCase();
    if (pfad === 'numberFormat.digits') wert = Math.min(8, Math.max(1, Number(wert) || DEFAULT_NUMBER_FORMAT.digits));
    if (pfad === 'design.color') wert = normalizeHex(wert) ?? DEFAULT_COLOR;
    if (pfad === 'design.head') wert = wert === 'light' ? 'light' : 'filled';
    setze(s, pfad, wert);
  }
  // Register und Vertretung nur, wenn die Rechtsform sie hat (sonst stünden alte Angaben auf der Rechnung)
  const form = LEGAL_FORMS[s.company.legalForm];
  if (!form?.register) { s.company.registerCourt = ''; s.company.registerNumber = ''; }
  if (!form?.officers) s.company.officers = '';
  return s;
}

/**
 * Fehler im Bereich „Firma“: Pflichtangaben wie beim Export, dazu das Format freiwilliger Angaben.
 * @returns {{ feld: string, text: string }[]} leer, wenn alles passt
 */
export function pruefeFirma(settings) {
  const s = mitStandard(settings);
  const c = s.company;
  const fehler = fehlendeMindestangaben(s).map(({ field, message }) => ({ feld: field, text: message }));
  const schon = new Set(fehler.map((f) => f.feld));
  const dazu = (feld, t) => { if (!schon.has(feld)) { fehler.push({ feld, text: t }); schon.add(feld); } };
  if (text(c.vatId) && vatIdError(c.vatId)) dazu('company.vatId', vatIdError(c.vatId));
  if (text(c.email) && !isValidEmail(c.email)) dazu('company.email', 'Diese E-Mail-Adresse stimmt nicht.');
  if (text(c.iban) && !isValidIBAN(c.iban)) dazu('company.iban', 'Diese IBAN stimmt nicht. Prüf sie bitte noch einmal.');
  if (text(c.bic) && !isValidBIC(c.bic)) dazu('company.bic', 'Diese BIC stimmt nicht.');
  return fehler;
}

/** Fehler im Bereich „Rechnung“. */
export function pruefeRechnung(settings) {
  const s = mitStandard(settings);
  const problem = numberPatternError(s.numberFormat.pattern);
  return problem ? [{ feld: 'numberFormat.pattern', text: problem }] : [];
}

/** So sieht die erste Nummer im gewählten Format aus (Beispiel, ohne vorhandene Rechnungen). */
export function nummerBeispiel(pattern, digits, heute = new Date().toISOString().slice(0, 10)) {
  if (numberPatternError(pattern)) return '';
  return nextInvoiceNumber([], { pattern, digits: Number(digits), date: heute });
}

/** Welche Rechtsform-Felder sichtbar sind. */
export function rechtsformFelder(legalForm) {
  const f = LEGAL_FORMS[legalForm];
  return { register: Boolean(f?.register), officers: Boolean(f?.officers), officersLabel: f?.officersLabel ?? 'Geschäftsführer' };
}

/**
 * Bereich zu einer Adresse: #firma, #rechnung, #erinnerungen, #konto, #umzug-karte (gehört zu Konto)
 * oder ?feld=company.iban (aus der Gratis-App, die dort ein Feld zeigen will).
 * @returns {{ bereich: string, feld: string|null }}
 */
export function zielAusAdresse(hash = '', suche = '', schreiben = true) {
  const feld = new URLSearchParams(suche).get('feld');
  const h = String(hash).replace(/^#/, '');
  let bereich = BEREICHE.includes(h) ? h : h === 'umzug-karte' || h === 'firmen' ? 'konto' : null;
  let ziel = null;
  if (feld && /^[a-zA-Z.]{1,40}$/.test(feld)) {
    if (FIRMA_TEXTFELDER.includes(feld) || feld === 'kleinunternehmer') { bereich ??= 'firma'; ziel = feld; }
    else if (RECHNUNG_TEXTFELDER.includes(feld) || ['zugferd', 'design.color', 'company.logo'].includes(feld)) { bereich ??= 'rechnung'; ziel = feld; }
  }
  bereich ??= 'firma';
  if (!schreiben && bereich !== 'konto') return { bereich: 'konto', feld: null };
  return { bereich, feld: ziel };
}

/** true, wenn sich die Werte unterscheiden (für „Speichern“ nur bei Änderungen). */
export function geaendert(a, b) {
  const schluessel = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  for (const k of schluessel) if (String(a?.[k] ?? '') !== String(b?.[k] ?? '')) return true;
  return false;
}

// Termine und Vorlagen für wiederkehrende Rechnungen. Reine Funktionen ohne Datenbank.
// Daten als 'YYYY-MM-DD' (Kalendertage, keine Zeitzone).
import { isValidIsoDate, formatDate } from '../../shared/dates.js';

export const INTERVALLE = Object.freeze({ monat: 1, quartal: 3, jahr: 12 });
export const MONATE = Object.freeze(['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August',
  'September', 'Oktober', 'November', 'Dezember']);
/** Meta-Schlüssel in der Vorlage (recurring_invoices.data): { tag } = Wunschtag im Monat. */
export const META = '_serie';

const teile = (iso) => iso.split('-').map(Number);
const tageImMonat = (jahr, monat) => new Date(Date.UTC(jahr, monat, 0)).getUTCDate(); // monat 1..12
const iso = (j, m, t) => `${String(j).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(t).padStart(2, '0')}`;

/** Monate je Schritt (Intervall × Anzahl). */
export function schrittMonate(intervall, anzahl = 1) {
  const m = INTERVALLE[intervall];
  if (!m) throw new Error(`Unbekanntes Intervall: ${intervall}`);
  return m * Math.max(1, Math.min(12, Number(anzahl) || 1));
}

/**
 * Datum um Monate verschieben; der Tag ist der Wunschtag (Standard: Tag des Datums),
 * höchstens der letzte Tag des Zielmonats. 31.01. + 1 Monat = 28./29.02., mit Wunschtag 31 danach 31.03.
 */
export function plusMonate(datum, monate, wunschtag) {
  if (!isValidIsoDate(datum)) throw new Error(`Ungültiges Datum: ${datum}`);
  const [j, m, t] = teile(datum);
  const index = j * 12 + (m - 1) + monate;
  const nj = Math.floor(index / 12);
  const nm = index - nj * 12 + 1;
  const wunsch = Number.isInteger(wunschtag) && wunschtag >= 1 && wunschtag <= 31 ? wunschtag : t;
  return iso(nj, nm, Math.min(wunsch, tageImMonat(nj, nm)));
}

/** Nächster Termin nach termin. */
export function naechsterTermin(termin, { intervall, anzahl = 1, wunschtag }) {
  return plusMonate(termin, schrittMonate(intervall, anzahl), wunschtag);
}

/** Monate von a nach b (nur Jahr und Monat zählen). */
export function monatsAbstand(a, b) {
  const [ja, ma] = teile(a);
  const [jb, mb] = teile(b);
  return (jb * 12 + mb) - (ja * 12 + ma);
}

/** Datum um Monate verschieben, Monatsende bleibt Monatsende (30.11. → 31.12.). */
export function verschiebeDatum(datum, monate) {
  if (!isValidIsoDate(datum) || !monate) return datum;
  const [j, m, t] = teile(datum);
  const letzter = t === tageImMonat(j, m);
  return plusMonate(datum, monate, letzter ? 31 : t);
}

/** Platzhalter {monat}, {jahr}, {zeitraum} ersetzen. */
export function platzhalter(text, werte) {
  if (typeof text !== 'string') return text;
  return text.replace(/\{(monat|jahr|zeitraum)\}/gi, (_, k) => werte[k.toLowerCase()]);
}

const monatJahr = (datum) => {
  const [j, m] = teile(datum);
  return `${MONATE[m - 1]} ${j}`;
};

/**
 * Rechnung (Entwurf) aus der Vorlage für einen Termin.
 * Rechnungsdatum = Termin, Leistungszeitraum und festes Fälligkeitsdatum um den Abstand zwischen
 * Vorlagendatum und Termin verschoben, Platzhalter ersetzt.
 * @param {object} vorlage Rechnungsobjekt (ohne id, Status egal)
 * @param {{ termin: string, intervall: string, anzahl?: number, clientId: string, nummer: string, jetztMs?: number }} o
 */
export function rechnungAusVorlage(vorlage, { termin, intervall, anzahl = 1, clientId, nummer, jetztMs = Date.now(), ausgestellt = termin }) {
  const { [META]: _meta, snapshot, lockedAt, ...rest } = structuredClone(vorlage ?? {});
  const anker = isValidIsoDate(rest.date) ? rest.date : termin;
  const abstand = monatsAbstand(anker, termin);
  // Rechnungsdatum = Tag der Ausstellung (nachgeholte Termine nicht rückdatieren, § 14 Abs. 4 Nr. 3 UStG);
  // der Termin bestimmt nur Leistungszeitraum und Platzhalter
  const inv = { ...rest, id: clientId, number: nummer, status: 'entwurf', date: ausgestellt > termin ? ausgestellt : termin, updatedAt: jetztMs };
  if (!inv.kind || inv.kind === 'storno') inv.kind = 'invoice';
  if (isValidIsoDate(inv.serviceFrom)) inv.serviceFrom = verschiebeDatum(inv.serviceFrom, abstand);
  if (isValidIsoDate(inv.serviceTo)) inv.serviceTo = verschiebeDatum(inv.serviceTo, abstand);
  if (inv.paymentDays === 'custom' && isValidIsoDate(inv.dueDate)) inv.dueDate = verschiebeDatum(inv.dueDate, abstand);

  // Bezugsmonat: Beginn des Leistungszeitraums, sonst der Termin
  const mitZeitraum = inv.serviceMode !== 'same' && isValidIsoDate(inv.serviceFrom);
  const bezug = mitZeitraum ? inv.serviceFrom : termin;
  const [jahr, monat] = teile(bezug);
  let zeitraum;
  if (mitZeitraum) {
    zeitraum = isValidIsoDate(inv.serviceTo) && inv.serviceTo !== inv.serviceFrom && inv.serviceMode !== 'date'
      ? `${formatDate(inv.serviceFrom)} bis ${formatDate(inv.serviceTo)}` : formatDate(inv.serviceFrom);
  } else {
    const schritt = schrittMonate(intervall, anzahl);
    const ende = plusMonate(iso(jahr, monat, 1), schritt - 1, 1);
    zeitraum = schritt === 1 ? monatJahr(bezug) : `${monatJahr(bezug)} bis ${monatJahr(ende)}`;
  }
  const werte = { monat: MONATE[monat - 1], jahr: String(jahr), zeitraum };
  inv.intro = platzhalter(inv.intro, werte);
  inv.note = platzhalter(inv.note, werte);
  if (Array.isArray(inv.items)) {
    inv.items = inv.items.map((p) => (p && typeof p === 'object'
      ? { ...p, description: platzhalter(p.description, werte), details: platzhalter(p.details, werte) } : p));
  }
  return inv;
}

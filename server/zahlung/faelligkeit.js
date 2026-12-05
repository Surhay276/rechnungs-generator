// Zahlstatus und Erinnerungen (TP18): reine Funktionen ohne Datenbank.
// Fälligkeit und Zahlbetrag kommen aus der geteilten Logik der Gratis-App, damit sie genau
// dem entsprechen, was auf der Rechnung steht (shared/view.js: „Fällig am“, „Noch zu zahlen“).
// Kalendertage zählen nach Berliner Zeit (server/daten/grenze.js).
import { addDays, daysBetween, dueDate, isValidIsoDate } from '../../shared/dates.js';
import { invoiceTotals } from '../../shared/calc.js';
import { settingsFor } from '../../shared/lock.js';
import { berlinVersatz } from '../daten/grenze.js';

const STUNDE = 3_600_000;
const istObjekt = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Stornorechnung? (kind wie in shared/tax.js, gesetzt von shared/lock.js createStorno) */
export const istStorno = (kind) => kind === 'storno';

/**
 * Fälligkeit, wie die Rechnung sie druckt: festes Datum („Datum wählen“) oder Rechnungsdatum
 * plus Zahlungsziel. Ohne gültiges Fälligkeitsdatum druckt die Rechnung „sofort“, dann gilt das
 * Rechnungsdatum. Skonto ändert die Fälligkeit nicht (nur den Betrag bei früher Zahlung).
 * Stornorechnungen haben keine Fälligkeit.
 * @returns {string|null} ISO-Datum oder null
 */
export function faelligkeit(data) {
  if (!istObjekt(data) || istStorno(data.kind)) return null;
  let due = null;
  try { due = dueDate(data); } catch { due = null; }
  if (isValidIsoDate(due)) return due;
  return isValidIsoDate(data.date) ? data.date : null;
}

/**
 * Betrag, den der Kunde zahlen soll, in Cent: „Noch zu zahlen“ bzw. Rechnungsbetrag
 * (bei Schlussrechnungen abzüglich der Abschläge). Fällt auf total_gross_cents zurück,
 * wenn sich die Rechnung nicht berechnen lässt. null, wenn unbekannt.
 */
export function zuZahlenCent(data, firmenEinstellungen, totalGrossCents = null) {
  try {
    if (istObjekt(data) && Array.isArray(data.items)) {
      const s = settingsFor(data, istObjekt(firmenEinstellungen) ? firmenEinstellungen : {});
      const p = invoiceTotals(data, s).payable;
      const n = typeof p === 'bigint' ? Number(p) : p;
      if (Number.isSafeInteger(n)) return n;
    }
  } catch { /* unten: gespeicherte Summe */ }
  if (totalGrossCents === null || totalGrossCents === undefined) return null;
  const n = Number(totalGrossCents);
  return Number.isSafeInteger(n) ? n : null;
}

/** Hat die Rechnung einen Zahlstatus? Nicht bei Storno und nicht bei Beträgen ≤ 0. */
export const hatZahlstatus = (kind, betragCent) => !istStorno(kind) && Number.isSafeInteger(betragCent) && betragCent > 0;

/** payment_status-Spalte aus Betrag und Summe der Zahlungen. */
export function zahlungsStatus(betragCent, bezahltCent) {
  if (bezahltCent <= 0) return 'offen';
  return bezahltCent >= betragCent ? 'bezahlt' : 'teilweise';
}

/**
 * Zahlstatus für die Oberfläche. Eine stornierte Rechnung (abgeschlossene Stornorechnung
 * verweist auf sie, siehe storno.js) ist nie offen: 'storniert', nichts offen.
 * @returns {{ zahlstatus: 'offen'|'teilweise'|'bezahlt'|'ueberfaellig'|'storniert'|'keiner', offenCents: number, tageUeberfaellig: number }}
 */
export function zahlstatusBerechnen({ kind, betragCent, bezahltCent, dueDate: faellig, heute, storniert = false }) {
  if (storniert && !istStorno(kind)) return { zahlstatus: 'storniert', offenCents: 0, tageUeberfaellig: 0 };
  if (!hatZahlstatus(kind, betragCent)) return { zahlstatus: 'keiner', offenCents: 0, tageUeberfaellig: 0 };
  const offenCents = Math.max(0, betragCent - bezahltCent);
  if (offenCents === 0) return { zahlstatus: 'bezahlt', offenCents, tageUeberfaellig: 0 };
  const tage = isValidIsoDate(faellig) && isValidIsoDate(heute) ? daysBetween(faellig, heute) : 0;
  if (tage > 0) return { zahlstatus: 'ueberfaellig', offenCents, tageUeberfaellig: tage };
  return { zahlstatus: bezahltCent > 0 ? 'teilweise' : 'offen', offenCents, tageUeberfaellig: 0 };
}

// ---------- Berliner Kalendertage ----------

/** Kalendertag in Berlin zum Zeitpunkt als ISO-Datum. */
export function berlinerTag(zeitpunkt = new Date()) {
  const t = zeitpunkt instanceof Date ? zeitpunkt.getTime() : Number(zeitpunkt);
  return new Date(t + berlinVersatz(t)).toISOString().slice(0, 10);
}

/** Beginn des Berliner Kalendertags (00:00 Ortszeit) als UTC-Zeitpunkt. */
export function berlinerTagesanfang(isoTag) {
  if (!isValidIsoDate(isoTag)) throw new Error(`Ungültiges Datum: ${isoTag}`);
  const mitternachtUtc = Date.parse(`${isoTag}T00:00:00Z`);
  // Mitternacht liegt nie in einer Umstellung (die ist nachts um 2 bzw. 3 Uhr)
  const sommer = mitternachtUtc - 2 * STUNDE;
  return new Date(berlinVersatz(sommer) === 2 * STUNDE ? sommer : mitternachtUtc - STUNDE);
}

// ---------- Einstellungen der Erinnerungen ----------

export const STANDARD_ERINNERUNGEN = Object.freeze({
  aktiv: false, tageNachFaelligkeit: 3, abstandTage: 7, maxAnzahl: 2, kopieAnMich: false, sprache: null,
});

/** Grenzen der Zahlenwerte (inklusive). */
export const GRENZEN_ERINNERUNGEN = Object.freeze({
  tageNachFaelligkeit: [1, 60],
  abstandTage: [3, 60],
  maxAnzahl: [1, 5],
});
const SPRACHEN = ['de', 'en', 'tr'];

/** Gespeicherte Einstellungen lesen: Unbekanntes oder Ungültiges fällt auf den Standard zurück. */
export function erinnerungenLesen(plusSettings) {
  const e = istObjekt(plusSettings) && istObjekt(plusSettings.erinnerungen) ? plusSettings.erinnerungen : {};
  const out = { ...STANDARD_ERINNERUNGEN };
  if (typeof e.aktiv === 'boolean') out.aktiv = e.aktiv;
  if (typeof e.kopieAnMich === 'boolean') out.kopieAnMich = e.kopieAnMich;
  for (const [k, [min, max]] of Object.entries(GRENZEN_ERINNERUNGEN)) {
    if (Number.isInteger(e[k]) && e[k] >= min && e[k] <= max) out[k] = e[k];
  }
  if (SPRACHEN.includes(e.sprache)) out.sprache = e.sprache;
  return out;
}

const NAMEN = {
  tageNachFaelligkeit: 'Tage nach Fälligkeit',
  abstandTage: 'Abstand zwischen zwei Erinnerungen',
  maxAnzahl: 'Höchstzahl der Erinnerungen',
};

/**
 * Änderung prüfen und mit dem aktuellen Stand zusammenführen.
 * @returns {{ ok: true, wert: object } | { ok: false, meldung: string }}
 */
export function erinnerungenAendern(aktuell, aenderung) {
  if (!istObjekt(aenderung)) return { ok: false, meldung: 'Die Einstellungen fehlen oder sind kein Objekt.' };
  const out = { ...erinnerungenLesen({ erinnerungen: aktuell }) };
  for (const k of ['aktiv', 'kopieAnMich']) {
    if (aenderung[k] === undefined) continue;
    if (typeof aenderung[k] !== 'boolean') return { ok: false, meldung: `"${k}" muss true oder false sein.` };
    out[k] = aenderung[k];
  }
  for (const [k, [min, max]] of Object.entries(GRENZEN_ERINNERUNGEN)) {
    if (aenderung[k] === undefined) continue;
    if (!Number.isInteger(aenderung[k]) || aenderung[k] < min || aenderung[k] > max) {
      return { ok: false, meldung: `${NAMEN[k]}: erlaubt sind ganze Zahlen von ${min} bis ${max}.` };
    }
    out[k] = aenderung[k];
  }
  if (aenderung.sprache !== undefined) {
    if (aenderung.sprache !== null && !SPRACHEN.includes(aenderung.sprache)) {
      return { ok: false, meldung: 'Die Sprache muss de, en, tr oder leer (automatisch) sein.' };
    }
    out.sprache = aenderung.sprache;
  }
  return { ok: true, wert: out };
}

// ---------- Termin der Erinnerung ----------

/**
 * Frühester Berliner Kalendertag für die nächste automatische Erinnerung (ohne Rücksicht auf heute).
 * null, wenn keine mehr kommt (Höchstzahl erreicht oder keine Fälligkeit).
 * @param {{ dueDate: string|null, anzahl: number, letzteTag: string|null, einstellungen: object }} o
 */
export function erinnerungAbTag({ dueDate: faellig, anzahl, letzteTag, einstellungen }) {
  if (!isValidIsoDate(faellig) || anzahl >= einstellungen.maxAnzahl) return null;
  let tag = addDays(faellig, einstellungen.tageNachFaelligkeit);
  if (isValidIsoDate(letzteTag)) {
    const nachAbstand = addDays(letzteTag, einstellungen.abstandTage);
    if (nachAbstand > tag) tag = nachAbstand;
  }
  return tag;
}

/** Ist heute eine automatische Erinnerung dran? (ohne Bezahlt-, Pausen- und Tarifprüfung) */
export function erinnerungFaellig({ dueDate: faellig, anzahl, letzteTag, einstellungen, heute }) {
  if (isValidIsoDate(letzteTag) && letzteTag >= heute) return false; // höchstens eine je Tag
  const ab = erinnerungAbTag({ dueDate: faellig, anzahl, letzteTag, einstellungen });
  return ab !== null && ab <= heute;
}

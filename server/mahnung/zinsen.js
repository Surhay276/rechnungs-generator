// Verzugszinsen und Verzugspauschale (Phase G, Teil 4): reine Funktionen ohne Datenbank.
// Geld in Cent, Zinsrechnung mit BigInt, nie Gleitkomma.
//
// Rechtliche Grundlage (Stand der Tabelle unten):
//   § 247 BGB  Basiszinssatz, ändert sich zum 1. Januar und 1. Juli, veröffentlicht von der Deutschen Bundesbank.
//   § 286 BGB  Verzug. Ein Zahlungsziel, das nur auf der Rechnung steht, ist einseitig und keine vereinbarte
//              Zeit nach dem Kalender (§ 286 Abs. 2 Nr. 1 und 2 verlangen eine Vereinbarung). Verzug tritt deshalb
//              erst durch die Mahnung ein (§ 286 Abs. 1) oder spätestens 30 Tage nach Fälligkeit und Zugang der
//              Rechnung (§ 286 Abs. 3). Geschäftskunden: erster Zinstag ist der Tag nach der ersten Mahnung oder
//              der 31. Tag nach der Fälligkeit, was früher ist (nie vor dem Tag nach der Fälligkeit).
//              Verbraucher: Wir rechnen vorsichtig erst ab dem Tag nach der ersten Mahnung (§ 286 Abs. 1).
//              Die 30-Tage-Regel verlangt bei Verbrauchern einen Hinweis auf der Rechnung, den wir nicht sicher
//              erkennen können; darum nutzen wir sie dort nicht.
//   § 288 BGB  Verzugszinsen: Verbraucher Basiszinssatz + 5 Prozentpunkte (Abs. 1), Rechtsgeschäfte ohne
//              Verbraucher + 9 Prozentpunkte (Abs. 2). Pauschale 40 Euro nur ohne Verbraucher (Abs. 5).
//   § 289 BGB  Keine Zinseszinsen: Zinsen laufen nur auf den offenen Rechnungsbetrag.
//
// Rechenweg:
//   - Taggenau, Tagesbasis 365 (auch in Schaltjahren, act/365): Zinsen = offen × Satz × Tage / 365.
//   - Der Zeitraum zählt beide Randtage mit (von und bis jeweils einschließlich).
//   - Je Halbjahr gilt der Basiszinssatz, der am 1.1. bzw. 1.7. dieses Halbjahrs gilt.
//   - Eine Teilzahlung mindert den offenen Betrag ab ihrem Zahlungstag (an diesem Tag laufen keine Zinsen
//     mehr auf den gezahlten Teil).
//   - Gerundet wird kaufmännisch auf ganze Cent, einmal je Zinsabschnitt (gleicher Satz). Die Summe der
//     Abschnitte ist der Zinsbetrag; so geht die Tabelle in der Mahnung immer genau auf.
import { addDays, daysBetween, isValidIsoDate } from '../../shared/dates.js';

/**
 * Basiszinssatz nach § 247 BGB in Basispunkten (1 % = 100), gültig ab dem genannten Tag.
 * Quelle: Deutsche Bundesbank, Pressemitteilungen zum Basiszinssatz (www.bundesbank.de).
 *
 * PFLEGE: Halbjährlich nachtragen, jeweils zum 1.1. und 1.7. (die Bundesbank veröffentlicht den neuen
 * Wert wenige Tage vorher). Jedes Halbjahr bekommt eine eigene Zeile, auch wenn sich der Wert nicht
 * ändert: Fehlt das Halbjahr, rechnet satzAm() mit dem letzten Wert weiter und meldet satzFehlt = true.
 */
export const BASISZINS = Object.freeze([
  ['2016-07-01', -88],
  ['2017-01-01', -88],
  ['2017-07-01', -88],
  ['2018-01-01', -88],
  ['2018-07-01', -88],
  ['2019-01-01', -88],
  ['2019-07-01', -88],
  ['2020-01-01', -88],
  ['2020-07-01', -88],
  ['2021-01-01', -88],
  ['2021-07-01', -88],
  ['2022-01-01', -88],
  ['2022-07-01', -88],
  ['2023-01-01', 162],
  ['2023-07-01', 312],
  ['2024-01-01', 362],
  ['2024-07-01', 337],
  ['2025-01-01', 227],
  ['2025-07-01', 127],
  ['2026-01-01', 127],
  ['2026-07-01', 152],
].map(([ab, bp]) => Object.freeze({ ab, bp })));

/** Aufschlag auf den Basiszinssatz in Basispunkten (§ 288 Abs. 1 und 2 BGB). */
export const AUFSCHLAG_VERBRAUCHER_BP = 500;
export const AUFSCHLAG_GESCHAEFT_BP = 900;
/** Verzugspauschale nach § 288 Abs. 5 BGB in Cent (nur Geschäftskunden). */
export const PAUSCHALE_CENT = 4000;
/** Tagesbasis der Zinsrechnung. */
export const TAGE_IM_JAHR = 365;

/** Erster Tag des Halbjahrs, in dem der Tag liegt (1.1. oder 1.7.). */
export function halbjahrBeginn(tag) {
  return `${tag.slice(0, 4)}-${Number(tag.slice(5, 7)) < 7 ? '01' : '07'}-01`;
}

/** Erster Tag des folgenden Halbjahrs. */
export function naechstesHalbjahr(tag) {
  const jahr = Number(tag.slice(0, 4));
  return Number(tag.slice(5, 7)) < 7 ? `${jahr}-07-01` : `${jahr + 1}-01-01`;
}

/**
 * Basiszinssatz an einem Tag.
 * @returns {{ bp: number, fehlt: boolean }} fehlt = true, wenn das Halbjahr nicht in der Tabelle steht
 *   (dann gilt der letzte bekannte Wert bzw. vor Beginn der Tabelle der erste).
 */
export function basiszinsAm(tag, tabelle = BASISZINS) {
  if (!isValidIsoDate(tag)) throw new Error(`Ungültiges Datum: ${tag}`);
  let treffer = null;
  for (const z of tabelle) if (z.ab <= tag) treffer = z;
  if (!treffer) return { bp: tabelle[0].bp, fehlt: true };
  const letzte = tabelle[tabelle.length - 1];
  return { bp: treffer.bp, fehlt: treffer === letzte && halbjahrBeginn(tag) > letzte.ab };
}

/** Heutiger Tag in Berlin als 'YYYY-MM-DD'. */
const berlinHeute = (jetzt) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(jetzt);

/**
 * Pflege-Hinweis für den Basiszinssatz: Text, wenn für das laufende Halbjahr (Berlin) keine Zeile in BASISZINS
 * steht, sonst null. Der Server schreibt ihn beim Start ins Log (server/index.js), der Test meldet ihn,
 * ohne zu scheitern. Werte nie raten: nur aus der Veröffentlichung der Bundesbank nachtragen.
 */
export function basiszinsHinweis(jetzt = new Date(), tabelle = BASISZINS) {
  const heute = berlinHeute(jetzt);
  if (!basiszinsAm(heute, tabelle).fehlt) return null;
  return `Basiszinssatz fehlt für das Halbjahr ab ${halbjahrBeginn(heute)}: bitte in server/mahnung/zinsen.js (BASISZINS) `
    + 'nach der Veröffentlichung der Deutschen Bundesbank nachtragen. Bis dahin rechnen Mahnungen mit dem letzten Wert.';
}

/** Kaufmännisch gerundete Ganzzahldivision für BigInt (halbe Cent weg von null). */
export function rundeBig(zaehler, nenner) {
  if (nenner <= 0n) throw new Error('Nenner muss positiv sein');
  const neg = zaehler < 0n;
  const a = neg ? -zaehler : zaehler;
  const q = (2n * a + nenner) / (2n * nenner);
  return neg ? -q : q;
}

const ganz = (v) => Number.isSafeInteger(v);

/**
 * Verzugszinsen für einen offenen Betrag, taggenau über Halbjahresgrenzen.
 * @param {object} o
 * @param {number} o.betragCent  zu zahlender Rechnungsbetrag (vor Zahlungen)
 * @param {{ datum: string, betragCent: number }[]} [o.zahlungen]  Zahlungseingänge
 * @param {string|null} o.von  erster Zinstag (Verzugsbeginn), null = keine Zinsen
 * @param {string} o.bis       letzter Zinstag (einschließlich)
 * @param {number} o.aufschlagBp  500 (Verbraucher) oder 900 (Geschäftskunde)
 * @returns {{ zinsenCents: number, von: string|null, bis: string|null, tage: number, satzBp: number|null, satzFehlt: boolean,
 *   perioden: { von: string, bis: string, tage: number, basisBp: number, satzBp: number, offenCents: number, zinsenCents: number, satzFehlt: boolean }[] }}
 */
export function verzugszinsen({ betragCent, zahlungen = [], von, bis, aufschlagBp, tabelle = BASISZINS }) {
  const leer = { zinsenCents: 0, von: null, bis: null, tage: 0, satzBp: null, satzFehlt: false, perioden: [] };
  if (!ganz(betragCent) || betragCent <= 0 || !isValidIsoDate(von) || !isValidIsoDate(bis) || bis < von) return leer;
  if (!ganz(aufschlagBp)) throw new Error('aufschlagBp fehlt');
  const zahl = [...zahlungen]
    .filter((z) => isValidIsoDate(z?.datum) && ganz(z?.betragCent) && z.betragCent > 0)
    .sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0));
  /** Offener Betrag am Tag (Zahlungen bis einschließlich dieses Tages abgezogen). */
  const offenAm = (tag) => Math.max(0, betragCent - zahl.filter((z) => z.datum <= tag).reduce((s, z) => s + z.betragCent, 0));

  // Abschnitte: Halbjahresgrenzen, gleiche Sätze nebeneinander zusammengefasst
  const abschnitte = [];
  for (let a = von; a <= bis;) {
    const ende = addDays(naechstesHalbjahr(a), -1);
    const b = ende < bis ? ende : bis;
    const basis = basiszinsAm(a, tabelle);
    const satzBp = basis.bp + aufschlagBp;
    const vorher = abschnitte[abschnitte.length - 1];
    if (vorher && vorher.satzBp === satzBp && vorher.satzFehlt === basis.fehlt) vorher.bis = b;
    else abschnitte.push({ von: a, bis: b, basisBp: basis.bp, satzBp, satzFehlt: basis.fehlt });
    a = addDays(b, 1);
  }

  const perioden = [];
  let summe = 0;
  for (const ab of abschnitte) {
    // Tage × offener Betrag, Teilzahlungen teilen den Abschnitt
    const grenzen = zahl.map((z) => z.datum).filter((d) => d > ab.von && d <= ab.bis);
    let tagSumme = 0n;
    let start = ab.von;
    for (const g of [...new Set(grenzen), addDays(ab.bis, 1)]) {
      const tage = daysBetween(start, g);
      if (tage > 0) tagSumme += BigInt(offenAm(start)) * BigInt(tage);
      start = g;
    }
    const zinsen = Number(rundeBig(tagSumme * BigInt(ab.satzBp), BigInt(TAGE_IM_JAHR) * 10_000n));
    const tage = daysBetween(ab.von, ab.bis) + 1;
    perioden.push({ ...ab, tage, offenCents: offenAm(ab.von), zinsenCents: zinsen });
    summe += zinsen;
  }
  return {
    zinsenCents: summe,
    von,
    bis,
    tage: daysBetween(von, bis) + 1,
    satzBp: perioden.length ? perioden[perioden.length - 1].satzBp : null,
    satzFehlt: perioden.some((p) => p.satzFehlt),
    perioden,
  };
}

// ---------- Geschäftskunde oder Verbraucher ----------

// Rechtsformen im Kundennamen, die keine natürliche Person (§ 13 BGB) sind oder ein Handelsgewerbe zeigen.
const RECHTSFORM = /(?:^|[\s,(])(?:gmbh|mbh|ag|ug|kg|kgaa|ohg|gbr|e\.\s?k\.?|e\.\s?kfm\.?|e\.\s?kfr\.?|e\.\s?v\.?|eg|se|partg|ltd\.?|llc|inc\.?|plc|corp\.?|s\.?a\.?r\.?l\.?|s\.?r\.?l\.?|b\.?v\.?|a\.ş\.?|şti\.?)(?=$|[\s,.)&])/iu;
const LEITWEG = /^\d{2,12}-/; // wie shared/view.js
const B2B_STEUERARTEN = new Set(['AE', 'K']); // Reverse-Charge und innergemeinschaftliche Lieferung

/**
 * Ist der Kunde ein Geschäftskunde (kein Verbraucher, § 288 Abs. 2 BGB)?
 * Merkmale aus der Rechnung: USt-IdNr. des Kunden, öffentlicher Auftraggeber oder Leitweg-ID,
 * Reverse-Charge oder innergemeinschaftliche Lieferung, Rechtsform im Namen.
 * Ohne Merkmal gilt der Kunde als Verbraucher (der vorsichtigere Fall).
 * @param {object} data Rechnungsobjekt der Gratis-App
 * @param {'auto'|'verbraucher'|'unternehmen'} [einstellung] überschreibt die Erkennung
 * @returns {{ geschaeftskunde: boolean, grund: 'einstellung'|'ust_id'|'oeffentlich'|'leitweg_id'|'steuerart'|'rechtsform'|'keine_merkmale' }}
 */
export function kundenart(data, einstellung = 'auto') {
  if (einstellung === 'unternehmen') return { geschaeftskunde: true, grund: 'einstellung' };
  if (einstellung === 'verbraucher') return { geschaeftskunde: false, grund: 'einstellung' };
  const k = data?.customer && typeof data.customer === 'object' ? data.customer : {};
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  if (text(k.vatId)) return { geschaeftskunde: true, grund: 'ust_id' };
  if (k.isPublic === true) return { geschaeftskunde: true, grund: 'oeffentlich' };
  if (LEITWEG.test(text(k.reference))) return { geschaeftskunde: true, grund: 'leitweg_id' };
  const items = Array.isArray(data?.items) ? data.items : [];
  if (items.some((i) => B2B_STEUERARTEN.has(i?.taxType))) return { geschaeftskunde: true, grund: 'steuerart' };
  if (RECHTSFORM.test(text(k.name))) return { geschaeftskunde: true, grund: 'rechtsform' };
  return { geschaeftskunde: false, grund: 'keine_merkmale' };
}

/** Tage nach Fälligkeit und Zugang, nach denen ein Geschäftskunde ohne Mahnung in Verzug ist (§ 286 Abs. 3 BGB). */
export const VERZUG_OHNE_MAHNUNG_TAGE = 30;

/**
 * Erster Zinstag (Verzugsbeginn), siehe § 286 oben.
 * Geschäftskunden: Tag nach der ersten Mahnung oder Tag nach Ablauf von 30 Tagen ab Fälligkeit, was früher ist,
 * frühestens der Tag nach der Fälligkeit. Verbraucher: Tag nach der ersten Mahnung (sonst null).
 */
export function verzugsbeginn({ geschaeftskunde, dueDate, ersteMahnungTag = null }) {
  const nachMahnung = isValidIsoDate(ersteMahnungTag) ? addDays(ersteMahnungTag, 1) : null;
  if (!geschaeftskunde) return nachMahnung;
  if (!isValidIsoDate(dueDate)) return null;
  const nachFrist = addDays(dueDate, VERZUG_OHNE_MAHNUNG_TAGE + 1);
  const fruehestens = addDays(dueDate, 1);
  const beginn = nachMahnung && nachMahnung < nachFrist ? nachMahnung : nachFrist;
  return beginn < fruehestens ? fruehestens : beginn;
}

/** Zinssatz in Basispunkten als Text: 1052 → „10,52“ (de, tr) bzw. „10.52“ (en). */
export function satzText(bp, sprache = 'de') {
  if (!ganz(bp)) return '';
  const neg = bp < 0;
  const a = Math.abs(bp);
  const text = `${Math.floor(a / 100)}${sprache === 'en' ? '.' : ','}${String(a % 100).padStart(2, '0')}`;
  return neg ? `-${text}` : text;
}

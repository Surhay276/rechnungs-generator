// Begrüßung nach Tageszeit und Wochentag (reine Logik ohne DOM, läuft im Browser und in Node).
// Genutzt von der Gast-Startseite (web/js/start.js) und der Konto-Übersicht (konto/js/dashboard-logik.js).
// Stunde und Wochentag kommen aus der lokalen Zeit des Geräts. Die Variante hängt am Datum
// (tagesZufall), damit sie über den Tag gleich bleibt und nicht bei jedem Neuladen wechselt.

/** Varianten je Tageszeit, jeweils ohne Satzzeichen am Ende (Frage endet mit „?“). */
export const VARIANTEN = Object.freeze({
  morgen: Object.freeze(['Guten Morgen', 'Einen schönen Morgen', 'Frisch in den Tag']),
  mittag: Object.freeze(['Mahlzeit', 'Schönen Mittag']),
  nachmittag: Object.freeze(['Schönen Nachmittag', 'Guten Nachmittag']),
  abend: Object.freeze(['Guten Abend', 'Schönen Abend', 'Noch fleißig?']),
  nacht: Object.freeze(['Hallo Nachteule', 'Noch wach?', 'Fleißig zu später Stunde']),
});

/** Besondere Grüße, sie gehen den Varianten vor. */
export const BESONDERE = Object.freeze({
  wochenstart: 'Guten Start in die Woche',
  fastWochenende: 'Fast Wochenende',
  wochenende: 'Schönes Wochenende',
});

/** Tageszeit zur Stunde 0 bis 23: 5 bis 10 Morgen, 11 bis 13 Mittag, 14 bis 17 Nachmittag, 18 bis 22 Abend, sonst Nacht. */
export function tageszeit(stunde) {
  const h = Number(stunde);
  if (!Number.isInteger(h) || h < 0 || h > 23) return 'tag';
  if (h >= 5 && h <= 10) return 'morgen';
  if (h >= 11 && h <= 13) return 'mittag';
  if (h >= 14 && h <= 17) return 'nachmittag';
  if (h >= 18 && h <= 22) return 'abend';
  return 'nacht';
}

/** Ganze Zahl ≥ 0 aus dem Kalendertag (lokale Zeit): gleicher Tag, gleiche Zahl. */
export function tagesZufall(datum) {
  const d = datum instanceof Date ? datum : new Date(datum);
  if (Number.isNaN(d.getTime())) return 0;
  // Tageszähler seit 1970 nach lokalem Datum, gemischt, damit benachbarte Tage nicht im Gleichschritt laufen
  const tag = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  return (Math.imul(tag ^ 0x5bd1e995, 2654435761) >>> 0) % 1000003;
}

/**
 * Vorname nur, wenn er eindeutig nach einem Personennamen aussieht: zwei oder mehr Wörter aus Buchstaben
 * (Vor- und Nachname), erstes Wort keine Anrede, kein Titel und kein Abteilungsname. Sonst leer.
 * Gedacht für das Feld „Ansprechpartner“ der Gratis-App.
 */
const KEIN_VORNAME = new Set([
  'herr', 'frau', 'hr', 'fr', 'dr', 'prof', 'dipl', 'ing', 'mr', 'mrs', 'ms',
  'team', 'buchhaltung', 'vertrieb', 'verwaltung', 'büro', 'info', 'service', 'support', 'kontakt',
  'abteilung', 'geschäftsführung', 'inhaber', 'inhaberin', 'firma', 'die', 'der', 'das',
]);
export function vornameAus(name) {
  const woerter = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (woerter.length < 2 || woerter.length > 4) return '';
  if (!woerter.every((w) => /^\p{L}[\p{L}'’-]*\.?$/u.test(w))) return '';
  const erstes = woerter[0];
  if (erstes.endsWith('.') || erstes.length < 2 || erstes.length > 20) return '';
  if (!/^\p{Lu}\p{Ll}/u.test(erstes)) return '';
  if (KEIN_VORNAME.has(erstes.toLowerCase())) return '';
  return erstes;
}

/** Hängt den Vornamen an: „Guten Morgen, Max“, bei Fragen vor dem „?“: „Noch wach, Max?“. */
function mitName(text, vorname) {
  const name = String(vorname ?? '').trim();
  if (!name) return text;
  return text.endsWith('?') ? `${text.slice(0, -1)}, ${name}?` : `${text}, ${name}`;
}

/**
 * Kurzer Gruß.
 * @param {{ stunde: number, wochentag?: number, vorname?: string, zufall?: number }} p
 *   stunde 0 bis 23, wochentag wie Date#getDay (0 = Sonntag), zufall z. B. aus tagesZufall.
 */
export function begruessung({ stunde, wochentag, vorname = '', zufall = 0 } = {}) {
  const zeit = tageszeit(stunde);
  if (zeit === 'tag') return mitName('Hallo', vorname);
  const tag = Number(wochentag);
  let text;
  if (tag === 1 && zeit === 'morgen') text = BESONDERE.wochenstart;
  else if (tag === 5 && zeit === 'nachmittag') text = BESONDERE.fastWochenende;
  else if ((tag === 0 || tag === 6) && zeit !== 'abend' && zeit !== 'nacht') text = BESONDERE.wochenende;
  else {
    const liste = VARIANTEN[zeit];
    const z = Math.abs(Math.trunc(Number(zufall) || 0));
    text = liste[z % liste.length];
  }
  return mitName(text, vorname);
}

/** Gruß für einen Zeitpunkt (Standard: jetzt) in lokaler Zeit. */
export function begruessungFuer(datum = new Date(), vorname = '') {
  return begruessung({ stunde: datum.getHours(), wochentag: datum.getDay(), vorname, zufall: tagesZufall(datum) });
}

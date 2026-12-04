// DATEV-Format (EXTF, Version 700): Kopfzeile, Spalten und Zeilen für den Buchungsstapel
// (Kategorie 21, Formatversion 13) und die Debitoren/Kreditoren-Stammdaten (Kategorie 16, Formatversion 5).
// Reine Logik ohne Datenbank. Ausgabe als Windows-1252, Trenner ';', Texte in Anführungszeichen, CRLF.
//
// Quellen für Aufbau, Feldreihenfolge und Feldlängen:
//   DATEV Developer Portal, DATEV-Format: https://developer.datev.de/datev/platform/en/dtvf
//     (Header: https://developer.datev.de/datev/platform/en/dtvf/formate/header)
//   Gegenprobe Open Source: ledermann/datev (Ruby, lib/datev/base/header.rb, booking.rb, contact.rb)
//     und ameax/datev-extf (PHP, src/DatevExtfWriter.php mit den Spaltenüberschriften).
//   Beide stimmen überein: 31 Felder in der Kopfzeile, 125 Spalten im Buchungsstapel (Formatversion 13),
//   254 Spalten bei Debitoren/Kreditoren (Formatversion 5).

// ---------- Windows-1252 ----------

/** Zeichen 0x80 bis 0x9F in Windows-1252 (0x81, 0x8D, 0x8F, 0x90, 0x9D sind frei). */
const CP1252_SONDER = new Map([
  [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84], [0x2026, 0x85], [0x2020, 0x86], [0x2021, 0x87],
  [0x02c6, 0x88], [0x2030, 0x89], [0x0160, 0x8a], [0x2039, 0x8b], [0x0152, 0x8c], [0x017d, 0x8e],
  [0x2018, 0x91], [0x2019, 0x92], [0x201c, 0x93], [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
  [0x02dc, 0x98], [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b], [0x0153, 0x9c], [0x017e, 0x9e], [0x0178, 0x9f],
]);

/** Ersatzzeichen für alles, was Windows-1252 nicht kennt. */
export const ERSATZ = '?';

/** Byte für einen Codepoint oder null, wenn Windows-1252 ihn nicht darstellen kann. */
function cp1252Byte(cp) {
  if (cp < 0x80) return cp;
  if (cp >= 0xa0 && cp <= 0xff) return cp;
  return CP1252_SONDER.get(cp) ?? null;
}

/** Kann Windows-1252 den Text ohne Ersatz darstellen? */
export const darstellbar = (text) => [...String(text)].every((z) => cp1252Byte(z.codePointAt(0)) !== null);

/**
 * Text nach Windows-1252. Nicht darstellbare Zeichen: erst ohne Akzent versuchen (ő → o, ł bleibt ?),
 * sonst ERSATZ. Liefert einen Buffer.
 */
export function cp1252(text) {
  const bytes = [];
  for (const zeichen of String(text)) {
    const b = cp1252Byte(zeichen.codePointAt(0));
    if (b !== null) { bytes.push(b); continue; }
    const basis = zeichen.normalize('NFKD').replace(/[̀-ͯ]/g, '');
    const teile = [...basis];
    if (basis && basis !== zeichen && teile.every((t) => cp1252Byte(t.codePointAt(0)) !== null)) {
      for (const t of teile) bytes.push(cp1252Byte(t.codePointAt(0)));
    } else {
      bytes.push(ERSATZ.charCodeAt(0));
    }
  }
  return Buffer.from(bytes);
}

/** Windows-1252 zurück in Text (für Tests und Prüfungen). */
export function cp1252Lesen(buffer) {
  const rueck = new Map([...CP1252_SONDER].map(([cp, b]) => [b, cp]));
  let text = '';
  for (const b of buffer) text += String.fromCodePoint(rueck.get(b) ?? b);
  return text;
}

// ---------- Feldwerte ----------

/** Text für ein Textfeld: Steuerzeichen und Zeilenumbrüche zu Leerzeichen, gekürzt, in Anführungszeichen. */
export function textFeld(wert, max) {
  if (wert === null || wert === undefined) return '';
  let s = String(wert).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (max) s = [...s].slice(0, max).join('');
  if (s === '') return '';
  return `"${s.replace(/"/g, '""')}"`;
}

/** Betrag in Cent als DATEV-Betrag ohne Vorzeichen: 123456 → "1234,56". */
export function betrag(cents) {
  const n = BigInt(cents);
  const a = n < 0n ? -n : n;
  return `${a / 100n},${String(a % 100n).padStart(2, '0')}`;
}

/** ISO-Datum → TTMM (Belegdatum). */
export function ttmm(iso) {
  const [, m, t] = String(iso).split('-');
  return `${t}${m}`;
}

/** ISO-Datum → TTMMJJJJ. */
export function ttmmjjjj(iso) {
  if (!iso) return '';
  const [j, m, t] = String(iso).split('-');
  return `${t}${m}${j}`;
}

/** ISO-Datum → JJJJMMTT (Kopfzeile). */
export const jjjjmmtt = (iso) => (iso ? String(iso).replace(/-/g, '') : '');

/** Zeitpunkt als JJJJMMTTHHMMSSmmm in Berliner Zeit (Kopfzeile „Erzeugt am“). */
export function erzeugtAm(jetzt = new Date()) {
  const teile = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(jetzt).map((p) => [p.type, p.value]));
  const ms = String(jetzt.getUTCMilliseconds()).padStart(3, '0');
  return `${teile.year}${teile.month}${teile.day}${teile.hour}${teile.minute}${teile.second}${ms}`;
}

/**
 * Belegfeld 1 (Rechnungsnummer): DATEV erlaubt nur A-Z, a-z, 0-9 und $ & % * + - /, höchstens 36 Zeichen.
 * Andere Zeichen werden zu '-'. Liefert { wert, geaendert }.
 */
export function belegfeld(nummer) {
  const roh = String(nummer ?? '').trim();
  const ersetzt = roh.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9$&%*+\-/]/g, '-');
  const wert = ersetzt.slice(0, 36);
  return { wert, geaendert: wert !== roh, gekuerzt: ersetzt.length > 36 };
}

// ---------- Kopfzeile ----------

export const KATEGORIE_BUCHUNGEN = 21;
export const KATEGORIE_DEBITOREN = 16;
export const KOPF_FELDER = 31;

/**
 * Kopfzeile (31 Felder). Reihenfolge laut DATEV: 1 Kennzeichen, 2 Versionsnummer, 3 Datenkategorie,
 * 4 Formatname, 5 Formatversion, 6 Erzeugt am, 7 Importiert, 8 Herkunft, 9 Exportiert von,
 * 10 Importiert von, 11 Beraternummer, 12 Mandantennummer, 13 WJ-Beginn, 14 Sachkontenlänge,
 * 15 Datum von, 16 Datum bis, 17 Bezeichnung, 18 Diktatkürzel, 19 Buchungstyp, 20 Rechnungslegungszweck,
 * 21 Festschreibung, 22 WKZ, 23 reserviert, 24 Derivatskennzeichen, 25 reserviert, 26 reserviert,
 * 27 Sachkontenrahmen, 28 ID der Branchenlösung, 29 reserviert, 30 reserviert, 31 Anwendungsinformation.
 * Bei Stammdaten (Kategorie 16) bleiben Datum von/bis, Bezeichnung, Buchungstyp bis WKZ leer.
 * @returns {string[]} Feldwerte (schon formatiert)
 */
export function kopfFelder({ kategorie, jetzt, beraternummer, mandantennummer, wjBeginn, sachkontenlaenge, von, bis, bezeichnung, kontenrahmen }) {
  const buchungen = kategorie === KATEGORIE_BUCHUNGEN;
  return [
    '"EXTF"',
    '700',
    String(kategorie),
    buchungen ? '"Buchungsstapel"' : '"Debitoren/Kreditoren"',
    buchungen ? '13' : '5',
    erzeugtAm(jetzt),
    '',
    '"RE"',
    '"Saldwell"',
    '""',
    String(beraternummer),
    String(mandantennummer),
    jjjjmmtt(wjBeginn),
    String(sachkontenlaenge),
    buchungen ? jjjjmmtt(von) : '',
    buchungen ? jjjjmmtt(bis) : '',
    buchungen ? textFeld(bezeichnung, 30) || '""' : '""',
    '""',
    buchungen ? '1' : '',   // Buchungstyp 1 = Finanzbuchführung
    buchungen ? '0' : '',   // Rechnungslegungszweck 0 = unabhängig
    buchungen ? '0' : '',   // Festschreibung 0 = keine
    buchungen ? '"EUR"' : '""',
    '',
    '""',
    '',
    '',
    `"${kontenrahmen === 'SKR04' ? '04' : '03'}"`,
    '',
    '',
    '""',
    '""',
  ];
}

// ---------- Spalten ----------

const nummeriert = (von, bis, f) => Array.from({ length: bis - von + 1 }, (_, i) => f(von + i)).flat();

/** Spaltenüberschriften Buchungsstapel, Formatversion 13 (125 Spalten). */
export const BUCHUNG_SPALTEN = Object.freeze([
  'Umsatz (ohne Soll/Haben-Kz)', 'Soll/Haben-Kennzeichen', 'WKZ Umsatz', 'Kurs', 'Basis-Umsatz', 'WKZ Basis-Umsatz',
  'Konto', 'Gegenkonto (ohne BU-Schlüssel)', 'BU-Schlüssel', 'Belegdatum', 'Belegfeld 1', 'Belegfeld 2', 'Skonto',
  'Buchungstext', 'Postensperre', 'Diverse Adressnummer', 'Geschäftspartnerbank', 'Sachverhalt', 'Zinssperre', 'Beleglink',
  ...nummeriert(1, 8, (n) => [`Beleginfo - Art ${n}`, `Beleginfo - Inhalt ${n}`]),
  'KOST1 - Kostenstelle', 'KOST2 - Kostenstelle', 'Kost-Menge', 'EU-Land u. UStID', 'EU-Steuersatz', 'Abw. Versteuerungsart',
  'Sachverhalt L+L', 'Funktionsergänzung L+L', 'BU 49 Hauptfunktionstyp', 'BU 49 Hauptfunktionsnummer', 'BU 49 Funktionsergänzung',
  ...nummeriert(1, 20, (n) => [`Zusatzinformation - Art ${n}`, `Zusatzinformation - Inhalt ${n}`]),
  'Stück', 'Gewicht', 'Zahlweise', 'Forderungsart', 'Veranlagungsjahr', 'Zugeordnete Fälligkeit', 'Skontotyp', 'Auftragsnummer',
  'Buchungstyp', 'USt-Schlüssel (Anzahlungen)', 'EU-Land (Anzahlungen)', 'Sachverhalt L+L (Anzahlungen)', 'EU-Steuersatz (Anzahlungen)',
  'Erlöskonto (Anzahlungen)', 'Herkunft-Kz', 'Leerfeld', 'KOST-Datum', 'SEPA-Mandatsreferenz', 'Skontosperre', 'Gesellschaftername',
  'Beteiligtennummer', 'Identifikationsnummer', 'Zeichnernummer', 'Postensperre bis', 'Bezeichnung SoBil-Sachverhalt',
  'Kennzeichen SoBil-Buchung', 'Festschreibung', 'Leistungsdatum', 'Datum Zuord. Steuerperiode', 'Fälligkeit', 'Generalumkehr',
  'Steuersatz', 'Land', 'Abrechnungsreferenz', 'BVV-Position (Betriebsvermögensvergleich)', 'EU-Mitgliedstaat u. UStID (Ursprung)',
  'EU-Steuersatz (Ursprung)', 'Abw. Skontokonto',
]);

const bank = (n) => [`Bankleitzahl ${n}`, `Bankbezeichnung ${n}`, `Bank-Kontonummer ${n}`, `Länderkennzeichen ${n}`, `IBAN-Nr. ${n}`,
  'Leerfeld', `SWIFT-Code ${n}`, `Abw. Kontoinhaber ${n}`, `Kennz. Hauptbankverb. ${n}`, `Bankverbindung ${n} Gültig von`, `Bankverbindung ${n} Gültig bis`];

/** Spaltenüberschriften Debitoren/Kreditoren, Formatversion 5 (254 Spalten). */
export const DEBITOR_SPALTEN = Object.freeze([
  'Konto', 'Name (Adressatentyp Unternehmen)', 'Unternehmensgegenstand', 'Name (Adressatentyp natürl. Person)',
  'Vorname (Adressatentyp natürl. Person)', 'Name (Adressatentyp keine Angabe)', 'Adressatentyp', 'Kurzbezeichnung',
  'EU-Mitgliedstaat', 'EU-USt-IdNr.', 'Anrede', 'Titel/Akad.Grad', 'Adelstitel', 'Namensvorsatz', 'Adressart', 'Straße',
  'Postfach', 'Postleitzahl', 'Ort', 'Land', 'Versandzusatz', 'Adresszusatz', 'Abweichende Anrede', 'Abw. Zustellbezeichnung 1',
  'Abw. Zustellbezeichnung 2', 'Kennz. Korrespondenzadresse', 'Adresse Gültig von', 'Adresse Gültig bis', 'Telefon',
  'Bemerkung (Telefon)', 'Telefon Geschäftsleitung', 'Bemerkung (Telefon GL)', 'E-Mail', 'Bemerkung (E-Mail)', 'Internet',
  'Bemerkung (Internet)', 'Fax', 'Bemerkung (Fax)', 'Sonstige', 'Bemerkung (Sonstige)',
  ...nummeriert(1, 5, bank),
  'Leerfeld', 'Briefanrede', 'Grußformel', 'Kundennummer', 'Steuernummer', 'Sprache', 'Ansprechpartner', 'Vertreter',
  'Sachbearbeiter', 'Diverse-Konto', 'Ausgabeziel', 'Währungssteuerung', 'Kreditlimit (Debitor)', 'Zahlungsbedingung',
  'Fälligkeit in Tagen (Debitor)', 'Skonto in Prozent (Debitor)', 'Kreditoren-Ziel 1 (Tage)', 'Kreditoren-Skonto 1 (%)',
  'Kreditoren-Ziel 2 (Tage)', 'Kreditoren-Skonto 2 (%)', 'Kreditoren-Ziel 3 Brutto (Tage)', 'Kreditoren-Ziel 4 (Tage)',
  'Kreditoren-Skonto 4 (%)', 'Kreditoren-Ziel 5 (Tage)', 'Kreditoren-Skonto 5 (%)', 'Mahnung', 'Kontoauszug', 'Mahntext 1',
  'Mahntext 2', 'Mahntext 3', 'Kontoauszugstext', 'Mahnlimit Betrag', 'Mahnlimit %', 'Zinsberechnung', 'Mahnzinssatz 1',
  'Mahnzinssatz 2', 'Mahnzinssatz 3', 'Lastschrift', 'Leerfeld', 'Mandantenbank', 'Zahlungsträger',
  ...nummeriert(1, 15, (n) => [`Indiv. Feld ${n}`]),
  'Abweichende Anrede (Rechnungsadresse)', 'Adressart (Rechnungsadresse)', 'Straße (Rechnungsadresse)',
  'Postfach (Rechnungsadresse)', 'Postleitzahl (Rechnungsadresse)', 'Ort (Rechnungsadresse)', 'Land (Rechnungsadresse)',
  'Versandzusatz (Rechnungsadresse)', 'Adresszusatz (Rechnungsadresse)', 'Abw. Zustellbezeichnung 1 (Rechnungsadresse)',
  'Abw. Zustellbezeichnung 2 (Rechnungsadresse)', 'Adresse Gültig von (Rechnungsadresse)', 'Adresse Gültig bis (Rechnungsadresse)',
  ...nummeriert(6, 10, bank),
  'Nummer Fremdsystem', 'Insolvent',
  ...nummeriert(1, 10, (n) => [`SEPA-Mandatsreferenz ${n}`]),
  'Verknüpftes OPOS-Konto', 'Mahnsperre bis', 'Lastschriftsperre bis', 'Zahlungssperre bis', 'Gebührenberechnung',
  'Mahngebühr 1', 'Mahngebühr 2', 'Mahngebühr 3', 'Pauschalenberechnung', 'Verzugspauschale 1', 'Verzugspauschale 2',
  'Verzugspauschale 3', 'Alternativer Suchname', 'Status', 'Anschrift manuell geändert (Korrespondenzadresse)',
  'Anschrift individuell (Korrespondenzadresse)', 'Anschrift manuell geändert (Rechnungsadresse)',
  'Anschrift individuell (Rechnungsadresse)', 'Fristberechnung bei Debitor', 'Mahnfrist 1', 'Mahnfrist 2', 'Mahnfrist 3', 'Letzte Frist',
]);

/** Position (ab 0) einer Spalte; wirft bei Tippfehlern. */
function spalte(liste, name) {
  const i = liste.indexOf(name);
  if (i < 0) throw new Error(`Unbekannte DATEV-Spalte: ${name}`);
  return i;
}

/** Spaltenüberschriften als Zeile (ohne Anführungszeichen, wie in DATEV-Beispieldateien). */
const ueberschrift = (liste) => liste.join(';');

// ---------- Zeilen ----------

/**
 * Eine Buchung als Zeile (125 Felder).
 * @param {{ cents: number|bigint, sh: 'S'|'H', konto: number, gegenkonto: number, bu?: string, datum: string,
 *   beleg: string, text?: string, euUstId?: string, faellig?: string, leistungsdatum?: string,
 *   zusatz?: Array<[string, string]> }} b
 */
export function buchungZeile(b) {
  const f = new Array(BUCHUNG_SPALTEN.length).fill('');
  const setze = (name, wert) => { f[spalte(BUCHUNG_SPALTEN, name)] = wert; };
  setze('Umsatz (ohne Soll/Haben-Kz)', betrag(b.cents));
  setze('Soll/Haben-Kennzeichen', `"${b.sh}"`);
  setze('WKZ Umsatz', '"EUR"');
  setze('Konto', String(b.konto));
  setze('Gegenkonto (ohne BU-Schlüssel)', String(b.gegenkonto));
  if (b.bu) setze('BU-Schlüssel', textFeld(b.bu, 4));
  setze('Belegdatum', ttmm(b.datum));
  setze('Belegfeld 1', textFeld(b.beleg, 36));
  setze('Buchungstext', textFeld(b.text, 60));
  if (b.euUstId) setze('EU-Land u. UStID', textFeld(b.euUstId, 15));
  (b.zusatz ?? []).slice(0, 20).forEach(([art, inhalt], i) => {
    setze(`Zusatzinformation - Art ${i + 1}`, textFeld(art, 20));
    setze(`Zusatzinformation - Inhalt ${i + 1}`, textFeld(inhalt, 210));
  });
  if (b.leistungsdatum) setze('Leistungsdatum', ttmmjjjj(b.leistungsdatum));
  if (b.faellig) setze('Fälligkeit', ttmmjjjj(b.faellig));
  return f.join(';');
}

/** Umsatzsteuer-ID in Länderkennzeichen und Nummer teilen („DE 123 456 789“ → ['DE', '123456789']). */
export function ustIdTeilen(ustId) {
  const s = String(ustId ?? '').replace(/[\s.\-/]/g, '').toUpperCase();
  const m = /^([A-Z]{2})([A-Z0-9+*]{2,13})$/.exec(s);
  return m ? [m[1], m[2]] : null;
}

/**
 * Ein Debitor als Zeile (254 Felder).
 * @param {{ konto: number, name: string, ustId?: string, strasse?: string, plz?: string, ort?: string, land?: string,
 *   email?: string, kundennummer?: string }} d
 */
export function debitorZeile(d) {
  const f = new Array(DEBITOR_SPALTEN.length).fill('');
  const setze = (name, wert) => { f[spalte(DEBITOR_SPALTEN, name)] = wert; };
  setze('Konto', String(d.konto));
  // Ob Firma oder Privatperson, wissen die Rechnungsdaten nicht sicher: Adressatentyp 0 = keine Angabe
  setze('Name (Adressatentyp keine Angabe)', textFeld(d.name, 50));
  setze('Adressatentyp', '"0"');
  setze('Kurzbezeichnung', textFeld(d.name, 15));
  const ust = ustIdTeilen(d.ustId);
  if (ust) {
    setze('EU-Mitgliedstaat', textFeld(ust[0], 2));
    setze('EU-USt-IdNr.', textFeld(ust[1], 13));
  }
  if (d.strasse || d.plz || d.ort) setze('Adressart', '"STR"');
  setze('Straße', textFeld(d.strasse, 36));
  setze('Postleitzahl', textFeld(d.plz, 10));
  setze('Ort', textFeld(d.ort, 30));
  const land = String(d.land ?? '').toUpperCase();
  if (/^[A-Z]{2}$/.test(land)) setze('Land', `"${land}"`);
  setze('E-Mail', textFeld(d.email, 60));
  setze('Kundennummer', textFeld(d.kundennummer, 15));
  return f.join(';');
}

/** Ganze Datei als Text: Kopfzeile, Überschriften, Zeilen, jeweils mit CRLF. */
function datei(kopf, spalten, zeilen) {
  return [kopf.join(';'), ueberschrift(spalten), ...zeilen].map((z) => `${z}\r\n`).join('');
}

/** Buchungsstapel als Windows-1252-Buffer. */
export function buchungsstapelDatei(kopf, buchungen) {
  return cp1252(datei(kopfFelder({ ...kopf, kategorie: KATEGORIE_BUCHUNGEN }), BUCHUNG_SPALTEN, buchungen.map(buchungZeile)));
}

/** Debitoren/Kreditoren als Windows-1252-Buffer. */
export function debitorenDatei(kopf, debitoren) {
  return cp1252(datei(kopfFelder({ ...kopf, kategorie: KATEGORIE_DEBITOREN }), DEBITOR_SPALTEN, debitoren.map(debitorZeile)));
}

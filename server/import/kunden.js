// Kunden-CSV aus anderen Programmen in App-Kunden umwandeln (TP14 Umzug).
//
// Quellen für die Spalten (recherchiert Dezember 2026):
// - sevdesk: offizielle Import-Vorlage aus dem Hilfeartikel "Kontakte importieren"
//   (https://intercom.help/sevdesk/de/articles/9382275-kontakte-importieren, Vorlage
//   contact-template_de_DE.csv). Kopfzeile, Semikolon getrennt, UTF-8:
//   Kunden-Nr.;Anrede;Titel;Nachname;Vorname;Organisation;Namenszusatz;Position;Kategorie;IBAN;BIC;
//   Umsatzsteuer-ID;Strasse;PLZ;Ort;Land;Adress-Kategorie;Telefon;Telefon-Kategorie;Mobil;Fax;E-Mail;
//   E-Mail-Kategorie;Webseite;Webseiten-Kategorie;Beschreibung;Geburtstag;Tags;Debitoren/Kreditoren-Nr.;
//   Leitweg-ID / Leitwegsnummer
//   Annahme: Der Kontakt-Export nutzt dieselben Spalten (eine Export-Datei war öffentlich nicht zu finden).
// - Lexware Office (früher lexoffice): Hilfeartikel "Kontakte beim Account-Wechsel übertragen"
//   (https://help.lexware.de/de-form/articles/548116) nennt die Export-Spalten
//   Kundennummer, Firmenname, Anrede, Vorname, Nachname, Steuernummer, Adresszusatz 1, Straße 1, PLZ 1,
//   Ort 1, Land 1 (… 2 für die zweite Adresse), Telefon 1/2, E-Mail 1/2, Ansprechpartner 1 …
//   Die Import-Vorlage (https://help.lexware.de/de-form/articles/548267) heißt dagegen z. B.
//   "Straße (Rechnungsadresse)", "PLZ (Rechnungsadresse)", "Umsatzsteuer ID", "Geschäftlich (E-Mail)".
//   Beide Schreibweisen werden erkannt. Trennzeichen und Kodierung des Exports sind nicht dokumentiert.
// - Lexware faktura+auftrag (Desktop): FAQ 000012132 (https://www.lexware.de/support/faq/faq-beitrag/000012132):
//   Export über Datei > Export, Semikolon, Text in Anführungszeichen, ANSI (Windows-1252),
//   Feldnamen optional in der ersten Zeile. Die genauen Feldnamen sind nicht öffentlich;
//   sie laufen über die allgemeine Synonymliste.
// Weil die Spalten nicht überall sicher belegt sind, ist die Erkennung tolerant:
// Groß-/Kleinschreibung, Leerzeichen, Satzzeichen und Umlaut-Schreibweisen sind egal,
// und jedes Feld hat eine Liste von Synonymen.
import { createHash } from 'node:crypto';

export const CLIENT_ID_MUSTER = /^[A-Za-z0-9_-]{1,64}$/;

/** Spaltenname vereinheitlichen: "Straße (Rechnungsadresse)" → "strasserechnungsadresse". */
export function normiereKopf(k) {
  return String(k ?? '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

// Synonyme je Feld in Rangfolge (normierte Schreibweise). Die erste nicht leere Spalte gewinnt.
const FELDER = {
  kundennummer: ['kundennr', 'kundennummer', 'kdnr', 'kundenid', 'customernumber', 'customerno', 'customerid', 'debitorennummer', 'debitorennr', 'kontonummer'],
  firma: ['organisation', 'firmenname', 'firma', 'firma1', 'unternehmen', 'unternehmensname', 'company', 'companyname', 'organization', 'organisationsname'],
  name: ['name', 'kundenname', 'vollername', 'fullname', 'anzeigename', 'displayname', 'name1'],
  vorname: ['vorname', 'firstname', 'givenname'],
  nachname: ['nachname', 'familienname', 'lastname', 'surname', 'familyname'],
  strasse: ['strasse', 'strasserechnungsadresse', 'strasse1', 'strasseundhausnummer', 'strassehausnummer', 'strassenr', 'anschrift', 'adresse', 'street', 'streetaddress', 'address', 'addressline1', 'adresszeile1'],
  hausnummer: ['hausnummer', 'hausnr', 'housenumber', 'streetnumber'],
  zusatz: ['adresszusatz', 'adresszusatzrechnungsadresse', 'adresszusatz1', 'zusatz', 'addressline2', 'adresszeile2'],
  plz: ['plz', 'plzrechnungsadresse', 'plz1', 'postleitzahl', 'zip', 'zipcode', 'postalcode', 'postcode'],
  ort: ['ort', 'ortrechnungsadresse', 'ort1', 'stadt', 'city', 'town', 'wohnort'],
  land: ['land', 'landrechnungsadresse', 'land1', 'laendercode', 'landeskennzeichen', 'country', 'countrycode', 'staat'],
  email: ['email', 'emailadresse', 'geschaeftlichemail', 'email1', 'mail', 'emailaddress', 'bueroemail', 'privatemail', 'alternativemail', 'email2', 'emailansprechpartner', 'ansprechpartner1email'],
  ustid: ['umsatzsteuerid', 'ustidnr', 'ustid', 'ustidnummer', 'umsatzsteueridentifikationsnummer', 'umsatzsteueridnr', 'umsatzsteuernummer', 'vatid', 'vatnumber', 'vatregistrationnumber', 'vat'],
};

/** Format an den Kopfzeilen erkennen. */
export function erkenneFormat(kopf) {
  const k = new Set(kopf.map(normiereKopf));
  if (k.has('organisation') && (k.has('kundennr') || k.has('strasse') || k.has('debitorenkreditorennr'))) return 'sevdesk';
  if (k.has('firmenname') || k.has('strasse1') || k.has('strasserechnungsadresse') || k.has('geschaeftlichemail')) return 'lexware';
  return 'allgemein';
}

/** Ordnet jedem Feld die Spaltenindizes in Rangfolge zu. */
export function spaltenZuordnung(kopf) {
  const normiert = kopf.map(normiereKopf);
  const zuordnung = {};
  for (const [feld, synonyme] of Object.entries(FELDER)) {
    zuordnung[feld] = [];
    for (const s of synonyme) {
      normiert.forEach((n, i) => { if (n === s && !zuordnung[feld].includes(i)) zuordnung[feld].push(i); });
    }
  }
  return zuordnung;
}

// ---------- Länder ----------
const EU_EWR = ['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK', 'IS', 'LI', 'NO'];
const WEITERE = ['CH', 'GB', 'US', 'CA', 'AU', 'TR', 'UA', 'RS', 'BA', 'ME', 'MK', 'AL', 'XK', 'MD', 'CN', 'JP', 'IN', 'IL', 'AE', 'MC', 'SM', 'AD', 'VA', 'BR', 'MX', 'ZA', 'NZ', 'SG', 'KR', 'GE', 'AM', 'AZ', 'BY', 'RU', 'EG', 'MA', 'TN', 'IR', 'IQ', 'SY', 'LB', 'SA', 'QA', 'KW', 'PK', 'TH', 'VN', 'PH', 'ID', 'MY', 'HK', 'TW', 'AR', 'CL', 'CO', 'PE', 'NG', 'KE', 'GH'];
const LAENDER_CODES = new Set([...EU_EWR, ...WEITERE]);
// Deutsche und englische Namen (normiert) → ISO-3166-1 alpha-2
const LAENDER_NAMEN = {
  deutschland: 'DE', germany: 'DE', bundesrepublikdeutschland: 'DE', brd: 'DE', deu: 'DE',
  oesterreich: 'AT', osterreich: 'AT', austria: 'AT', aut: 'AT',
  schweiz: 'CH', switzerland: 'CH', che: 'CH', suisse: 'CH', svizzera: 'CH',
  liechtenstein: 'LI', luxemburg: 'LU', luxembourg: 'LU',
  belgien: 'BE', belgium: 'BE', niederlande: 'NL', netherlands: 'NL', holland: 'NL', thenetherlands: 'NL',
  frankreich: 'FR', france: 'FR', italien: 'IT', italy: 'IT', spanien: 'ES', spain: 'ES',
  portugal: 'PT', polen: 'PL', poland: 'PL', tschechien: 'CZ', czechia: 'CZ', czechrepublic: 'CZ', tschechischerepublik: 'CZ',
  slowakei: 'SK', slovakia: 'SK', slowenien: 'SI', slovenia: 'SI', ungarn: 'HU', hungary: 'HU',
  daenemark: 'DK', denmark: 'DK', schweden: 'SE', sweden: 'SE', finnland: 'FI', finland: 'FI',
  norwegen: 'NO', norway: 'NO', island: 'IS', iceland: 'IS', irland: 'IE', ireland: 'IE',
  griechenland: 'GR', greece: 'GR', kroatien: 'HR', croatia: 'HR', rumaenien: 'RO', romania: 'RO',
  bulgarien: 'BG', bulgaria: 'BG', zypern: 'CY', cyprus: 'CY', malta: 'MT',
  estland: 'EE', estonia: 'EE', lettland: 'LV', latvia: 'LV', litauen: 'LT', lithuania: 'LT',
  grossbritannien: 'GB', vereinigteskoenigreich: 'GB', unitedkingdom: 'GB', england: 'GB', uk: 'GB', greatbritain: 'GB', schottland: 'GB', scotland: 'GB', wales: 'GB', nordirland: 'GB',
  usa: 'US', vereinigtestaaten: 'US', unitedstates: 'US', unitedstatesofamerica: 'US', vereinigtestaatenvonamerika: 'US',
  kanada: 'CA', canada: 'CA', australien: 'AU', australia: 'AU', tuerkei: 'TR', turkei: 'TR', turkey: 'TR', turkiye: 'TR',
  ukraine: 'UA', serbien: 'RS', serbia: 'RS', bosnienundherzegowina: 'BA', bosniaandherzegovina: 'BA',
  montenegro: 'ME', nordmazedonien: 'MK', northmacedonia: 'MK', albanien: 'AL', albania: 'AL', kosovo: 'XK',
  china: 'CN', japan: 'JP', indien: 'IN', india: 'IN', israel: 'IL', monaco: 'MC',
  vereinigtearabischeemirate: 'AE', unitedarabemirates: 'AE', brasilien: 'BR', brazil: 'BR', mexiko: 'MX', mexico: 'MX',
  suedafrika: 'ZA', southafrica: 'ZA', neuseeland: 'NZ', newzealand: 'NZ', singapur: 'SG', singapore: 'SG',
  russland: 'RU', russia: 'RU', georgien: 'GE', georgia: 'GE',
};

/** Land (Name DE/EN oder Code) → ISO-2. Leer → 'DE'. Unbekannt → null. */
export function landCode(wert) {
  const roh = String(wert ?? '').trim();
  if (!roh) return 'DE';
  if (/^[A-Za-z]{2}$/.test(roh)) {
    const c = roh.toUpperCase();
    if (c === 'UK') return 'GB';
    if (c === 'EL') return 'GR'; // EU-Kürzel für Griechenland
    if (LAENDER_CODES.has(c)) return c;
  }
  return LAENDER_NAMEN[normiereKopf(roh)] ?? null;
}

// ---------- Hilfen ----------
const EMAIL_MUSTER = /^[^\s@"<>,;]+@[^\s@"<>,;]+\.[^\s@"<>,;]+$/;
const kuerze = (s, n) => (s.length > n ? s.slice(0, n) : s);
const einzeilig = (s) => String(s ?? '').replace(/\s*[\r\n]+\s*/g, ' ').replace(/\s+/g, ' ').trim();

function ersterWert(werte, indizes) {
  for (const i of indizes) {
    const v = einzeilig(werte[i]);
    if (v) return v;
  }
  return '';
}

/** Gekürzter SHA-256 als Hex. */
const hash = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

/** client_id für einen CSV-Kunden: stabil, damit ein zweiter Import nichts doppelt anlegt. */
export function kundenClientId(format, kunde) {
  if (kunde.reference) {
    const teil = kunde.reference.replace(/[^A-Za-z0-9_-]/g, '_');
    const id = `csv-${format}-${teil}`;
    // Umgeschriebene oder zu lange Nummern bekommen einen Hash, damit nichts zusammenfällt
    if (teil === kunde.reference && CLIENT_ID_MUSTER.test(id)) return id;
    return `csv-${format}-n${hash(kunde.reference).slice(0, 40)}`;
  }
  const schluessel = [kunde.name, kunde.email, kunde.zip].map((s) => String(s ?? '').toLowerCase()).join('|');
  return `csv-${hash(schluessel).slice(0, 40)}`;
}

/**
 * Eine CSV-Zeile → App-Kunde oder Fehlergrund.
 * @returns {{ kunde?: object, grund?: string }}
 */
export function zeileZuKunde(werte, zuordnung, format) {
  const wert = (feld) => ersterWert(werte, zuordnung[feld] ?? []);
  const firma = wert('firma');
  const vorname = wert('vorname');
  const nachname = wert('nachname');
  const nameSpalte = wert('name');
  let name = firma;
  if (!name) name = [vorname, nachname].filter(Boolean).join(' ');
  if (!name) name = nameSpalte;
  if (!name) return { grund: 'Kein Name und keine Firma angegeben.' };

  let street = wert('strasse');
  const hausnummer = wert('hausnummer');
  if (hausnummer && !street.endsWith(hausnummer)) street = [street, hausnummer].filter(Boolean).join(' ');
  const zusatz = wert('zusatz');
  if (zusatz) street = street ? `${street}, ${zusatz}` : zusatz;

  const landRoh = wert('land');
  const country = landCode(landRoh);
  if (!country) return { grund: `Land "${kuerze(landRoh, 60)}" nicht erkannt. Bitte trage den Ländercode ein (z. B. AT).` };

  const emailRoh = wert('email');
  const email = EMAIL_MUSTER.test(emailRoh) && emailRoh.length <= 254 ? emailRoh : '';
  const vatId = wert('ustid').replace(/\s+/g, '').toUpperCase();

  const kunde = {
    id: null,
    name: kuerze(name, 200),
    street: kuerze(street, 200),
    zip: kuerze(wert('plz'), 20),
    city: kuerze(wert('ort'), 100),
    country,
    email,
    vatId: kuerze(vatId, 30),
    reference: kuerze(wert('kundennummer'), 64),
    isPublic: false,
  };
  kunde.id = kundenClientId(format, kunde);
  return { kunde };
}

/**
 * Kopf + Datensätze → App-Kunden.
 * @param {{ kopf: string[], datensaetze: { zeile: number, werte: string[] }[] }} csv
 * @returns {{ format: string, kunden: object[], fehler: { zeile: number, grund: string }[] }}
 */
export function csvZuKunden(csv) {
  const format = erkenneFormat(csv.kopf);
  const zuordnung = spaltenZuordnung(csv.kopf);
  const kunden = [];
  const fehler = [];
  const gesehen = new Map();
  for (const { zeile, werte } of csv.datensaetze) {
    const { kunde, grund } = zeileZuKunde(werte, zuordnung, format);
    if (!kunde) { fehler.push({ zeile, grund }); continue; }
    if (gesehen.has(kunde.id)) {
      fehler.push({ zeile, grund: `Derselbe Kunde steht schon in Zeile ${gesehen.get(kunde.id)}.` });
      continue;
    }
    gesehen.set(kunde.id, zeile);
    kunden.push(kunde);
  }
  return { format, kunden, fehler };
}

/** true, wenn die Kopfzeile eine Spalte für den Namen hat. */
export function hatNamensSpalte(kopf) {
  const z = spaltenZuordnung(kopf);
  return z.firma.length > 0 || z.name.length > 0 || z.vorname.length > 0 || z.nachname.length > 0;
}

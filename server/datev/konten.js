// Kontenvorgaben und Einstellungen für den DATEV-Export (reine Logik).
//
// Erlöskonten je Steuerfall in den DATEV-Standardkontenrahmen SKR03 und SKR04. Alle Vorgaben sind
// Automatikkonten (AM): DATEV rechnet die Umsatzsteuer aus dem Bruttobetrag selbst heraus, deshalb
// braucht die Buchung keinen BU-Schlüssel. Jede Vorgabe ist in den Einstellungen überschreibbar.
//
// Quellen (abgerufen Dezember 2026):
//   DATEV-Kontenrahmen SKR03 (Art.-Nr. 11174) und SKR04 (Art.-Nr. 11175), Übersicht und Änderungen:
//     https://www.datev.de/web/de/service-und-support/wichtige-informationen-zum-jahreswechsel/jahreswechsel-rechnungswesen/anpassungen-in-den-programmen/kontenrahmenaenderungen-datev-standardkontenrahmen-und-kontenrahmenbeschreibungen/
//   Erlöskonten 19 %, 7 %, steuerfrei § 4 Nr. 8 ff., igL, Ausfuhr, EU-Leistungen Reverse Charge, Drittland:
//     https://norman.finance/de/hilfe-center/skr-hauptbuch-freiberufler-gewerbe.md
//     (8400/4400, 8300/4300, 8100/4100, 8125/4125, 8120/4120, 8336/4336, 8338/4338)
//   § 13b Inland (Leistungsempfänger schuldet die Steuer): 8337/4337 laut DATEV-Kontenrahmen
//     („Erlöse aus Leistungen, für die der Leistungsempfänger die Steuer nach § 13b UStG schuldet“).
//   Kleinunternehmer ab 2026: 8192/4184 „Steuerfreie Erlöse Kleinunternehmer nach § 19 Abs. 1 UStG“
//     (bis 2025: 8195/4185), https://help.lexware.de/de-form/articles/590365-anderungen-des-kontenrahmens-2026
//   Bank: 1200 (SKR03), 1800 (SKR04). Debitoren: Personenkonten 10000 bis 69999 bei Sachkontenlänge 4.
//   Nullsteuersatz (§ 12 Abs. 3 UStG) und Differenzbesteuerung (§ 25a UStG) haben je nach Fall eigene
//   Konten; als Vorgabe dient das allgemeine Erlöskonto 8200/4200 (ohne Automatik), dazu eine Warnung.
import { anfragefehler } from '../lib/fehler.js';

/** Steuerfälle mit Titel (für Oberfläche und Warnungen). */
export const STEUERFAELLE = Object.freeze([
  { schluessel: 's19', titel: 'Umsatzsteuer 19 %' },
  { schluessel: 's7', titel: 'Umsatzsteuer 7 %' },
  { schluessel: 'steuerfrei', titel: 'Steuerfrei nach § 4 UStG' },
  { schluessel: 'igl', titel: 'Innergemeinschaftliche Lieferung' },
  { schluessel: 'ausfuhr', titel: 'Ausfuhrlieferung Drittland' },
  { schluessel: 'rcInland', titel: 'Reverse Charge § 13b, Kunde im Inland' },
  { schluessel: 'rcEu', titel: 'Reverse Charge, Leistung an Kunden in der EU' },
  { schluessel: 'drittland', titel: 'Reverse Charge, Leistung an Kunden im Drittland' },
  { schluessel: 'kleinunternehmer', titel: 'Kleinunternehmer § 19 UStG' },
  { schluessel: 'nullsatz', titel: 'Nullsteuersatz § 12 Abs. 3 UStG' },
  { schluessel: 'differenz', titel: 'Differenzbesteuerung § 25a UStG' },
]);
const FALL_SCHLUESSEL = STEUERFAELLE.map((f) => f.schluessel);

/** Vorgaben je Kontenrahmen bei Sachkontenlänge 4. */
export const VORGABEN = Object.freeze({
  SKR03: Object.freeze({
    erloeskonten: Object.freeze({
      s19: 8400, s7: 8300, steuerfrei: 8100, igl: 8125, ausfuhr: 8120,
      rcInland: 8337, rcEu: 8336, drittland: 8338, kleinunternehmer: 8192, nullsatz: 8200, differenz: 8200,
    }),
    geldkonto: 1200,
  }),
  SKR04: Object.freeze({
    erloeskonten: Object.freeze({
      s19: 4400, s7: 4300, steuerfrei: 4100, igl: 4125, ausfuhr: 4120,
      rcInland: 4337, rcEu: 4336, drittland: 4338, kleinunternehmer: 4184, nullsatz: 4200, differenz: 4200,
    }),
    geldkonto: 1800,
  }),
});

/**
 * Kleinunternehmer bis 2025: DATEV hat die Konten zum 1.1.2026 geändert (8195/4185 → 8192/4184).
 * Für Belege vor 2026 gilt als Vorgabe das alte Konto, außer es ist ein eigenes Konto eingestellt.
 */
export const KLEINUNTERNEHMER_BIS_2025 = Object.freeze({ SKR03: 8195, SKR04: 4185 });
export const KONTENWECHSEL_2026 = '2026-01-01';

/** Sachkonto aus der Vorgabe (4 Stellen) auf die eingestellte Länge bringen: 8400 → 84000 bei 5 Stellen. */
export const aufLaenge = (konto, laenge) => Number(String(konto).padEnd(laenge, '0'));

/** Erster Debitor (10000 bei Sachkontenlänge 4) und höchster (69999). */
export const debitorBereich = (laenge) => ({ min: 10 ** laenge, max: 7 * 10 ** laenge - 1 });

/** Vorgaben für Kontenrahmen und Länge. */
export function vorgabenFuer(kontenrahmen = 'SKR03', laenge = 4) {
  const v = VORGABEN[kontenrahmen] ?? VORGABEN.SKR03;
  return {
    erloeskonten: Object.fromEntries(Object.entries(v.erloeskonten).map(([k, n]) => [k, aufLaenge(n, laenge)])),
    geldkonto: aufLaenge(v.geldkonto, laenge),
    sammeldebitor: debitorBereich(laenge).min,
    debitorStart: debitorBereich(laenge).min,
  };
}

/** Gespeicherte Einstellungen (pro_settings.datev) mit Vorgaben ergänzt. Interne Felder bleiben erhalten. */
export function einstellungenMitVorgaben(roh = {}) {
  const r = roh && typeof roh === 'object' ? roh : {};
  const kontenrahmen = r.kontenrahmen === 'SKR04' ? 'SKR04' : 'SKR03';
  const sachkontenlaenge = Number.isInteger(r.sachkontenlaenge) ? r.sachkontenlaenge : 4;
  const v = vorgabenFuer(kontenrahmen, sachkontenlaenge);
  return {
    beraternummer: r.beraternummer ?? null,
    mandantennummer: r.mandantennummer ?? null,
    kontenrahmen,
    sachkontenlaenge,
    wjBeginn: typeof r.wjBeginn === 'string' ? r.wjBeginn : '01-01',
    debitoren: r.debitoren === 'kunde' ? 'kunde' : 'sammel',
    sammeldebitor: r.sammeldebitor ?? v.sammeldebitor,
    debitorStart: r.debitorStart ?? v.debitorStart,
    erloeskonten: { ...v.erloeskonten, ...(r.erloeskonten ?? {}) },
    // Altes Kleinunternehmer-Konto für Belege vor 2026, nur wenn kein eigenes eingestellt ist (siehe gegenkontoFuer)
    erloeskontenVor2026: Number.isInteger(r.erloeskonten?.kleinunternehmer) ? {}
      : { kleinunternehmer: aufLaenge(KLEINUNTERNEHMER_BIS_2025[kontenrahmen], sachkontenlaenge) },
    buSchluessel: { ...(r.buSchluessel ?? {}) },
    geldkonto: r.geldkonto ?? v.geldkonto,
    zahlungen: Boolean(r.zahlungen),
    debitorZuordnung: { ...(r.debitorZuordnung ?? {}) },
    naechsterDebitor: r.naechsterDebitor ?? null,
  };
}

/** Öffentliche Sicht (ohne interne Zuordnung). */
export function einstellungenSicht(e) {
  const { debitorZuordnung, naechsterDebitor, erloeskontenVor2026, ...rest } = e;
  return rest;
}

/**
 * Erlöskonto eines Steuerfalls für einen Beleg mit Datum (ISO). Vor 2026 gelten die alten Vorgaben
 * (Kleinunternehmer 8195/4185), ab 2026 die aktuellen (8192/4184). Eigene Konten gelten immer.
 */
export function gegenkontoFuer(e, fall, datum) {
  const alt = e.erloeskontenVor2026?.[fall];
  if (alt !== undefined && typeof datum === 'string' && datum < KONTENWECHSEL_2026) return alt;
  return e.erloeskonten[fall];
}

/** Sind Berater- und Mandantennummer da? */
export const vollstaendig = (e) => Number.isInteger(e.beraternummer) && Number.isInteger(e.mandantennummer);

const ungueltig = (feld, meldung) => anfragefehler(400, 'invalid_data', meldung, { feld });

function ganzzahl(wert, feld, min, max, meldung) {
  const n = typeof wert === 'string' && /^\d+$/.test(wert.trim()) ? Number(wert.trim()) : wert;
  if (!Number.isInteger(n) || n < min || n > max) throw ungueltig(feld, meldung);
  return n;
}

/**
 * Eingabe aus PUT prüfen und mit dem gespeicherten Stand zusammenführen.
 * Felder, die fehlen, bleiben wie gespeichert. null bei erloeskonten.<fall> setzt die Vorgabe zurück.
 * Wechselt der Kontenrahmen oder die Länge, gelten wieder die Vorgaben (außer explizit mitgeschickt).
 * @returns {object} neuer Stand für pro_settings.datev (mit internen Feldern)
 */
export function einstellungenPruefen(eingabe, gespeichert = {}) {
  if (!eingabe || typeof eingabe !== 'object' || Array.isArray(eingabe)) throw ungueltig('', 'Die Einstellungen fehlen.');
  const alt = einstellungenMitVorgaben(gespeichert);
  const roh = { ...(gespeichert ?? {}) };
  const hat = (k) => Object.hasOwn(eingabe, k) && eingabe[k] !== undefined;

  if (hat('beraternummer')) {
    roh.beraternummer = eingabe.beraternummer === null || eingabe.beraternummer === '' ? null
      : ganzzahl(eingabe.beraternummer, 'beraternummer', 1001, 9999999, 'Die Beraternummer hat 4 bis 7 Ziffern (ab 1001).');
  }
  if (hat('mandantennummer')) {
    roh.mandantennummer = eingabe.mandantennummer === null || eingabe.mandantennummer === '' ? null
      : ganzzahl(eingabe.mandantennummer, 'mandantennummer', 1, 99999, 'Die Mandantennummer hat 1 bis 5 Ziffern.');
  }
  if (hat('kontenrahmen')) {
    if (!['SKR03', 'SKR04'].includes(eingabe.kontenrahmen)) throw ungueltig('kontenrahmen', 'Wähle SKR03 oder SKR04.');
    roh.kontenrahmen = eingabe.kontenrahmen;
  }
  if (hat('sachkontenlaenge')) {
    roh.sachkontenlaenge = ganzzahl(eingabe.sachkontenlaenge, 'sachkontenlaenge', 4, 8, 'Die Sachkontenlänge liegt zwischen 4 und 8.');
  }
  const rahmenNeu = (roh.kontenrahmen ?? 'SKR03') !== alt.kontenrahmen || (roh.sachkontenlaenge ?? 4) !== alt.sachkontenlaenge;
  if (rahmenNeu) {
    // Andere Kontenrahmen oder Länge: Konten passen nicht mehr, Vorgaben gelten wieder
    delete roh.erloeskonten; delete roh.geldkonto; delete roh.sammeldebitor; delete roh.debitorStart;
  }
  const laenge = roh.sachkontenlaenge ?? 4;
  const sachMax = 10 ** laenge - 1;
  const deb = debitorBereich(laenge);

  if (hat('wjBeginn')) {
    const m = /^(\d{2})-(\d{2})$/.exec(String(eingabe.wjBeginn));
    const mon = m && Number(m[1]);
    const tag = m && Number(m[2]);
    if (!m || mon < 1 || mon > 12 || tag !== 1) throw ungueltig('wjBeginn', 'Das Wirtschaftsjahr beginnt am Ersten eines Monats (MM-01).');
    roh.wjBeginn = eingabe.wjBeginn;
  }
  if (hat('debitoren')) {
    if (!['sammel', 'kunde'].includes(eingabe.debitoren)) throw ungueltig('debitoren', 'Wähle Sammelkonto oder ein Konto je Kunde.');
    roh.debitoren = eingabe.debitoren;
  }
  const debitorMeldung = `Debitoren liegen zwischen ${deb.min} und ${deb.max}.`;
  if (hat('sammeldebitor')) roh.sammeldebitor = ganzzahl(eingabe.sammeldebitor, 'sammeldebitor', deb.min, deb.max, debitorMeldung);
  if (hat('debitorStart')) {
    const start = ganzzahl(eingabe.debitorStart, 'debitorStart', deb.min, deb.max, debitorMeldung);
    if (Object.keys(alt.debitorZuordnung).length && start !== alt.debitorStart && !rahmenNeu) {
      throw anfragefehler(409, 'datev_debitoren_vergeben',
        'Es sind schon Debitorennummern vergeben. Der Startwert lässt sich deshalb nicht mehr ändern.', { feld: 'debitorStart' });
    }
    roh.debitorStart = start;
  }
  const sachMeldung = `Sachkonten haben höchstens ${laenge} Stellen.`;
  if (hat('geldkonto')) roh.geldkonto = ganzzahl(eingabe.geldkonto, 'geldkonto', 1, sachMax, sachMeldung);
  if (hat('erloeskonten')) {
    if (!eingabe.erloeskonten || typeof eingabe.erloeskonten !== 'object') throw ungueltig('erloeskonten', 'Die Erlöskonten fehlen.');
    const neu = { ...(roh.erloeskonten ?? {}) };
    for (const [k, wert] of Object.entries(eingabe.erloeskonten)) {
      if (!FALL_SCHLUESSEL.includes(k)) throw ungueltig(`erloeskonten.${k}`, `Unbekannter Steuerfall: ${k}.`);
      if (wert === null || wert === '') delete neu[k];
      else neu[k] = ganzzahl(wert, `erloeskonten.${k}`, 1, sachMax, sachMeldung);
    }
    roh.erloeskonten = neu;
  }
  if (hat('buSchluessel')) {
    if (!eingabe.buSchluessel || typeof eingabe.buSchluessel !== 'object') throw ungueltig('buSchluessel', 'Die BU-Schlüssel fehlen.');
    const neu = { ...(roh.buSchluessel ?? {}) };
    for (const [k, wert] of Object.entries(eingabe.buSchluessel)) {
      if (!FALL_SCHLUESSEL.includes(k)) throw ungueltig(`buSchluessel.${k}`, `Unbekannter Steuerfall: ${k}.`);
      if (wert === null || wert === '') delete neu[k];
      else if (!/^\d{1,4}$/.test(String(wert))) throw ungueltig(`buSchluessel.${k}`, 'Ein BU-Schlüssel hat 1 bis 4 Ziffern.');
      else neu[k] = String(wert);
    }
    roh.buSchluessel = neu;
  }
  if (hat('zahlungen')) {
    if (typeof eingabe.zahlungen !== 'boolean') throw ungueltig('zahlungen', 'Zahlungen: bitte ja oder nein.');
    roh.zahlungen = eingabe.zahlungen;
  }
  // Ein Sachkonto darf kein Debitor sein und umgekehrt (Länge prüft DATEV beim Import)
  const e = einstellungenMitVorgaben(roh);
  if (e.sammeldebitor < deb.min || e.sammeldebitor > deb.max) throw ungueltig('sammeldebitor', debitorMeldung);
  return roh;
}

/** Wirtschaftsjahr, in dem ein Datum liegt: { beginn, ende } als ISO-Datum. */
export function wirtschaftsjahr(iso, wjBeginn = '01-01') {
  const [j, m] = iso.split('-').map(Number);
  const beginnMonat = Number(wjBeginn.slice(0, 2));
  const jahr = m >= beginnMonat ? j : j - 1;
  const beginn = `${jahr}-${String(beginnMonat).padStart(2, '0')}-01`;
  const endeJahr = beginnMonat === 1 ? jahr : jahr + 1;
  const endeMonat = beginnMonat === 1 ? 12 : beginnMonat - 1;
  const letzter = new Date(Date.UTC(endeJahr, endeMonat, 0)).getUTCDate();
  return { beginn, ende: `${endeJahr}-${String(endeMonat).padStart(2, '0')}-${String(letzter).padStart(2, '0')}` };
}

// DATEV-Export: reine Logik (Format, Kodierung, Konten, Buchungen) mit festen Beispielen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cp1252, cp1252Lesen, darstellbar, textFeld, betrag, ttmm, ttmmjjjj, erzeugtAm, belegfeld, kopfFelder, ustIdTeilen,
  BUCHUNG_SPALTEN, DEBITOR_SPALTEN, buchungZeile, debitorZeile, buchungsstapelDatei, debitorenDatei,
} from '../datev/format.js';
import {
  VORGABEN, vorgabenFuer, einstellungenMitVorgaben, einstellungenPruefen, wirtschaftsjahr, aufLaenge, debitorBereich, einstellungenSicht,
} from '../datev/konten.js';
import { rechnungsBuchungen, zahlungsBuchung, kundenSchluessel, steuerfall } from '../datev/buchungen.js';
import { zeitraumPruefen, dateienBauen } from '../datev/export.js';

const JETZT = new Date('2026-12-04T11:22:33.456Z'); // 12:22:33 in Berlin

/** CSV-Zeile mit ';' und "…" (verdoppelte Anführungszeichen) zerlegen. */
function felder(zeile) {
  const out = [];
  let i = 0;
  while (i <= zeile.length) {
    if (zeile[i] === '"') {
      let s = '';
      i += 1;
      for (;;) {
        if (zeile[i] === '"' && zeile[i + 1] === '"') { s += '"'; i += 2; } else if (zeile[i] === '"') { i += 1; break; } else { s += zeile[i]; i += 1; }
      }
      out.push(s);
      i += 1; // ';'
    } else {
      const ende = zeile.indexOf(';', i);
      out.push(zeile.slice(i, ende < 0 ? zeile.length : ende));
      if (ende < 0) break;
      i = ende + 1;
    }
  }
  return out;
}
const zeilenAus = (buffer) => cp1252Lesen(buffer).split('\r\n');

const E = einstellungenMitVorgaben({ beraternummer: 1234567, mandantennummer: 42, kontenrahmen: 'SKR03' });
const E04 = einstellungenMitVorgaben({ beraternummer: 1001, mandantennummer: 1, kontenrahmen: 'SKR04' });

const rechnung = (data, extra = {}) => ({ nummer: data.number, datum: data.date, faellig: '2026-11-20', data, ...extra });
const basis = (over = {}) => ({
  id: 'r1', number: 'RE-2026-001', kind: 'invoice', status: 'erstellt', date: '2026-11-06', currency: 'EUR',
  customer: { name: 'Müller & Söhne GmbH', street: 'Hauptstraße 1', zip: '10115', city: 'Berlin', country: 'DE' },
  items: [{ description: 'Beratung', quantity: '1', unitPrice: '100,00', taxType: 'S19' }],
  ...over,
});

// ---------- Kodierung und Feldwerte ----------

test('Windows-1252: Umlaute, ß, €, typografische Zeichen, Ersatz für Unbekanntes', () => {
  assert.equal(cp1252('äöüÄÖÜß€').toString('hex'), 'e4f6fcc4d6dcdf80');
  assert.equal(cp1252('„x“ \u2013 y').toString('hex'), '84789320962079');
  assert.equal(cp1252('Łódź').toString('latin1'), '?ódz'); // ź → z ohne Akzent, Ł nicht darstellbar
  assert.equal(cp1252('日本').toString('latin1'), '??');
  assert.equal(cp1252('😀').toString('latin1'), '?');
  assert.equal(cp1252Lesen(cp1252('Grüße € „ok“')), 'Grüße € „ok“');
  assert.equal(darstellbar('Müller €'), true);
  assert.equal(darstellbar('Łódź'), false);
});

test('Feldwerte: Text, Betrag, Datum, Belegfeld', () => {
  assert.equal(textFeld('Kunde "A"; B'), '"Kunde ""A""; B"');
  assert.equal(textFeld('Zeile 1\r\nZeile 2'), '"Zeile 1 Zeile 2"');
  assert.equal(textFeld('x'.repeat(80), 60), `"${'x'.repeat(60)}"`);
  assert.equal(textFeld(''), '');
  assert.equal(textFeld(null), '');
  assert.equal(betrag(11900), '119,00');
  assert.equal(betrag(-5), '0,05');
  assert.equal(betrag(123456789), '1234567,89');
  assert.equal(betrag(0), '0,00');
  assert.equal(ttmm('2026-03-07'), '0703');
  assert.equal(ttmmjjjj('2026-03-07'), '07032026');
  assert.equal(erzeugtAm(JETZT), '20261204122233456');
  assert.deepEqual(belegfeld('RE-2026/001'), { wert: 'RE-2026/001', geaendert: false, gekuerzt: false });
  assert.deepEqual(belegfeld('RE 2026_001ü'), { wert: 'RE-2026-001u', geaendert: true, gekuerzt: false });
  assert.equal(belegfeld('A'.repeat(40)).wert.length, 36);
  assert.equal(belegfeld('A'.repeat(40)).gekuerzt, true);
  assert.deepEqual(ustIdTeilen('DE 123 456 789'), ['DE', '123456789']);
  assert.deepEqual(ustIdTeilen('ATU12345678'), ['AT', 'U12345678']);
  assert.equal(ustIdTeilen(''), null);
});

// ---------- Kopfzeile und Spalten ----------

test('Kopfzeile Buchungsstapel: 31 Felder an den richtigen Positionen', () => {
  const k = kopfFelder({
    kategorie: 21, jetzt: JETZT, beraternummer: 1234567, mandantennummer: 42, wjBeginn: '2026-01-01', sachkontenlaenge: 4,
    von: '2026-11-01', bis: '2026-11-30', bezeichnung: 'Saldwell Ausgangsrechnungen', kontenrahmen: 'SKR03',
  });
  assert.equal(k.length, 31);
  const pos = (n) => k[n - 1];
  assert.equal(pos(1), '"EXTF"');
  assert.equal(pos(2), '700');
  assert.equal(pos(3), '21');
  assert.equal(pos(4), '"Buchungsstapel"');
  assert.equal(pos(5), '13');
  assert.equal(pos(6), '20261204122233456');
  assert.equal(pos(7), '');
  assert.equal(pos(8), '"RE"');
  assert.equal(pos(11), '1234567');
  assert.equal(pos(12), '42');
  assert.equal(pos(13), '20260101');
  assert.equal(pos(14), '4');
  assert.equal(pos(15), '20261101');
  assert.equal(pos(16), '20261130');
  assert.equal(pos(17), '"Saldwell Ausgangsrechnungen"');
  assert.equal(pos(19), '1');
  assert.equal(pos(20), '0');
  assert.equal(pos(21), '0'); // Festschreibung 0
  assert.equal(pos(22), '"EUR"');
  assert.equal(pos(27), '"03"');
});

test('Kopfzeile Debitoren/Kreditoren: Kategorie 16, Formatversion 5, ohne Zeitraum', () => {
  const k = kopfFelder({ kategorie: 16, jetzt: JETZT, beraternummer: 1001, mandantennummer: 1, wjBeginn: '2026-07-01', sachkontenlaenge: 5, kontenrahmen: 'SKR04' });
  assert.equal(k.length, 31);
  assert.deepEqual([k[0], k[1], k[2], k[3], k[4]], ['"EXTF"', '700', '16', '"Debitoren/Kreditoren"', '5']);
  assert.equal(k[12], '20260701');
  assert.equal(k[13], '5');
  assert.equal(k[14], '');
  assert.equal(k[15], '');
  assert.equal(k[26], '"04"');
});

test('Spaltenlisten: 125 Buchungsspalten, 254 Debitorenspalten, keine Gedankenstriche (U+2013, U+2014)', () => {
  assert.equal(BUCHUNG_SPALTEN.length, 125);
  assert.equal(DEBITOR_SPALTEN.length, 254);
  assert.equal(BUCHUNG_SPALTEN[0], 'Umsatz (ohne Soll/Haben-Kz)');
  assert.equal(BUCHUNG_SPALTEN[6], 'Konto');
  assert.equal(BUCHUNG_SPALTEN[9], 'Belegdatum');
  assert.equal(BUCHUNG_SPALTEN[10], 'Belegfeld 1');
  assert.equal(BUCHUNG_SPALTEN[13], 'Buchungstext');
  assert.equal(BUCHUNG_SPALTEN[39], 'EU-Land u. UStID');
  assert.equal(BUCHUNG_SPALTEN[124], 'Abw. Skontokonto');
  assert.equal(DEBITOR_SPALTEN[0], 'Konto');
  assert.equal(DEBITOR_SPALTEN[253], 'Letzte Frist');
  for (const s of [...BUCHUNG_SPALTEN, ...DEBITOR_SPALTEN]) assert.ok(!/[\u2013\u2014]/.test(s), s);
});

test('Buchungszeile: Felder an den richtigen Positionen', () => {
  const f = felder(buchungZeile({
    cents: 11900, sh: 'S', konto: 10000, gegenkonto: 8400, datum: '2026-11-06', beleg: 'RE-1', text: 'RE-1 Müller',
    faellig: '2026-11-20', euUstId: 'ATU12345678', zusatz: [['Fremdwährung', 'USD Kurs 0,9']],
  }));
  assert.equal(f.length, 125);
  assert.deepEqual(f.slice(0, 11), ['119,00', 'S', 'EUR', '', '', '', '10000', '8400', '', '0611', 'RE-1']);
  assert.equal(f[13], 'RE-1 Müller');
  assert.equal(f[39], 'ATU12345678');
  assert.equal(f[47], 'Fremdwährung');
  assert.equal(f[48], 'USD Kurs 0,9');
  assert.equal(f[116], '20112026');
});

test('Debitorzeile: Konto, Name, USt-IdNr. geteilt, Adresse', () => {
  const f = felder(debitorZeile({ konto: 10001, name: 'Société Générale', ustId: 'FR12345678901', strasse: 'Rue 1', plz: '75001', ort: 'Paris', land: 'fr', email: 'a@b.fr' }));
  assert.equal(f.length, 254);
  assert.equal(f[0], '10001');
  assert.equal(f[5], 'Société Générale');
  assert.equal(f[6], '0');
  assert.equal(f[7], 'Société Général'); // Kurzbezeichnung: 15 Zeichen
  assert.equal(f[8], 'FR');
  assert.equal(f[9], '12345678901');
  assert.equal(f[14], 'STR');
  assert.deepEqual([f[15], f[17], f[18], f[19]], ['Rue 1', '75001', 'Paris', 'FR']);
  assert.equal(f[32], 'a@b.fr');
});

// ---------- Konten und Einstellungen ----------

test('Vorgaben SKR03 und SKR04, Länge und Debitorbereich', () => {
  assert.equal(VORGABEN.SKR03.erloeskonten.s19, 8400);
  assert.equal(VORGABEN.SKR03.erloeskonten.s7, 8300);
  assert.equal(VORGABEN.SKR04.erloeskonten.s19, 4400);
  assert.equal(VORGABEN.SKR04.erloeskonten.s7, 4300);
  assert.equal(VORGABEN.SKR04.geldkonto, 1800);
  assert.equal(aufLaenge(8400, 5), 84000);
  assert.deepEqual(debitorBereich(4), { min: 10000, max: 69999 });
  assert.equal(vorgabenFuer('SKR03', 6).erloeskonten.igl, 812500);
  assert.equal(vorgabenFuer('SKR03', 6).sammeldebitor, 1000000);
  assert.equal(E.sammeldebitor, 10000);
  assert.equal(E.geldkonto, 1200);
});

test('Einstellungen prüfen: Fehler, Überschreiben, Zurücksetzen, Wechsel des Kontenrahmens', () => {
  const code = (fn) => { try { fn(); return null; } catch (e) { return e.code; } };
  assert.equal(code(() => einstellungenPruefen({ beraternummer: 999 })), 'invalid_data');
  assert.equal(code(() => einstellungenPruefen({ mandantennummer: 123456 })), 'invalid_data');
  assert.equal(code(() => einstellungenPruefen({ kontenrahmen: 'SKR05' })), 'invalid_data');
  assert.equal(code(() => einstellungenPruefen({ wjBeginn: '07-15' })), 'invalid_data');
  assert.equal(code(() => einstellungenPruefen({ erloeskonten: { s19: 84000 } })), 'invalid_data');
  assert.equal(code(() => einstellungenPruefen({ erloeskonten: { quatsch: 1 } })), 'invalid_data');
  assert.equal(code(() => einstellungenPruefen({ sammeldebitor: 9999 })), 'invalid_data');
  assert.equal(code(() => einstellungenPruefen({ buSchluessel: { s19: 'ab' } })), 'invalid_data');
  const a = einstellungenPruefen({ beraternummer: '1234567', mandantennummer: 42, erloeskonten: { s19: 8401 }, zahlungen: true });
  assert.equal(a.beraternummer, 1234567);
  assert.equal(einstellungenMitVorgaben(a).erloeskonten.s19, 8401);
  assert.equal(einstellungenMitVorgaben(a).erloeskonten.s7, 8300);
  const b = einstellungenPruefen({ erloeskonten: { s19: null } }, a);
  assert.equal(einstellungenMitVorgaben(b).erloeskonten.s19, 8400);
  const c = einstellungenPruefen({ kontenrahmen: 'SKR04' }, a);
  assert.equal(einstellungenMitVorgaben(c).erloeskonten.s19, 4400);
  assert.equal(einstellungenMitVorgaben(c).beraternummer, 1234567);
  // vergebene Debitoren: Startwert bleibt
  assert.equal(code(() => einstellungenPruefen({ debitorStart: 20000 }, { debitorZuordnung: { 'id:x': 10000 } })), 'datev_debitoren_vergeben');
});

test('Wirtschaftsjahr und Zeitraum', () => {
  assert.deepEqual(wirtschaftsjahr('2026-11-06'), { beginn: '2026-01-01', ende: '2026-12-31' });
  assert.deepEqual(wirtschaftsjahr('2026-03-01', '07-01'), { beginn: '2025-07-01', ende: '2026-06-30' });
  assert.deepEqual(zeitraumPruefen('2026-11-01', '2026-11-30'), { von: '2026-11-01', bis: '2026-11-30', wjBeginn: '2026-01-01' });
  const code = (fn) => { try { fn(); return null; } catch (e) { return e.code; } };
  assert.equal(code(() => zeitraumPruefen('2026-12-01', '2027-01-31')), 'datev_period_fiscal_year');
  assert.equal(code(() => zeitraumPruefen('2026-02-30', '2026-03-01')), 'invalid_period');
  assert.equal(code(() => zeitraumPruefen('2026-03-02', '2026-03-01')), 'invalid_period');
  assert.equal(code(() => zeitraumPruefen('2026-07-01', '2027-06-30', '07-01')), null);
});

// ---------- Buchungen ----------

test('Rechnung 19 %: eine Buchung Debitor an 8400, brutto, Soll', () => {
  const r = rechnungsBuchungen(rechnung(basis()), { einstellungen: E, debitor: 10000 });
  assert.equal(r.exportiert, true);
  assert.equal(r.buchungen.length, 1);
  const b = r.buchungen[0];
  assert.deepEqual([b.cents, b.sh, b.konto, b.gegenkonto, b.beleg, b.datum, b.bu], [11900, 'S', 10000, 8400, 'RE-2026-001', '2026-11-06', undefined]);
  assert.equal(b.text, 'RE-2026-001 Müller & Söhne GmbH');
  assert.deepEqual(r.summen, { netto: 10000, steuer: 1900, brutto: 11900 });
  assert.deepEqual(r.warnungen, []);
});

test('7 % und 19 % gemischt: zwei Buchungen, SKR04', () => {
  const inv = basis({
    items: [
      { description: 'Buch', quantity: '2', unitPrice: '10,00', taxType: 'S7' },
      { description: 'Beratung', quantity: '1', unitPrice: '100,00', taxType: 'S19' },
    ],
  });
  const r = rechnungsBuchungen(rechnung(inv), { einstellungen: E04, debitor: 10000 });
  assert.deepEqual(r.buchungen.map((b) => [b.gegenkonto, b.cents, b.sh]), [[4400, 11900, 'S'], [4300, 2140, 'S']]);
  assert.deepEqual(r.summen, { netto: 12000, steuer: 2040, brutto: 14040 });
});

test('Stornorechnung: umgekehrtes Kennzeichen, negative Summen', () => {
  const inv = basis({ number: 'ST-1', kind: 'storno', reference: { number: 'RE-2026-001', date: '2026-11-06' } });
  const r = rechnungsBuchungen(rechnung(inv), { einstellungen: E, debitor: 10000 });
  assert.equal(r.buchungen.length, 1);
  assert.deepEqual([r.buchungen[0].sh, r.buchungen[0].cents, r.buchungen[0].faellig], ['H', 11900, undefined]);
  assert.ok(r.buchungen[0].text.startsWith('Storno ST-1'));
  assert.deepEqual(r.summen, { netto: -10000, steuer: -1900, brutto: -11900 });
});

test('Gutschriftsposition in einer Rechnung: negative Gruppe im Haben', () => {
  const inv = basis({ items: [{ description: 'Gutschrift', quantity: '1', unitPrice: '-50,00', taxType: 'S7' }, { description: 'Leistung', quantity: '1', unitPrice: '100,00', taxType: 'S19' }] });
  const r = rechnungsBuchungen(rechnung(inv), { einstellungen: E, debitor: 10000 });
  assert.deepEqual(r.buchungen.map((b) => [b.gegenkonto, b.sh, b.cents]), [[8400, 'S', 11900], [8300, 'H', 5350]]);
});

test('Kleinunternehmer (aus der eingefrorenen Kopie): 8192, keine Steuer', () => {
  const inv = basis({ snapshot: { company: {}, kleinunternehmer: true } });
  const r = rechnungsBuchungen(rechnung(inv), { einstellungen: E, firmenSettings: { kleinunternehmer: false }, debitor: 10000 });
  assert.deepEqual(r.buchungen.map((b) => [b.gegenkonto, b.cents]), [[8192, 10000]]);
  assert.deepEqual(r.summen, { netto: 10000, steuer: 0, brutto: 10000 });
  // ohne Kopie gilt die Firmeneinstellung
  const r2 = rechnungsBuchungen(rechnung(basis()), { einstellungen: E04, firmenSettings: { kleinunternehmer: true }, debitor: 10000 });
  assert.equal(r2.buchungen[0].gegenkonto, 4184);
});

test('Kleinunternehmer vor 2026: alte Konten 8195/4185, eigenes Konto gilt immer', () => {
  const inv = basis({ date: '2025-12-15', snapshot: { company: {}, kleinunternehmer: true } });
  const alt = rechnungsBuchungen(rechnung(inv), { einstellungen: E, debitor: 10000 });
  assert.equal(alt.buchungen[0].gegenkonto, 8195);
  const alt04 = rechnungsBuchungen(rechnung(inv), { einstellungen: E04, debitor: 10000 });
  assert.equal(alt04.buchungen[0].gegenkonto, 4185);
  // Sachkontenlänge 5
  const E5 = einstellungenMitVorgaben({ kontenrahmen: 'SKR03', sachkontenlaenge: 5 });
  assert.equal(rechnungsBuchungen(rechnung(inv), { einstellungen: E5, debitor: 100000 }).buchungen[0].gegenkonto, 81950);
  // Ab 1.1.2026 das neue Konto
  const neu = rechnungsBuchungen(rechnung({ ...inv, date: '2026-01-01' }), { einstellungen: E, debitor: 10000 });
  assert.equal(neu.buchungen[0].gegenkonto, 8192);
  // Eigenes Konto: für alle Zeiträume
  const eigen = einstellungenMitVorgaben({ kontenrahmen: 'SKR03', erloeskonten: { kleinunternehmer: 8190 } });
  assert.equal(rechnungsBuchungen(rechnung(inv), { einstellungen: eigen, debitor: 10000 }).buchungen[0].gegenkonto, 8190);
  // Andere Steuerfälle bleiben unberührt, die Sicht zeigt das interne Feld nicht
  assert.equal(rechnungsBuchungen(rechnung(basis({ date: '2025-12-15' })), { einstellungen: E, debitor: 10000 }).buchungen[0].gegenkonto, 8400);
  assert.equal('erloeskontenVor2026' in einstellungenSicht(E), false);
});

test('Reverse Charge: EU-Kunde 8336 mit USt-IdNr., Inland 8337, Drittland 8338', () => {
  const rc = (country, vatId) => basis({ customer: { name: 'Kunde', country, vatId }, items: [{ description: 'Leistung', quantity: '1', unitPrice: '1000,00', taxType: 'AE' }] });
  const eu = rechnungsBuchungen(rechnung(rc('AT', 'ATU12345678')), { einstellungen: E, debitor: 10000 });
  assert.deepEqual([eu.buchungen[0].gegenkonto, eu.buchungen[0].cents, eu.buchungen[0].euUstId], [8336, 100000, 'ATU12345678']);
  assert.deepEqual(eu.summen, { netto: 100000, steuer: 0, brutto: 100000 });
  const inland = rechnungsBuchungen(rechnung(rc('DE', 'DE123456789')), { einstellungen: E, debitor: 10000 });
  assert.deepEqual([inland.buchungen[0].gegenkonto, inland.buchungen[0].euUstId], [8337, undefined]);
  const ch = rechnungsBuchungen(rechnung(rc('CH', 'CHE123456789')), { einstellungen: E04, debitor: 10000 });
  assert.equal(ch.buchungen[0].gegenkonto, 4338);
  const ohne = rechnungsBuchungen(rechnung(rc('AT', '')), { einstellungen: E, debitor: 10000 });
  assert.ok(ohne.warnungen.some((w) => w.code === 'ustid_fehlt'));
});

test('Steuerfälle: igL, Ausfuhr, steuerfrei, Nullsatz mit Warnung', () => {
  const mit = (taxType, country = 'DE') => rechnungsBuchungen(rechnung(basis({
    customer: { name: 'K', country, vatId: country === 'FR' ? 'FR12345678901' : '' },
    items: [{ description: 'x', quantity: '1', unitPrice: '10,00', taxType }],
  })), { einstellungen: E, debitor: 10000 });
  assert.equal(mit('K', 'FR').buchungen[0].gegenkonto, 8125);
  assert.equal(mit('K', 'FR').buchungen[0].euUstId, 'FR12345678901');
  assert.equal(mit('G', 'US').buchungen[0].gegenkonto, 8120);
  assert.equal(mit('E').buchungen[0].gegenkonto, 8100);
  const z = mit('Z');
  assert.equal(z.buchungen[0].gegenkonto, 8200);
  assert.ok(z.warnungen.some((w) => w.code === 'konto_pruefen'));
  assert.equal(steuerfall({ category: 'E', rate: 0, types: ['M'] }, {}), 'differenz');
});

test('Überschriebenes Erlöskonto und BU-Schlüssel', () => {
  const e = einstellungenMitVorgaben(einstellungenPruefen({ beraternummer: 1001, mandantennummer: 1, erloeskonten: { s19: 8401 }, buSchluessel: { s19: '3' } }));
  const r = rechnungsBuchungen(rechnung(basis()), { einstellungen: e, debitor: 10000 });
  assert.deepEqual([r.buchungen[0].gegenkonto, r.buchungen[0].bu], [8401, '3']);
});

test('Fremdwährung: Umrechnung mit dem Kurs der Rechnung, ohne Kurs Warnung und kein Export', () => {
  const usd = basis({ currency: 'USD', fxRate: '0,9', fxDate: '2026-11-05' });
  const r = rechnungsBuchungen(rechnung(usd), { einstellungen: E, debitor: 10000 });
  assert.equal(r.buchungen[0].cents, 10710); // 119,00 USD × 0,9
  assert.deepEqual(r.buchungen[0].zusatz, [['Fremdwährung', 'USD Kurs 0,9 vom 2026-11-05']]);
  assert.ok(r.warnungen.some((w) => w.code === 'fremdwaehrung'));
  const ohne = rechnungsBuchungen(rechnung(basis({ currency: 'USD', fxRate: '' })), { einstellungen: E, debitor: 10000 });
  assert.equal(ohne.exportiert, false);
  assert.equal(ohne.buchungen.length, 0);
  assert.equal(ohne.warnungen[0].code, 'fremdwaehrung_ohne_kurs');
});

test('Schlussrechnung: Abschläge als Gegenbuchung im Haben', () => {
  const inv = basis({ kind: 'final', number: 'SR-1', prepayments: [{ number: 'AR-1', date: '2026-10-01', gross: '59,50', tax: '9,50' }] });
  const r = rechnungsBuchungen(rechnung(inv), { einstellungen: E, debitor: 10000 });
  assert.deepEqual(r.buchungen.map((b) => [b.sh, b.cents, b.gegenkonto]), [['S', 11900, 8400], ['H', 5950, 8400]]);
  assert.deepEqual(r.summen, { netto: 5000, steuer: 950, brutto: 5950 });
  assert.ok(r.warnungen.some((w) => w.code === 'schlussrechnung'));
});

test('Zahlung: Bank an Debitor, Rückzahlung im Haben', () => {
  const z = zahlungsBuchung({ cents: 11900, datum: '2026-11-15', nummer: 'RE-1', data: basis() }, { einstellungen: E, debitor: 10003 });
  assert.deepEqual([z.buchung.konto, z.buchung.gegenkonto, z.buchung.sh, z.buchung.cents, z.buchung.beleg], [1200, 10003, 'S', 11900, 'RE-1']);
  const r = zahlungsBuchung({ cents: -500, datum: '2026-11-15', nummer: 'RE-1', data: basis() }, { einstellungen: E04, debitor: 10003 });
  assert.deepEqual([r.buchung.konto, r.buchung.sh, r.buchung.cents], [1800, 'H', 500]);
});

test('Kundenschlüssel: Adressbuch-ID vor Name und USt-IdNr.', () => {
  assert.equal(kundenSchluessel({ id: 'abc', name: 'X' }), 'id:abc');
  assert.equal(kundenSchluessel({ name: '  Müller  GmbH ', vatId: 'de 123' }), 'name:müller gmbh|DE123');
  assert.equal(kundenSchluessel({ name: 'Müller GmbH', vatId: 'DE123' }), kundenSchluessel({ name: 'müller gmbh', vatId: 'de 123' }));
});

// ---------- Ganze Dateien ----------

test('Ganze Datei: CRLF, Windows-1252, jede Zeile so viele Felder wie die Überschrift', () => {
  const inv = basis({ customer: { name: 'Bäckerei „Groß“ € Ölmühle', country: 'DE' }, items: [
    { description: 'a', quantity: '1', unitPrice: '10,00', taxType: 'S7' },
    { description: 'b', quantity: '1', unitPrice: '20,00', taxType: 'S19' },
  ] });
  const r = rechnungsBuchungen(rechnung(inv), { einstellungen: E, debitor: 10000 });
  const datei = dateienBauen({ art: 'buchungen', einstellungen: E, von: '2026-11-01', bis: '2026-11-30', wjBeginn: '2026-01-01', jetzt: JETZT, buchungen: r.buchungen, debitoren: [] });
  assert.equal(datei.dateiname, 'EXTF_Buchungsstapel_20261101_20261130.csv');
  assert.equal(datei.mime, 'text/csv; charset=windows-1252');
  // Rohbytes: ä = E4, „ = 84, € = 80, CRLF
  assert.ok(datei.bytes.includes(Buffer.from([0x42, 0xe4, 0x63, 0x6b])));
  assert.ok(datei.bytes.includes(Buffer.from([0x84, 0x47, 0x72, 0x6f, 0xdf, 0x93, 0x20, 0x80])));
  assert.equal(datei.bytes.includes(Buffer.from('\n')), datei.bytes.includes(Buffer.from('\r\n')));
  const text = cp1252Lesen(datei.bytes);
  assert.ok(text.endsWith('\r\n'));
  assert.equal(text.replace(/\r\n/g, '').includes('\n'), false);
  const zeilen = zeilenAus(datei.bytes).filter(Boolean);
  assert.equal(zeilen.length, 4);
  assert.equal(felder(zeilen[0]).length, 31);
  const anzahl = felder(zeilen[1]).length;
  assert.equal(anzahl, 125);
  for (const z of zeilen.slice(2)) assert.equal(felder(z).length, anzahl);
  assert.deepEqual(felder(zeilen[2]).slice(0, 2), ['23,80', 'S']);
  assert.deepEqual(felder(zeilen[3]).slice(0, 2), ['10,70', 'S']);

  const deb = debitorenDatei({ jetzt: JETZT, beraternummer: 1001, mandantennummer: 1, wjBeginn: '2026-01-01', sachkontenlaenge: 4, kontenrahmen: 'SKR03' },
    [{ konto: 10000, name: 'Bäckerei' }, { konto: 10001, name: 'Zweite' }]);
  const dz = zeilenAus(deb).filter(Boolean);
  assert.equal(dz.length, 4);
  for (const z of dz.slice(1)) assert.equal(felder(z).length, 254);
});

test('ZIP mit beiden Dateien', () => {
  const r = rechnungsBuchungen(rechnung(basis()), { einstellungen: E, debitor: 10000 });
  const zip = dateienBauen({ einstellungen: E, von: '2026-11-01', bis: '2026-11-30', wjBeginn: '2026-01-01', jetzt: JETZT, buchungen: r.buchungen, debitoren: [{ konto: 10000, name: 'X' }] });
  assert.equal(zip.dateiname, 'DATEV_Export_20261101_20261130.zip');
  assert.equal(zip.bytes.subarray(0, 4).toString('hex'), '504b0304');
  assert.ok(zip.bytes.includes(Buffer.from('EXTF_Buchungsstapel_20261101_20261130.csv')));
  assert.ok(zip.bytes.includes(Buffer.from('EXTF_Debitoren_Kreditoren_20261101_20261130.csv')));
});

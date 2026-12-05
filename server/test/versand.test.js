// Unit-Tests Versand (TP17): Dateien (PDF/XML wie in der App), Logo-Leser, E-Mail-Texte, Adressprüfung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';
import { rechnungsDateien, pdfDatum, designVon } from '../versand/dokumente.js';
import { logoRaster, pngDekodieren } from '../versand/logo.js';
import { rechnungsMail, vorlage, vorschlagBetreff, absenderName, betragText, spracheFuerKunde } from '../versand/vorlagen.js';
import { adresseGueltig } from '../versand/index.js';
import { sampleSettings, sampleInvoice } from '../../shared/samples.mjs';
import { toCII, invoiceTotals, finalizeInvoice } from '../../shared/invoice.js';
import { buildInvoiceView } from '../../shared/view.js';
import { createInvoicePdf } from '../../shared/invoice-pdf.js';

const fonts = Object.fromEntries([['regular', 400], ['semibold', 600], ['bold', 700]]
  .map(([k, w]) => [k, readFileSync(new URL(`../../shared/fonts/inter-pdf-${w}.ttf`, import.meta.url))]));
const icc = readFileSync(new URL('../../shared/assets/sRGB.icc', import.meta.url));

const gemachtAm = Date.UTC(2026, 10, 27, 9, 30, 0);
const abgeschlossen = () => finalizeInvoice(sampleInvoice(), sampleSettings(), { now: gemachtAm });

test('rechnungsDateien: PDF/A-3 mit ZUGFeRD und XRechnung, deterministisch', async () => {
  const a = await rechnungsDateien(abgeschlossen(), sampleSettings());
  const b = await rechnungsDateien(abgeschlossen(), sampleSettings());
  assert.equal(a.pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(Buffer.isBuffer(a.pdf) && Buffer.isBuffer(a.xml));
  assert.ok(a.pdf.equals(b.pdf), 'gleiche Rechnung, gleiche Bytes');
  assert.ok(a.xml.equals(b.xml));
  assert.equal(a.zugferd, true);
  assert.equal(a.fehler, null);
  assert.equal(a.pdfName, 'RE-2026-0001 Beispiel Baeckerei GmbH.pdf');
  assert.equal(a.xmlName, 'RE-2026-0001.xml');
  const xml = a.xml.toString('utf8');
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<rsm:CrossIndustryInvoice/);
  assert.match(xml, /urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0/);
  assert.match(xml, /<ram:ID>RE-2026-0001<\/ram:ID>/);
  const pdfText = a.pdf.toString('latin1');
  assert.match(pdfText, /factur-x\.xml/);
  assert.match(pdfText, /pdfaid:part>3</);
  assert.match(pdfText, /D:20261127093000/, 'Datum aus lockedAt');
});

test('rechnungsDateien: gleich wie scripts/xrechnung-samples.mjs (XML und PDF bei gleichem Datum)', async () => {
  const settings = sampleSettings();
  const invoice = sampleInvoice();
  const datum = new Date(Date.UTC(2026, 10, 27, 12));
  const ergebnis = await rechnungsDateien(invoice, settings, { datum });
  const context = { today: '2026-11-27' };
  assert.equal(ergebnis.xml.toString('utf8'), toCII(invoice, settings, { profile: 'xrechnung', context }));
  const xml = toCII(invoice, settings, { profile: 'en16931', context });
  const view = buildInvoiceView(invoice, settings, invoiceTotals(invoice, settings), { color: '#1D2939', head: 'filled' });
  const pdf = await createInvoicePdf(view, { fonts, iccProfile: icc, date: datum, einvoice: { xml, conformance: 'EN 16931' } });
  assert.ok(ergebnis.pdf.equals(Buffer.from(pdf)), 'PDF byte-gleich zum Skript');
});

test('rechnungsDateien: Schnappschuss abgeschlossener Rechnungen gilt, nicht die aktuellen Einstellungen', async () => {
  const inv = abgeschlossen();
  const neu = sampleSettings();
  neu.company.name = 'Ganz Neuer Name GmbH';
  const a = await rechnungsDateien(inv, neu);
  const b = await rechnungsDateien(inv, sampleSettings());
  assert.ok(a.xml.equals(b.xml));
  assert.doesNotMatch(a.xml.toString(), /Ganz Neuer Name/);
});

test('rechnungsDateien: unvollständige Rechnung gibt PDF ohne XML und nennt den Grund', async () => {
  const inv = sampleInvoice();
  inv.customer.street = '';
  const r = await rechnungsDateien(inv, sampleSettings());
  assert.equal(r.pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.equal(r.xml, null);
  assert.equal(r.zugferd, false);
  assert.match(r.fehler, /Straße/);
});

test('pdfDatum und designVon', () => {
  assert.equal(pdfDatum({ lockedAt: gemachtAm }).getTime(), gemachtAm);
  assert.equal(pdfDatum({ date: '2026-12-01' }).toISOString(), '2026-12-01T12:00:00.000Z');
  assert.equal(pdfDatum({}).toISOString(), '2000-01-01T00:00:00.000Z');
  assert.deepEqual(designVon({}), { color: '#1D2939', head: 'filled' });
  assert.deepEqual(designVon({ design: { color: '#ff0000', head: 'light' } }).head, 'light');
});

// ---------- Logo ----------

/** Baut ein PNG (RGBA, 8 Bit) mit wechselnden Filtern. */
function png(breite, hoehe, rgba, farbtyp = 6) {
  const kanaele = farbtyp === 6 ? 4 : 3;
  const zeilen = [];
  for (let y = 0; y < hoehe; y++) {
    const filter = y % 5;
    const roh = Buffer.alloc(breite * kanaele);
    for (let x = 0; x < breite; x++) for (let k = 0; k < kanaele; k++) roh[x * kanaele + k] = rgba[(y * breite + x) * 4 + k];
    const vorher = y > 0 ? zeilen.at(-1).roh : Buffer.alloc(roh.length);
    const kodiert = Buffer.alloc(roh.length);
    for (let i = 0; i < roh.length; i++) {
      const a = i >= kanaele ? roh[i - kanaele] : 0;
      const b = vorher[i];
      const c = i >= kanaele ? vorher[i - kanaele] : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
      const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      const pred = [0, a, b, (a + b) >> 1, pr][filter];
      kodiert[i] = (roh[i] - pred) & 0xff;
    }
    zeilen.push({ roh, daten: Buffer.concat([Buffer.from([filter]), kodiert]) });
  }
  const chunk = (typ, inhalt) => {
    const l = Buffer.alloc(4); l.writeUInt32BE(inhalt.length);
    return Buffer.concat([l, Buffer.from(typ, 'latin1'), inhalt, Buffer.alloc(4)]); // CRC prüft der Leser nicht
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(breite, 0); ihdr.writeUInt32BE(hoehe, 4); ihdr[8] = 8; ihdr[9] = farbtyp;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(zeilen.map((z) => z.daten)))), chunk('IEND', Buffer.alloc(0)),
  ]);
}

test('Logo: PNG wird zu Rohpixeln wie im Browser (alle Filter, Transparenz)', () => {
  const breite = 7; const hoehe = 6;
  const rgba = new Uint8Array(breite * hoehe * 4);
  for (let i = 0; i < rgba.length; i++) rgba[i] = (i * 37 + 11) & 0xff;
  const bild = pngDekodieren(png(breite, hoehe, rgba));
  assert.deepEqual([...bild.rgba], [...rgba]);
  const logo = logoRaster(`data:image/png;base64,${png(breite, hoehe, rgba).toString('base64')}`);
  assert.equal(logo.width, breite);
  assert.equal(logo.height, hoehe);
  assert.equal(logo.rgb[3], rgba[4]);
  assert.ok(logo.alpha, 'Transparenz erkannt');
  assert.equal(logo.alpha[1], rgba[7]);

  const deckend = new Uint8Array(4 * 4 * 4).fill(200);
  const ohne = logoRaster(`data:image/png;base64,${png(4, 4, deckend, 2).toString('base64')}`);
  assert.equal(ohne.alpha, null);
  assert.equal(ohne.rgb.length, 4 * 4 * 3);
  assert.ok(inflateSync); // zlib verfügbar
});

test('Logo: SVG, JPEG und Kaputtes geben null', () => {
  assert.equal(logoRaster('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), null);
  assert.equal(logoRaster('data:image/jpeg;base64,/9j/4AAQ'), null);
  assert.equal(logoRaster('data:image/png;base64,AAAA'), null);
  assert.equal(logoRaster(''), null);
});

test('rechnungsDateien: PNG-Logo landet im PDF', async () => {
  const s = sampleSettings();
  const rgba = new Uint8Array(20 * 10 * 4).fill(255);
  s.company.logo = `data:image/png;base64,${png(20, 10, rgba).toString('base64')}`;
  const mit = await rechnungsDateien(sampleInvoice(), s);
  const ohne = await rechnungsDateien(sampleInvoice(), sampleSettings());
  assert.match(mit.pdf.toString('latin1'), /\/Subtype \/Image/);
  assert.doesNotMatch(ohne.pdf.toString('latin1'), /\/Subtype \/Image/);
});

// ---------- E-Mail-Texte ----------

test('Vorlage: Empfänger, Betreff und Text im Sie-Ton', () => {
  const v = vorlage(abgeschlossen(), sampleSettings());
  assert.equal(v.an, 'buchhaltung@beispiel-baeckerei.de');
  assert.equal(v.sprache, 'de');
  assert.equal(v.betreff, 'Rechnung RE-2026-0001 von Max Mustermann Webdesign');
  // Kurzer Text ohne Technik: ein Satz zur Rechnung, ein Satz zur Zahlung, Gruß
  assert.match(v.text, /unsere Rechnung RE-2026-0001 vom 27\.11\.2026 über 1\.495,99\s€ finden Sie im Anhang\./);
  assert.match(v.text, /bis zum 11\.12\.2026/);
  assert.match(v.text, /Mit freundlichen Grüßen\nMax Mustermann Webdesign/);
  assert.doesNotMatch(v.text + v.html + v.betreff, /[–—]/, 'keine Gedankenstriche');
  assert.doesNotMatch(v.text + v.html, /ZUGFeRD|XRechnung|XML|E-Rechnung/, 'keine Fachbegriffe in der Kunden-Mail');
});

test('Vorlage: Nachricht ist vorbefüllt, Senden mit unverändertem Text ergibt dieselbe Mail ohne Doppelung', () => {
  const v = vorlage(abgeschlossen(), sampleSettings());
  assert.match(v.nachricht, /^Guten Tag,\n\nunsere Rechnung/);
  assert.match(v.nachricht, /Mit freundlichen Grüßen\nMax Mustermann Webdesign$/);
  assert.doesNotMatch(v.nachricht, /ZUGFeRD|Saldwell\./);
  const m = rechnungsMail({ data: abgeschlossen(), settings: sampleSettings(), nachricht: v.nachricht, anhang: 'pdf' });
  assert.equal(m.text.match(/Mit freundlichen Grüßen/g).length, 1);
  assert.equal(m.text.match(/Guten Tag/g).length, 1);
  // Der Text nennt keine Formate, deshalb ist die unveränderte Vorlage für jede Anhang-Wahl gleich der Standard-Mail
  for (const anhang of ['beide', 'pdf', 'xml']) {
    assert.equal(rechnungsMail({ data: abgeschlossen(), settings: sampleSettings(), nachricht: v.nachricht, anhang }).text,
      rechnungsMail({ data: abgeschlossen(), settings: sampleSettings(), anhang }).text);
  }
});

test('E-Mail: eigene Nachricht wird escaped, Sprachen en und tr', () => {
  const m = rechnungsMail({ data: abgeschlossen(), settings: sampleSettings(), nachricht: 'Danke <b>sehr</b> & bis bald\nZeile 2', anhang: 'pdf' });
  assert.match(m.text, /Danke <b>sehr<\/b> & bis bald\nZeile 2/);
  assert.match(m.html, /Danke &lt;b&gt;sehr&lt;\/b&gt; &amp; bis bald<br>Zeile 2/);
  assert.doesNotMatch(m.html, /<b>sehr/);
  // Eigener Text ersetzt die Vorlage: keine zweite Anrede, kein zweiter Gruß
  assert.doesNotMatch(m.text, /finden Sie im Anhang|Mit freundlichen Grüßen/);
  assert.match(m.text, /Versendet mit Saldwell\./);
  const ohne = rechnungsMail({ data: abgeschlossen(), settings: sampleSettings(), anhang: 'pdf' });
  assert.match(ohne.text, /finden Sie im Anhang\./);

  const en = rechnungsMail({ data: abgeschlossen(), settings: sampleSettings(), sprache: 'en' });
  assert.equal(en.subject, 'Invoice RE-2026-0001 from Max Mustermann Webdesign');
  assert.match(en.text, /for €1,495\.99/);
  const tr = rechnungsMail({ data: abgeschlossen(), settings: sampleSettings(), sprache: 'tr' });
  assert.match(tr.subject, /Max Mustermann Webdesign tarafından Fatura RE-2026-0001/);
  for (const t of [en, tr]) assert.doesNotMatch(t.text + t.html, /[–—]/);
});

test('E-Mail: Stornorechnung ohne Zahlungsaufforderung, Betreff ohne Zeilenumbruch', () => {
  const inv = { ...abgeschlossen(), kind: 'storno', number: 'RE-2026-0002' };
  const m = rechnungsMail({ data: inv, settings: sampleSettings() });
  assert.match(m.subject, /^Stornorechnung RE-2026-0002/);
  assert.doesNotMatch(m.text, /überweisen/);
  const s = sampleSettings();
  s.company.name = 'Böse\r\nBcc: x@y.de';
  const inv2 = sampleInvoice();
  assert.doesNotMatch(vorschlagBetreff(inv2, s), /[\r\n]/);
});

test('Absendername, Betrag, Sprache nach Land', () => {
  assert.equal(absenderName('Muster GmbH', 'de'), 'Muster GmbH über Saldwell');
  assert.equal(absenderName('Muster GmbH', 'en'), 'Muster GmbH via Saldwell');
  assert.equal(absenderName('Muster GmbH', 'tr'), 'Muster GmbH Saldwell üzerinden');
  assert.equal(absenderName('A "B" <c>\r\nd'), 'A B c d über Saldwell');
  assert.equal(absenderName(''), 'Saldwell');
  assert.match(betragText(123456, 'EUR', 'de'), /^1\.234,56\s€$/);
  assert.equal(betragText(9007199254740991, 'EUR', 'en'), '€90,071,992,547,409.91');
  assert.equal(spracheFuerKunde({ customer: { country: 'AT' } }), 'de');
  assert.equal(spracheFuerKunde({ customer: { country: 'TR' } }), 'tr');
  assert.equal(spracheFuerKunde({ customer: { country: 'FR' } }), 'en');
});

test('adresseGueltig: streng', () => {
  for (const ok of ['a@b.de', 'max.mustermann+rechnung@firma-x.co.uk', "o'neil@example.com"]) assert.equal(adresseGueltig(ok), true, ok);
  for (const schlecht of ['', 'a', 'a@b', 'a@b.c', '@b.de', 'a@@b.de', 'a b@c.de', 'a@b.de,c@d.de', 'a@b.de;c@d.de',
    'a@b.de\r\nBcc: c@d.de', '"x"@b.de', 'a..b@c.de', '.a@b.de', 'a@-b.de', 'Max <a@b.de>', `${'x'.repeat(65)}@b.de`, 'ä@b.de', null, 42]) {
    assert.equal(adresseGueltig(schlecht), false, String(schlecht));
  }
});

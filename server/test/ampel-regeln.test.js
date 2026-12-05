// Unit-Tests der Prüf-Ampel (server/ampel/regeln.js), ohne Datenbank.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ampel, pruefeXml, centAus, feldMuster } from '../ampel/regeln.js';
import { TEXTE } from '../ampel/texte.js';
import { sampleSettings, sampleInvoice } from '../../shared/samples.mjs';
import { finalizeInvoice, toCII } from '../../shared/invoice.js';

const HEUTE = '2026-11-27';

// Beispiel-Varianten der CI (bestehen den KoSIT-Validator). Das Skript schreibt beim Import seine Dateien:
// darum in einen temporären Ordner umlenken.
async function ladeVarianten() {
  const ordner = mkdtempSync(join(tmpdir(), 'ampel-'));
  const argv = process.argv.slice();
  const log = console.log;
  process.argv[2] = ordner;
  console.log = () => {};
  try {
    return (await import('../../scripts/xrechnung-samples.mjs')).variants;
  } finally {
    process.argv.splice(0, process.argv.length, ...argv);
    console.log = log;
    rmSync(ordner, { recursive: true, force: true });
  }
}

const regelnVon = (r) => r.punkte.filter((p) => p.stufe === 'rot').map((p) => p.regel);
const felderVon = (r, stufe) => r.punkte.filter((p) => !stufe || p.stufe === stufe).map((p) => p.feld);

test('alle CI-Beispiele sind nie rot (in allen Sprachen)', async () => {
  const varianten = await ladeVarianten();
  assert.ok(Object.keys(varianten).length >= 15);
  for (const [name, [s, i]] of Object.entries(varianten)) {
    for (const sprache of ['de', 'en', 'tr']) {
      const r = ampel(i, s, { sprache, heute: HEUTE });
      assert.notEqual(r.stufe, 'rot', `${name} (${sprache}): ${JSON.stringify(r.punkte)}`);
      assert.equal(typeof r.titel, 'string');
    }
  }
});

test('Beispiel aus shared/samples.mjs ist grün, auch abgeschlossen', () => {
  const r = ampel(sampleInvoice(), sampleSettings(), { heute: HEUTE });
  assert.equal(r.stufe, 'gruen');
  assert.deepEqual(r.punkte, []);
  assert.equal(r.titel, TEXTE.de.stufe.gruen);
  const fest = finalizeInvoice(sampleInvoice(), sampleSettings());
  // später geänderte Firmeneinstellungen gelten nicht für die abgeschlossene Rechnung
  const spaeter = sampleSettings();
  spaeter.company.street = '';
  assert.equal(ampel(fest, spaeter, { heute: HEUTE }).stufe, 'gruen');
  assert.equal(ampel(sampleInvoice(), spaeter, { heute: HEUTE }).stufe, 'rot');
});

test('Ergebnisform: Punkte mit stufe, feld, titel, erklaerung, regel', () => {
  const i = sampleInvoice();
  i.customer.street = '';
  const r = ampel(i, sampleSettings(), { heute: HEUTE });
  assert.equal(r.stufe, 'rot');
  assert.equal(r.titel, TEXTE.de.stufe.rot);
  for (const p of r.punkte) {
    assert.deepEqual(Object.keys(p).sort(), ['erklaerung', 'feld', 'regel', 'stufe', 'titel']);
    assert.ok(['rot', 'gelb'].includes(p.stufe));
    assert.ok(p.titel && p.erklaerung);
  }
  const p = r.punkte.find((x) => x.feld === 'customer.street');
  assert.equal(p.regel, '§ 14 Abs. 4 Nr. 1 UStG');
  assert.match(p.erklaerung, /Straße und Hausnummer/);
});

test('fehlende Adresse des Kunden und der Firma: rot', () => {
  const s = sampleSettings();
  s.company.city = '';
  const i = sampleInvoice();
  i.customer.zip = '';
  const r = ampel(i, s, { heute: HEUTE });
  assert.equal(r.stufe, 'rot');
  assert.ok(regelnVon(r).includes('BR-DE-3'));
  assert.ok(regelnVon(r).includes('BR-DE-9'));
});

test('Reverse-Charge ohne USt-IdNr. des Kunden: im Inland gelb (§ 14a Abs. 5 UStG), an EU-Kunden rot, jeweils BR-AE-02', () => {
  const i = sampleInvoice();
  i.items.forEach((x) => { x.taxType = 'AE'; });
  const inland = ampel(i, sampleSettings(), { heute: HEUTE });
  const pi = inland.punkte.find((x) => x.feld === 'customer.vatId');
  assert.equal(pi.stufe, 'gelb');
  assert.equal(pi.regel, 'BR-AE-02');
  // öffentlicher Auftraggeber: E-Rechnung Pflicht, also rot
  const oeffentlich = { ...i, customer: { ...i.customer, isPublic: true, reference: '991-01234-44' } };
  assert.equal(ampel(oeffentlich, sampleSettings(), { heute: HEUTE }).punkte.find((x) => x.feld === 'customer.vatId').stufe, 'rot');
  const eu = { ...i, customer: { ...i.customer, country: 'AT', zip: '1010', city: 'Wien' } };
  const s = sampleSettings();
  s.company.vatId = 'DE136695976';
  const r = ampel(eu, s, { heute: HEUTE });
  assert.equal(r.stufe, 'rot');
  const p = r.punkte.find((x) => x.feld === 'customer.vatId');
  assert.equal(p.stufe, 'rot');
  assert.equal(p.regel, 'BR-AE-02');
});

test('Kleinbetragsrechnung ohne Kundenanschrift: gelb, keine kaputte E-Rechnung', () => {
  const i = sampleInvoice();
  i.items = [{ ...i.items[0], quantity: '1', unitPrice: '50', discount: null }];
  i.discount = null;
  Object.assign(i.customer, { street: '', zip: '', city: '' });
  const r = ampel(i, sampleSettings(), { heute: HEUTE });
  assert.equal(r.stufe, 'gelb');
  assert.ok(!r.punkte.some((p) => p.stufe === 'rot'));
  assert.ok(r.punkte.some((p) => p.feld === 'customer.street'));
});

test('Kleinunternehmer: Erklärung zur Steuerkennung nennt die Steuernummer als ausreichend', () => {
  const s = { ...sampleSettings(), kleinunternehmer: true };
  s.company.taxId = '';
  const p = ampel(sampleInvoice(), s, { heute: HEUTE }).punkte.find((x) => x.feld === 'company.taxId');
  assert.equal(p.stufe, 'rot');
  assert.match(p.erklaerung, /Als Kleinunternehmer reicht/);
});

test('EU-Lieferung ohne eigene USt-IdNr.: rot mit BR-IC-02', () => {
  const i = sampleInvoice();
  Object.assign(i.customer, { country: 'AT', zip: '1010', city: 'Wien', street: 'Ringstraße 1', vatId: 'ATU12345678' });
  i.items.forEach((x) => { x.taxType = 'K'; });
  const r = ampel(i, sampleSettings(), { heute: HEUTE });
  assert.equal(r.punkte.find((x) => x.feld === 'company.vatId')?.regel, 'BR-IC-02');
});

test('öffentlicher Kunde ohne Leitweg-ID: rot mit BR-DE-15', () => {
  const i = sampleInvoice();
  i.customer.isPublic = true;
  const r = ampel(i, sampleSettings(), { heute: HEUTE });
  assert.equal(r.stufe, 'rot');
  assert.equal(r.punkte.find((x) => x.feld === 'customer.reference').regel, 'BR-DE-15');
});

test('keine Positionen: rot mit BR-16', () => {
  const i = sampleInvoice();
  i.items = [];
  const r = ampel(i, sampleSettings(), { heute: HEUTE });
  assert.equal(r.stufe, 'rot');
  assert.ok(regelnVon(r).includes('BR-16'));
});

test('weitere Pflichtangaben: Nummer, Steuernummer, Befreiungsgrund, Registerangaben', () => {
  const s = sampleSettings();
  s.company.taxId = '';
  const i = sampleInvoice();
  i.number = '';
  i.items[0].taxType = 'E';
  const r = ampel(i, s, { heute: HEUTE });
  assert.ok(regelnVon(r).includes('BR-02'));
  assert.ok(regelnVon(r).includes('§ 14 Abs. 4 Nr. 2 UStG'));
  assert.ok(regelnVon(r).includes('BR-E-10'));

  const g = sampleSettings();
  Object.assign(g.company, { name: 'Muster GmbH', legalForm: 'gmbh', vatId: 'DE136695976' });
  const rg = ampel(sampleInvoice(), g, { heute: HEUTE });
  assert.deepEqual(felderVon(rg, 'rot').sort(), ['company.officers', 'company.registerCourt', 'company.registerNumber']);
});

test('doppelte Rechnungsnummer: rot', () => {
  const r = ampel(sampleInvoice(), sampleSettings(), {
    heute: HEUTE, andere: [{ id: 'andere', number: 'RE-2026-0001', date: '2026-11-01', status: 'erstellt' }],
  });
  assert.equal(r.stufe, 'rot');
  assert.equal(r.punkte[0].feld, 'number');
});

test('Kunde ohne E-Mail: gelb, bei öffentlichem Auftraggeber rot', () => {
  const i = sampleInvoice();
  i.customer.email = '';
  const r = ampel(i, sampleSettings(), { heute: HEUTE });
  assert.equal(r.stufe, 'gelb');
  assert.deepEqual(felderVon(r), ['customer.email']);
  assert.equal(r.punkte[0].regel, 'PEPPOL-EN16931-R010');

  Object.assign(i.customer, { isPublic: true, reference: '04011000-12345-03' });
  const o = ampel(i, sampleSettings(), { heute: HEUTE });
  assert.equal(o.stufe, 'rot');
  assert.match(o.punkte[0].erklaerung, /Öffentliche Auftraggeber/);
});

test('XRechnung-Angaben der Firma fehlen: gelb mit BR-DE-Regeln', () => {
  const s = sampleSettings();
  Object.assign(s.company, { phone: '', email: '', iban: '' });
  const r = ampel(sampleInvoice(), s, { heute: HEUTE });
  assert.equal(r.stufe, 'gelb');
  const regeln = Object.fromEntries(r.punkte.map((p) => [p.feld, p.regel]));
  assert.equal(regeln['company.phone'], 'BR-DE-6');
  assert.equal(regeln['company.email'], 'BR-DE-7');
  assert.equal(regeln['company.iban'], 'BR-DE-23');
});

test('Fälligkeit in der Vergangenheit: gelb', () => {
  const r = ampel(sampleInvoice(), sampleSettings(), { heute: '2027-01-15' });
  assert.equal(r.stufe, 'gelb');
  assert.ok(felderVon(r).includes('dueDate'));
  // Stornorechnung hat keine Fälligkeit
  const st = ampel({ ...sampleInvoice(), kind: 'storno', reference: { number: 'RE-2026-0000', date: '2026-11-01' } }, sampleSettings(), { heute: '2027-01-15' });
  assert.ok(!felderVon(st).includes('dueDate'));
});

test('Tippfehler: gelb (Warnung der App)', () => {
  const i = sampleInvoice();
  i.customer.name = 'asdf';
  const r = ampel(i, sampleSettings(), { heute: HEUTE });
  assert.equal(r.stufe, 'gelb');
  assert.equal(r.punkte[0].feld, 'customer.name');
});

test('EU-Kunde mit USt-IdNr. und deutscher Umsatzsteuer: gelb, Reverse-Charge prüfen', () => {
  const i = sampleInvoice();
  Object.assign(i.customer, { country: 'AT', zip: '1010', city: 'Wien', street: 'Ringstraße 1', vatId: 'ATU12345678' });
  const r = ampel(i, sampleSettings(), { heute: HEUTE });
  assert.equal(r.stufe, 'gelb');
  assert.equal(r.punkte.find((p) => p.feld === 'customer.vatId').regel, '§ 13b UStG');
});

test('Rechnungsbetrag 0: gelb', () => {
  const i = sampleInvoice();
  i.items = [{ description: 'Kostenlose Erstberatung', details: '', quantity: '1', unit: 'H87', unitPrice: '0', taxType: 'S19', discount: null }];
  i.skonto = { enabled: false };
  const r = ampel(i, sampleSettings(), { heute: HEUTE });
  assert.notEqual(r.stufe, 'rot');
  assert.ok(felderVon(r).includes('items'));
});

test('kaputte Daten: rot statt Absturz', () => {
  for (const data of [null, 'x', [], { items: 'kein Array' }, { items: [null] }]) {
    const r = ampel(data, sampleSettings(), { heute: HEUTE });
    assert.equal(r.stufe, 'rot');
    assert.ok(r.punkte.length > 0);
  }
  assert.equal(ampel(sampleInvoice(), null, { heute: HEUTE }).stufe, 'rot');
});

test('Sprachen: en und tr übersetzt, unbekannte Sprache fällt auf Deutsch', () => {
  const i = sampleInvoice();
  i.customer.street = '';
  i.items[1].unitPrice = '';
  const en = ampel(i, sampleSettings(), { sprache: 'en', heute: HEUTE });
  assert.equal(en.titel, TEXTE.en.stufe.rot);
  const preis = en.punkte.find((p) => p.feld === 'items.1.unitPrice');
  assert.match(preis.erklaerung, /^Item 2: /);
  assert.equal(preis.titel, 'Price');
  const tr = ampel(i, sampleSettings(), { sprache: 'tr', heute: HEUTE });
  assert.match(tr.punkte.find((p) => p.feld === 'items.1.unitPrice').erklaerung, /^2\. kalem: /);
  assert.equal(ampel(i, sampleSettings(), { sprache: 'xx', heute: HEUTE }).titel, TEXTE.de.stufe.rot);
});

test('Texte: alle Sprachen haben dieselben Schlüssel, keine Gedankenstriche', () => {
  const schluessel = (t) => [...Object.keys(t.felder).map((k) => `f:${k}`), ...Object.keys(t.hinweise).map((k) => `h:${k}`)].sort();
  assert.deepEqual(schluessel(TEXTE.en), schluessel(TEXTE.de));
  assert.deepEqual(schluessel(TEXTE.tr), schluessel(TEXTE.de));
  for (const sprache of ['en', 'tr']) {
    for (const [k, f] of Object.entries(TEXTE[sprache].felder)) assert.ok(f.titel && f.tun && f.warum, `${sprache} ${k}`);
  }
  const alleTexte = JSON.stringify(TEXTE);
  assert.ok(!/[–—]/.test(alleTexte), 'keine Gedankenstriche');
  assert.ok(!/ - /.test(alleTexte), 'kein Bindestrich als Gedankenstrich');
});

test('feldMuster und centAus', () => {
  assert.equal(feldMuster('items.12.unitPrice'), 'items.*.unitPrice');
  assert.equal(feldMuster('items.0.discount.value'), 'items.*.discount.value');
  assert.equal(feldMuster('prepayments.1.gross'), 'prepayments.*');
  assert.equal(feldMuster('skonto.days'), 'skonto');
  assert.equal(centAus('1495.99'), 149599);
  assert.equal(centAus('-0.5'), -50);
  assert.equal(centAus('12'), 1200);
  assert.equal(centAus('1.234'), null);
});

test('pruefeXml: Summenregeln der echten E-Rechnung stimmen, manipulierte nicht', () => {
  const xml = toCII(sampleInvoice(), sampleSettings(), { profile: 'xrechnung', context: { today: HEUTE } });
  assert.deepEqual(pruefeXml(xml), []);
  const brutto = xml.replace('<ram:GrandTotalAmount>1495.99<', '<ram:GrandTotalAmount>1495.98<');
  assert.deepEqual(pruefeXml(brutto), ['BR-CO-15', 'BR-CO-16']);
  const zeile = xml.replace('<ram:LineTotalAmount>850.00<', '<ram:LineTotalAmount>851.00<');
  assert.deepEqual(pruefeXml(zeile), ['BR-CO-10']);
  const ohneFrist = xml.replace(/<ram:SpecifiedTradePaymentTerms>[\s\S]*?<\/ram:SpecifiedTradePaymentTerms>/, '');
  assert.deepEqual(pruefeXml(ohneFrist), ['BR-CO-25']);
});

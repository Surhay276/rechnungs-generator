// Eigene Abo-Rechnungen (TP24) ohne Datenbank: Beträge aller 8 Preise, Nummernformat, Käufer,
// Tarif aus Stripe-Objekten verschiedener API-Versionen, Leistungszeitraum, Storno, Mailtexte.
// Gültigkeit gegen KoSIT/veraPDF prüft die CI mit scripts/abo-rechnung-samples.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  nummerFormatieren, centAlsPreis, zeitraumAus, kaeuferAus, tarifAus, positionenAus, aboRechnungDaten,
  aboStornoDaten, aboDateien, betraegeVon, zahlungEintragen, aboRechnungsMail, positionsText, ZAHLUNGSART_CODE,
} from '../abo/rechnung.js';
import { verkaeuferEinstellungen } from '../abo/verkaeufer.js';
import { PREISE, lookupKey } from '../abo/preise.js';

const sek = (iso) => Math.floor(Date.parse(iso) / 1000);
const KUNDE = '01KBTEST00000000000000000A';

function stripeRechnung({ plan = 'plus', intervall = 'monat', gruender = false, brutto, start = '2026-12-05T09:30:00Z', ende = '2027-01-05T09:30:00Z', ...rest } = {}) {
  return {
    id: 'in_test',
    currency: 'eur',
    amount_paid: brutto,
    total: brutto,
    status_transitions: { paid_at: sek(start) },
    customer_name: 'Erika Mustermann',
    customer_email: 'erika@example.com',
    customer_address: { line1: 'Heidestraße 17', line2: null, postal_code: '51147', city: 'Köln', country: 'DE' },
    customer_tax_ids: [],
    lines: { data: [{ amount: brutto, period: { start: sek(start), end: sek(ende) }, price: { lookup_key: lookupKey(plan, intervall, gruender) } }] },
    ...rest,
  };
}

function rechnung(inv, { billing = null, nummer = 'SW-2026-00001', datum = '2026-12-05' } = {}) {
  const kaeufer = kaeuferAus({ billing, stripeInvoice: inv, kontoEmail: 'konto@example.com', kundennummer: KUNDE });
  const { items, zeitraum } = positionenAus(inv, inv.amount_paid);
  return aboRechnungDaten({ nummer, datum, kaeufer, items, zeitraum, bezahltAm: datum, stripe: { invoiceId: inv.id } });
}

const allePreise = [];
for (const plan of ['plus', 'pro']) for (const intervall of ['monat', 'jahr']) for (const gruender of [false, true]) {
  allePreise.push({ plan, intervall, gruender, brutto: PREISE[plan][intervall][gruender ? 'gruender' : 'normal'] });
}

test('verkaeufer.js: Impressumsangaben, Regelbesteuerung, Nummernformat', () => {
  const s = verkaeuferEinstellungen();
  assert.equal(s.company.name, 'Hüseyin Surhay Yilmaz - Surhay');
  assert.equal(s.company.vatId, 'DE460132065');
  assert.equal(s.company.zip, '10827');
  assert.equal(s.kleinunternehmer, false);
  assert.equal(s.company.iban, '');
  s.company.name = 'geändert';
  assert.equal(verkaeuferEinstellungen().company.name, 'Hüseyin Surhay Yilmaz - Surhay', 'jede Kopie frisch');
});

test('Nummernformat SW-<Jahr>-<5 Stellen>', () => {
  assert.equal(nummerFormatieren(2026, 1), 'SW-2026-00001');
  assert.equal(nummerFormatieren(2027, 12345), 'SW-2027-12345');
  assert.equal(nummerFormatieren(2027, 123456), 'SW-2027-123456');
  assert.throws(() => nummerFormatieren(2026, 0));
  assert.throws(() => nummerFormatieren(2026, 1.5));
});

test('centAlsPreis ohne Gleitkomma', () => {
  assert.equal(centAlsPreis(899), '8,99');
  assert.equal(centAlsPreis(14399), '143,99');
  assert.equal(centAlsPreis(5), '0,05');
  assert.equal(centAlsPreis(-464), '-4,64');
  assert.throws(() => centAlsPreis(8.99));
});

test('alle 8 Preise: netto + USt + Rundung = brutto, USt = netto × 19 % gerundet', async () => {
  assert.equal(allePreise.length, 8);
  for (const p of allePreise) {
    const data = rechnung(stripeRechnung(p));
    const b = betraegeVon(data);
    assert.equal(b.brutto, p.brutto, `${p.plan}/${p.intervall}/${p.gruender}`);
    assert.equal(b.netto + b.steuer + b.rundung, p.brutto);
    // BR-CO-17: Steuer = Basis × Satz, kaufmännisch gerundet (ganzzahlig: (netto*19 + 50) / 100)
    assert.equal(b.steuer, Number((BigInt(b.netto) * 19n + 50n) / 100n));
    assert.ok(Math.abs(b.rundung) <= 1, 'höchstens 1 Cent Rundung');
  }
  // Die beiden Preise, die rechnerisch nicht aufgehen, haben einen Rundungsbetrag (BT-114)
  assert.deepEqual(betraegeVon(rechnung(stripeRechnung({ brutto: 899 }))), { netto: 755, steuer: 143, rundung: 1, brutto: 899 });
  assert.deepEqual(betraegeVon(rechnung(stripeRechnung({ intervall: 'jahr', brutto: 7199 }))), { netto: 6050, steuer: 1150, rundung: -1, brutto: 7199 });
});

test('XRechnung: Rundungsbetrag, bezahlt (BT-113 = Betrag, BT-115 = 0), Zahlungsart 68, keine IBAN', async () => {
  const data = rechnung(stripeRechnung({ brutto: 899 }));
  const d = await aboDateien(data);
  const xml = d.xml.toString('utf8');
  assert.match(xml, /<ram:TypeCode>380<\/ram:TypeCode>/);
  assert.match(xml, /<ram:ID>SW-2026-00001<\/ram:ID>/);
  assert.match(xml, /<ram:TaxBasisTotalAmount>7\.55<\/ram:TaxBasisTotalAmount>/);
  assert.match(xml, /<ram:TaxTotalAmount currencyID="EUR">1\.43<\/ram:TaxTotalAmount>/);
  assert.match(xml, /<ram:RoundingAmount>0\.01<\/ram:RoundingAmount><ram:GrandTotalAmount>8\.98<\/ram:GrandTotalAmount><ram:TotalPrepaidAmount>8\.99<\/ram:TotalPrepaidAmount><ram:DuePayableAmount>0\.00<\/ram:DuePayableAmount>/);
  assert.match(xml, new RegExp(`<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>${ZAHLUNGSART_CODE}</ram:TypeCode><ram:Information>Bezahlt über Stripe</ram:Information>`));
  assert.match(xml, /Bezahlt über Stripe am 05\.12\.2026/);
  assert.match(xml, /<ram:BuyerReference>01KBTEST00000000000000000A<\/ram:BuyerReference>/);
  assert.match(xml, /urn:xeinkauf\.de:kosit:xrechnung_3\.0/);
  assert.doesNotMatch(xml, /IBANID|DE89370400440532013000|DueDateDateTime/);
  assert.equal(d.pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(!d.pdf.includes(Buffer.from('DE89370400440532013000')), 'Platzhalter-IBAN nicht im PDF');
  assert.ok(d.pdf.includes(Buffer.from('factur-x.xml')), 'ZUGFeRD eingebettet');
  // deterministisch
  const nochmal = await aboDateien(data);
  assert.ok(nochmal.pdf.equals(d.pdf) && nochmal.xml.equals(d.xml));
});

test('Leistungszeitraum (BT-73/74) aus der Stripe-Periode, Berliner Kalendertag', () => {
  assert.deepEqual(zeitraumAus({ start: sek('2026-12-05T09:30:00Z'), end: sek('2027-01-05T09:30:00Z') }), { von: '2026-12-05', bis: '2027-01-04' });
  assert.deepEqual(zeitraumAus({ start: sek('2026-11-30T23:30:00Z'), end: sek('2026-12-31T23:30:00Z') }), { von: '2026-12-01', bis: '2026-12-31' });
  assert.deepEqual(zeitraumAus({ start: sek('2026-12-05T09:30:00Z'), end: sek('2027-12-05T09:30:00Z') }), { von: '2026-12-05', bis: '2027-12-04' });
  assert.equal(zeitraumAus(null), null);
  const data = rechnung(stripeRechnung({ brutto: 899 }));
  assert.equal(data.serviceMode, 'period');
  assert.equal(data.serviceFrom, '2026-12-05');
  assert.equal(data.serviceTo, '2027-01-04');
  assert.equal(data.items[0].description, 'Saldwell Plus, monatlich, Zeitraum 05.12.2026 bis 04.01.2027');
});

test('Positionstexte und Gründerpreis', () => {
  assert.equal(positionsText({ plan: 'pro', intervall: 'jahr' }, { von: '2026-12-05', bis: '2027-12-04' }), 'Saldwell Pro, jährlich, Zeitraum 05.12.2026 bis 04.12.2027');
  const data = rechnung(stripeRechnung({ plan: 'pro', intervall: 'jahr', gruender: true, brutto: 4799, ende: '2027-12-05T09:30:00Z' }));
  assert.equal(data.items[0].details, 'Gründerpreis');
  assert.equal(data.items[0].unitPrice, '47,99');
  assert.equal(data.pricesGross, true);
});

test('Tarif robust: lookup_key alt, pricing neu (ohne Key) mit Metadaten, sonst Abo aus der DB', () => {
  const alt = { price: { lookup_key: 'saldwell_pro_jahr_gruender' } };
  assert.deepEqual(tarifAus(alt, {}), { plan: 'pro', intervall: 'jahr', gruender: true });
  const neu = { pricing: { type: 'price_details', price_details: { price: 'price_123', product: 'prod_1' } } };
  const inv = { parent: { subscription_details: { metadata: { plan: 'plus', intervall: 'jahr', gruender: 'false' } } } };
  assert.deepEqual(tarifAus(neu, inv), { plan: 'plus', intervall: 'jahr', gruender: false });
  const expandiert = { pricing: { price_details: { price: { id: 'price_1', lookup_key: 'saldwell_plus_monat' } } } };
  assert.deepEqual(tarifAus(expandiert, {}), { plan: 'plus', intervall: 'monat', gruender: false });
  assert.deepEqual(tarifAus(neu, {}, { plan: 'pro', intervall: 'monat', founder: 1 }), { plan: 'pro', intervall: 'monat', gruender: true });
  assert.equal(tarifAus(neu, {}), null);
  // ohne Tarif bleibt ein allgemeiner Text
  const ohne = positionenAus({ lines: { data: [{ amount: 899, pricing: neu.pricing, period: { start: sek('2026-12-05T09:30:00Z'), end: sek('2027-01-05T09:30:00Z') } }] } }, 899);
  assert.match(ohne.items[0].description, /^Saldwell Abo, Zeitraum/);
});

test('Positionen: Tarifwechsel mit anteiliger Gutschrift; Summe passt nicht → eine Position über den bezahlten Betrag', () => {
  const p = { start: sek('2026-12-20T08:00:00Z'), end: sek('2027-01-05T09:30:00Z') };
  const inv = { lines: { data: [
    { amount: -464, period: p, price: { lookup_key: 'saldwell_plus_monat' }, parent: { subscription_item_details: { proration: true } } },
    { amount: 962, period: p, price: { lookup_key: 'saldwell_pro_monat' }, parent: { subscription_item_details: { proration: true } } },
  ] } };
  const { items } = positionenAus(inv, 498);
  assert.equal(items.length, 2);
  assert.match(items[0].description, /^Gutschrift anteilig: Saldwell Plus/);
  assert.equal(items[0].unitPrice, '-4,64');
  assert.match(items[1].description, /^Anteilig: Saldwell Pro/);
  // Rabatt: Posten 899, bezahlt 450
  const rabatt = positionenAus({ lines: { data: [{ amount: 899, period: p, price: { lookup_key: 'saldwell_plus_monat' } }] } }, 450);
  assert.equal(rabatt.items.length, 1);
  assert.equal(rabatt.items[0].unitPrice, '4,50');
});

test('Käufer: Unternehmer mit deutscher USt-IdNr., Verbraucher ohne Firma, ungültige USt-IdNr. fällt weg', () => {
  const inv = stripeRechnung({ brutto: 899, customer_tax_ids: [{ type: 'eu_vat', value: 'DE 136 695 976' }] });
  const u = kaeuferAus({ billing: { firma: 'Muster GmbH', name: 'Max Muster' }, stripeInvoice: inv, kundennummer: KUNDE });
  assert.equal(u.name, 'Muster GmbH');
  assert.equal(u.vatId, 'DE136695976');
  assert.equal(u.street, 'Heidestraße 17');
  assert.equal(u.reference, KUNDE);

  const v = kaeuferAus({ stripeInvoice: stripeRechnung({ brutto: 899 }), kontoEmail: 'k@example.com' });
  assert.equal(v.name, 'Erika Mustermann');
  assert.equal(v.vatId, '');
  assert.equal(v.email, 'erika@example.com');

  // Anschrift aus billing, wenn Stripe keine hat; ungültige USt-IdNr. und E-Mail fallen weg
  const b = kaeuferAus({
    billing: { name: 'Ayşe Yılmaz', strasse: 'Sonnenallee 50', plz: '12045', ort: 'Berlin', land: 'de', ustId: 'DE123', email: 'kaputt' },
    stripeInvoice: { customer_address: null, customer_email: null },
    kontoEmail: 'konto@example.com',
  });
  assert.deepEqual([b.name, b.street, b.zip, b.city, b.country, b.vatId, b.email], ['Ayşe Yılmaz', 'Sonnenallee 50', '12045', 'Berlin', 'DE', '', 'konto@example.com']);

  // Zusatzzeile der Anschrift
  const z = kaeuferAus({ stripeInvoice: { customer_name: 'A B', customer_address: { line1: 'Weg 1', line2: 'Hinterhaus', postal_code: '10115', city: 'Berlin', country: 'DE' } } });
  assert.equal(z.street, 'Weg 1, Hinterhaus');
});

test('Unternehmer-Rechnung: USt-IdNr. des Käufers in XRechnung (BT-48)', async () => {
  const inv = stripeRechnung({ plan: 'pro', intervall: 'jahr', brutto: 14399, ende: '2027-12-05T09:30:00Z', customer_tax_ids: [{ type: 'eu_vat', value: 'DE136695976' }] });
  const data = rechnung(inv, { billing: { firma: 'Muster GmbH' } });
  const xml = (await aboDateien(data)).xml.toString('utf8');
  assert.match(xml, /<ram:BuyerTradeParty><ram:Name>Muster GmbH<\/ram:Name>[\s\S]*<ram:ID schemeID="VA">DE136695976<\/ram:ID>/);
  assert.match(xml, /<ram:SellerTradeParty>[\s\S]*<ram:ID schemeID="VA">DE460132065<\/ram:ID>/);
});

test('Storno in voller Höhe: Typcode 381, Bezug BT-25 auf die Originalnummer, gleiche Beträge', async () => {
  const original = rechnung(stripeRechnung({ brutto: 899 }));
  const storno = aboStornoDaten(original, { nummer: 'SW-2026-00002', datum: '2026-12-08', betragCents: 899, erstattetAm: '2026-12-08', refundId: 're_1' });
  assert.equal(storno.kind, 'storno');
  assert.deepEqual(storno.reference, { number: 'SW-2026-00001', date: '2026-12-05' });
  assert.equal(storno.items.length, 1);
  assert.equal(storno.items[0].description, original.items[0].description);
  assert.match(storno.intro, /in voller Höhe/);
  assert.deepEqual(betraegeVon(storno), { netto: 755, steuer: 143, rundung: 1, brutto: 899 });
  const xml = (await aboDateien(storno)).xml.toString('utf8');
  assert.match(xml, /<ram:TypeCode>381<\/ram:TypeCode>/);
  assert.match(xml, /<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>SW-2026-00001<\/ram:IssuerAssignedID>/);
  assert.match(xml, /Erstattet über Stripe am 08\.12\.2026/);
  assert.match(xml, /<ram:DuePayableAmount>0\.00<\/ram:DuePayableAmount>/);
});

test('Teilerstattung: Rechnungskorrektur über den erstatteten Betrag; nach Teilerstattung bleibt auch der Rest Teilerstattung', () => {
  const original = rechnung(stripeRechnung({ plan: 'pro', intervall: 'jahr', brutto: 14399, ende: '2027-12-05T09:30:00Z' }));
  const teil = aboStornoDaten(original, { nummer: 'SW-2026-00003', datum: '2026-12-10', betragCents: 5000, erstattetAm: '2026-12-10' });
  assert.equal(teil.items.length, 1);
  assert.equal(teil.items[0].description, 'Teilerstattung zu Rechnung SW-2026-00001');
  assert.equal(betraegeVon(teil).brutto, 5000);
  assert.match(teil.intro, /Teilerstattung/);
  const rest = aboStornoDaten(original, { nummer: 'SW-2026-00004', datum: '2026-12-11', betragCents: 14399, erstattetAm: '2026-12-11', bisherErstattet: 5000 });
  assert.match(rest.intro, /Teilerstattung/);
});

test('zahlungEintragen wirft, wenn die erwartete Struktur fehlt', () => {
  assert.throws(() => zahlungEintragen('<x/>', { betragCents: 1, hinweis: 'a', bedingungen: 'b' }), /nicht eindeutig/);
});

test('Mailtexte DE/EN/TR: Betreff mit Nummer, keine Gedankenstriche, HTML escaped', () => {
  for (const locale of ['de', 'en', 'tr', 'fr', null]) {
    for (const art of ['rechnung', 'storno']) {
      const m = aboRechnungsMail({ locale, nummer: 'SW-2026-00001', art, bezug: 'SW-2026-00000' });
      assert.match(m.subject, /SW-2026-00001/);
      assert.doesNotMatch(`${m.subject}${m.text}${m.html}`, /[–—]/);
      assert.match(m.html, /<html lang="(de|en|tr)">/);
    }
  }
  assert.match(aboRechnungsMail({ locale: 'en', nummer: 'SW-1' }).subject, /^Your Saldwell invoice/);
  assert.match(aboRechnungsMail({ locale: 'tr', nummer: 'SW-1' }).subject, /^Saldwell faturan/);
  assert.match(aboRechnungsMail({ locale: 'de', nummer: 'SW-1', art: 'storno' }).subject, /Rechnungskorrektur/);
});

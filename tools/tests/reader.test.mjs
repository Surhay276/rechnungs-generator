// Tests für den E-Rechnungs-Leser (Parser, PDF-Extraktion, Prüfregeln, Bericht).
// Aufruf: node --test tools/tests/reader.test.mjs
// Node hat keinen DOMParser: die Parser laufen hier mit einem kleinen eigenen XML-Parser (lib/mini-xml.mjs),
// der dieselbe Schnittstelle bietet. Die Browser-Seite prüft tools/tests/reader.browser.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { analyze } from '../../js/reader/analyze.js';
import { extractEmbeddedFiles } from '../../js/reader/pdf-extract.js';
import { checkLeitwegId, checkIban, detectProfile } from '../../js/reader/model.js';
import { ruleMessage, formatter, RULE_TEXT } from '../../js/reader/i18n.js';
import { reportText, reportObject } from '../../js/reader/report.js';
import { parseXmlMini } from './lib/mini-xml.mjs';

const root = new URL('../../', import.meta.url);
const read = (p) => new Uint8Array(readFileSync(new URL(p, root)));
const enc = (s) => new TextEncoder().encode(s);
const run = (bytes, name = 'test') => analyze(bytes, { name, parseXml: parseXmlMini });
const ids = (r) => r.result.findings.map((f) => f.id);
const errorsOf = (r) => r.result.findings.filter((f) => f.severity === 'error').map((f) => f.id);

const SAMPLE_UBL = readFileSync(new URL('assets/samples/muster-xrechnung-ubl.xml', root), 'utf8');
const SAMPLE_CII = readFileSync(new URL('assets/samples/muster-xrechnung-cii.xml', root), 'utf8');

// ---------- PDF-Bausteine für Tests ----------
function buildPdf(objects, { trailer, xrefStream = false } = {}) {
  // objects: Array von [num, dictText, streamBytes?]
  const parts = [enc('%PDF-1.7\n%\xE2\xE3\n')];
  let len = parts[0].length;
  const offsets = {};
  for (const [num, dict, stream] of objects) {
    offsets[num] = len;
    const head = enc(`${num} 0 obj\n${dict}\n`);
    const chunks = [head];
    if (stream) chunks.push(enc('stream\n'), stream, enc('\nendstream\n'));
    chunks.push(enc('endobj\n'));
    for (const c of chunks) { parts.push(c); len += c.length; }
  }
  if (!xrefStream) parts.push(enc(`trailer\n${trailer}\nstartxref\n${len}\n%%EOF\n`));
  else parts.push(enc(`startxref\n${len}\n%%EOF\n`));
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function zugferdPdf(xml, { objStm = false, name = 'factur-x.xml' } = {}) {
  const data = deflateSync(Buffer.from(xml, 'utf8'));
  const ef = [5, `<< /Type /EmbeddedFile /Subtype /text#2Fxml /Filter /FlateDecode /Length ${data.length} >>`, data];
  const objs = {
    1: `<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(${name}) 4 0 R] >> >> /AF [4 0 R] >>`,
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
    4: `<< /Type /Filespec /F (${name}) /UF (${name}) /AFRelationship /Alternative /EF << /F 5 0 R /UF 5 0 R >> >>`,
  };
  if (!objStm) {
    return buildPdf([...Object.entries(objs).map(([n, d]) => [Number(n), d]), ef], { trailer: '<< /Size 6 /Root 1 0 R >>' });
  }
  // Objekte 1 bis 4 in einem Objektstrom, dazu ein Querverweis-Strom mit PNG-Prädiktor
  let body = '';
  const header = [];
  for (const [n, d] of Object.entries(objs)) { header.push(`${n} ${body.length}`); body += `${d}\n`; }
  const head = `${header.join(' ')}\n`;
  const objStmData = deflateSync(Buffer.from(head + body, 'latin1'));
  const objstm = [6, `<< /Type /ObjStm /N 4 /First ${head.length} /Filter /FlateDecode /Length ${objStmData.length} >>`, objStmData];
  const rows = Buffer.alloc(8 * 5);
  for (let i = 0; i < 8; i += 1) rows[i * 5] = 2; // Filtertyp „Up“ (Inhalt hier egal)
  const xrefData = deflateSync(rows);
  const xref = [7, `<< /Type /XRef /Size 8 /W [1 2 1] /Root 1 0 R /Filter /FlateDecode /DecodeParms << /Columns 4 /Predictor 12 >> /Length ${xrefData.length} >>`, xrefData];
  return buildPdf([ef, objstm, xref], { xrefStream: true });
}

// ---------- Beispiele der Seite ----------
test('Beispiel XRechnung UBL: gültig, Inhalt gelesen', async () => {
  const r = await run(enc(SAMPLE_UBL), 'muster-xrechnung-ubl.xml');
  assert.equal(r.ok, true);
  assert.equal(r.kind, 'ubl-invoice');
  assert.equal(r.invoice.profile.label, 'XRechnung 3.0');
  assert.equal(r.result.summary.status, 'ok', JSON.stringify(r.result.findings));
  assert.equal(r.invoice.number, 'RE-2026-0042');
  assert.equal(r.invoice.seller.name, 'Muster GmbH');
  assert.equal(r.invoice.buyerReference, '04011000-12345-03');
  assert.equal(r.invoice.lines.length, 3);
  assert.equal(r.invoice.lines[1].unit, 'HUR');
  assert.equal(r.invoice.payment.means[0].account.iban, 'DE89370400440532013000');
  assert.ok(r.result.checked > 80);
});

test('Beispiel XRechnung CII: gültig und gleicher Inhalt wie UBL', async () => {
  const c = await run(enc(SAMPLE_CII));
  const u = await run(enc(SAMPLE_UBL));
  assert.equal(c.ok, true);
  assert.equal(c.kind, 'cii');
  assert.equal(c.result.summary.status, 'ok', JSON.stringify(c.result.findings));
  for (const k of ['number', 'issueDate', 'dueDate', 'currency', 'buyerReference', 'paymentTerms']) assert.equal(c.invoice[k], u.invoice[k], k);
  for (const k of ['lineNet', 'net', 'vat', 'gross', 'payable']) assert.equal(c.invoice.totals[k].value, u.invoice.totals[k].value, k);
  assert.deepEqual(c.invoice.vat.map((v) => [v.category, v.rate.value, v.base.value, v.amount.value]), u.invoice.vat.map((v) => [v.category, v.rate.value, v.base.value, v.amount.value]));
});

test('ZUGFeRD-PDF aus der Saldwell-App: XML gefunden und gültig', async () => {
  const r = await run(read('assets/samples/muster-zugferd.pdf'), 'muster-zugferd.pdf');
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.source, 'pdf');
  assert.equal(r.pdf.xmlName, 'factur-x.xml');
  assert.equal(r.invoice.profile.key, 'en16931');
  assert.equal(r.result.summary.status, 'ok', JSON.stringify(r.result.findings));
  assert.equal(r.result.scope.xrechnung, false);
  assert.equal(r.invoice.seller.name, 'Muster GmbH');
});

// ---------- Offizielle Testdateien (KoSIT, Apache-2.0) ----------
for (const f of readdirSync(new URL('tools/tests/fixtures/reader/', root)).filter((x) => x.endsWith('.xml'))) {
  test(`KoSIT ${f}: ohne Fehler`, async () => {
    const r = await run(read(`tools/tests/fixtures/reader/${f}`), f);
    assert.equal(r.ok, true);
    assert.equal(r.invoice.profile.key, 'xrechnung');
    assert.deepEqual(errorsOf(r), []);
    // Jede Meldung hat einen Text in DE und EN
    for (const x of r.result.findings) for (const lang of ['de', 'en']) assert.notEqual(ruleMessage(x, lang, formatter(lang)), x.id);
  });
}

// ---------- Fehlerfälle ----------
test('PDF ohne eingebettete XML: klare Meldung', async () => {
  const pdf = buildPdf([[1, '<< /Type /Catalog /Pages 2 0 R >>'], [2, '<< /Type /Pages /Kids [] /Count 0 >>']], { trailer: '<< /Size 3 /Root 1 0 R >>' });
  const r = await run(pdf, 'normal.pdf');
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'pdf-no-xml');
});

test('PDF mit Objektstrom (/ObjStm) und Querverweis-Strom (/XRef)', async () => {
  const pdf = zugferdPdf(SAMPLE_CII, { objStm: true });
  const info = await extractEmbeddedFiles(pdf);
  assert.equal(info.files.length, 1);
  assert.equal(info.files[0].name, 'factur-x.xml');
  assert.equal(info.files[0].mime, 'text/xml');
  const r = await run(pdf, 'objstm.pdf');
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.result.summary.status, 'ok');
});

test('PDF mit älterem Anhangsnamen ZUGFeRD-invoice.xml', async () => {
  const r = await run(zugferdPdf(SAMPLE_CII, { name: 'ZUGFeRD-invoice.xml' }));
  assert.equal(r.ok, true);
  assert.equal(r.pdf.xmlName, 'ZUGFeRD-invoice.xml');
});

test('Kaputte XML: saubere Fehlermeldung', async () => {
  const r = await run(enc(SAMPLE_UBL.replace('</cbc:ID>', '</cbc:IDX>')), 'kaputt.xml');
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'xml-broken');
});

test('DOCTYPE wird abgelehnt', async () => {
  const r = await run(enc(`<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]>${SAMPLE_UBL.replace(/^<\?xml[^>]*>/, '')}`));
  assert.equal(r.error.code, 'xml-doctype');
});

test('Unbekannte XML, leere und fremde Dateien', async () => {
  assert.equal((await run(enc('<?xml version="1.0"?><Order xmlns="urn:x"/>'))).error.code, 'xml-unknown-root');
  assert.equal((await run(new Uint8Array(0))).error.code, 'empty');
  assert.equal((await run(enc('Hallo Welt'))).error.code, 'unknown-type');
  assert.equal((await run(new Uint8Array(20 * 1024 * 1024 + 1))).error.code, 'too-big');
});

test('Rechenfehler werden gefunden', async () => {
  // Zahlbetrag und Bruttobetrag verfälscht, eine Position falsch summiert
  const bad = SAMPLE_CII
    .replace('<ram:GrandTotalAmount>1250.13</ram:GrandTotalAmount>', '<ram:GrandTotalAmount>1250.31</ram:GrandTotalAmount>')
    .replace('<ram:LineTotalAmount>49.80</ram:LineTotalAmount>', '<ram:LineTotalAmount>48.80</ram:LineTotalAmount>');
  assert.notEqual(bad, SAMPLE_CII);
  const r = await run(enc(bad));
  const e = errorsOf(r);
  assert.ok(e.includes('BR-CO-10'), e.join());
  assert.ok(e.includes('BR-CO-15'), e.join());
  assert.ok(e.includes('BR-CO-16'), e.join());
  assert.ok(e.includes('BR-S-08'), e.join());
  assert.ok(ids(r).includes('CALC-LINE'));
  assert.equal(r.result.summary.status, 'error');
  const co15 = r.result.findings.find((f) => f.id === 'BR-CO-15');
  assert.equal(co15.params.expected, 1250.13);
  assert.match(ruleMessage(co15, 'de', formatter('de')), /1\.250,13/);
});

test('Falsche Steuer je Satz (BR-CO-17) und zu viele Nachkommastellen (BR-DEC)', async () => {
  const bad = SAMPLE_UBL.replace(/<cbc:TaxAmount currencyID="EUR">3\.49<\/cbc:TaxAmount>/, '<cbc:TaxAmount currencyID="EUR">3.499</cbc:TaxAmount>');
  assert.notEqual(bad, SAMPLE_UBL);
  const e = errorsOf(await run(enc(bad)));
  assert.ok(e.includes('BR-DEC-20'), e.join());
  // 0,009 Abweichung liegt in der Toleranz von 0,01
  assert.ok(!e.includes('BR-CO-14'), e.join());
  const wrong = SAMPLE_UBL.replace(/<cbc:TaxAmount currencyID="EUR">3\.49<\/cbc:TaxAmount>/, '<cbc:TaxAmount currencyID="EUR">3.60</cbc:TaxAmount>');
  const r2 = await run(enc(wrong));
  const e2 = errorsOf(r2);
  assert.ok(e2.includes('BR-CO-17'), e2.join());
  assert.ok(e2.includes('BR-CO-14'), e2.join());
  assert.ok(!e2.some((id) => id.startsWith('BR-DEC')), e2.join());
  const co17 = r2.result.findings.find((f) => f.id === 'BR-CO-17');
  assert.equal(co17.params.expected, 3.49);
});

test('XRechnung ohne Leitweg-ID (BR-DE-15) und ohne Kontakt-Telefon (BR-DE-6)', async () => {
  const bad = SAMPLE_UBL.replace(/<cbc:BuyerReference>[^<]*<\/cbc:BuyerReference>/, '').replace(/<cbc:Telephone>[^<]*<\/cbc:Telephone>/, '');
  const r = await run(enc(bad));
  const e = errorsOf(r);
  assert.ok(e.includes('BR-DE-15'), e.join());
  assert.ok(e.includes('BR-DE-6'), e.join());
  const f = r.result.findings.find((x) => x.id === 'BR-DE-15');
  assert.equal(f.bt, 'BT-10');
  assert.match(ruleMessage(f, 'de', formatter('de')), /Leitweg-ID/);
});

test('Leitweg-ID mit falscher Prüfziffer: Hinweis', async () => {
  const r = await run(enc(SAMPLE_UBL.replace('04011000-12345-03', '04011000-12345-04')));
  const f = r.result.findings.find((x) => x.id === 'LEITWEG-CHECK');
  assert.equal(f?.severity, 'warning');
  assert.equal(r.result.summary.status, 'warning');
});

test('UBL-Gutschrift (CreditNote) wird gelesen', async () => {
  const cn = SAMPLE_UBL
    .replace(/ubl:Invoice/g, 'ubl:CreditNote')
    .replace('urn:oasis:names:specification:ubl:schema:xsd:Invoice-2', 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2')
    .replace(/<cbc:DueDate>[^<]*<\/cbc:DueDate>/, '')
    .replace('<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>', '<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>')
    .replace(/InvoiceLine>/g, 'CreditNoteLine>')
    .replace(/InvoicedQuantity/g, 'CreditedQuantity')
    .replace('</cbc:ProfileID>', '</cbc:ProfileID>')
    .replace('<cac:AccountingSupplierParty>', '<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>RE-2026-0040</cbc:ID><cbc:IssueDate>2026-11-02</cbc:IssueDate></cac:InvoiceDocumentReference></cac:BillingReference><cac:AccountingSupplierParty>');
  const r = await run(enc(cn), 'gutschrift.xml');
  assert.equal(r.ok, true);
  assert.equal(r.kind, 'ubl-creditnote');
  assert.equal(r.invoice.docKind, 'CreditNote');
  assert.equal(r.invoice.typeCode, '381');
  assert.equal(r.invoice.lines.length, 3);
  assert.equal(r.invoice.lines[0].quantity.value, 1);
  assert.equal(r.invoice.precedingInvoices[0].id, 'RE-2026-0040');
  assert.deepEqual(errorsOf(r), []);
});

test('Profil MINIMUM: keine E-Rechnung nach § 14 UStG', async () => {
  const min = SAMPLE_CII.replace('urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0', 'urn:factur-x.eu:1p0:minimum');
  const r = await run(enc(min));
  assert.equal(r.invoice.profile.key, 'minimum');
  assert.ok(errorsOf(r).includes('PROFILE-NO-EINVOICE'));
  assert.equal(r.result.scope.en16931, false);
});

test('Profile erkennen', () => {
  assert.equal(detectProfile('urn:factur-x.eu:1p0:basicwl').key, 'basicwl');
  assert.equal(detectProfile('urn:cen.eu:en16931:2017#compliant#urn:factur-x.eu:1p0:basic').key, 'basic');
  assert.equal(detectProfile('urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended').key, 'extended');
  assert.equal(detectProfile('urn:cen.eu:en16931:2017').key, 'en16931');
  assert.equal(detectProfile('urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_2.3').label, 'XRechnung 2.3');
  assert.equal(detectProfile('urn:cen.eu:en16931:2017#conformant#urn:xeinkauf.de:kosit:extension:xrechnung_3.0').extension, true);
});

test('Reverse Charge ohne USt-IdNr. des Käufers (BR-AE-02) und ohne Befreiungsgrund (BR-AE-10)', async () => {
  const f = read('tools/tests/fixtures/reader/kosit-01.21a-INVOICE_uncefact.xml');
  let x = new TextDecoder().decode(f);
  x = x.replace(/<ram:BuyerTradeParty>([\s\S]*?)<\/ram:BuyerTradeParty>/, (m) => m.replace(/<ram:SpecifiedTaxRegistration>[\s\S]*?<\/ram:SpecifiedTaxRegistration>/g, '').replace(/<ram:SpecifiedLegalOrganization>[\s\S]*?<\/ram:SpecifiedLegalOrganization>/g, ''));
  x = x.replace(/<ram:ExemptionReason>[^<]*<\/ram:ExemptionReason>/g, '').replace(/<ram:ExemptionReasonCode>[^<]*<\/ram:ExemptionReasonCode>/g, '');
  const e = errorsOf(await run(enc(x)));
  assert.ok(e.includes('BR-AE-02'), e.join());
  assert.ok(e.includes('BR-AE-10'), e.join());
});

test('Anhang (BT-125) wird gelesen', async () => {
  const withAtt = SAMPLE_UBL.replace('<cac:AccountingSupplierParty>', '<cac:AdditionalDocumentReference><cbc:ID>Stundenzettel</cbc:ID><cbc:DocumentDescription>Nachweis</cbc:DocumentDescription><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/csv" filename="stunden.csv">ZGF0dW07c3R1bmRlbgo=</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference><cac:AccountingSupplierParty>');
  const r = await run(enc(withAtt));
  assert.equal(r.invoice.attachments.length, 1);
  assert.equal(r.invoice.attachments[0].data.filename, 'stunden.csv');
  assert.equal(r.result.summary.status, 'ok');
});

test('Kodierung ISO-8859-1 aus der XML-Deklaration', async () => {
  const latin = SAMPLE_UBL.replace('encoding="UTF-8"', 'encoding="ISO-8859-1"');
  const bytes = Uint8Array.from(latin, (c) => c.charCodeAt(0) & 255);
  const r = await run(bytes);
  assert.equal(r.ok, true);
  assert.equal(r.invoice.seller.address.line1, 'Musterstraße 1');
});

test('Prüfziffern: Leitweg-ID und IBAN', () => {
  assert.equal(checkLeitwegId('04011000-12345-03').valid, true);
  assert.equal(checkLeitwegId('04011000-12345-04').valid, false);
  assert.equal(checkLeitwegId('991-33333TEST-33').looksLike, true);
  assert.equal(checkLeitwegId('RE-2026-0001').looksLike, false);
  assert.equal(checkIban('DE89 3704 0044 0532 0130 00'), true);
  assert.equal(checkIban('DE89 3704 0044 0532 0130 01'), false);
});

test('Prüfbericht als Text und JSON', async () => {
  const r = await run(enc(SAMPLE_UBL.replace(/<cbc:BuyerReference>[^<]*<\/cbc:BuyerReference>/, '')), 'x.xml');
  const now = new Date('2026-12-04T10:00:00Z');
  const txt = reportText(r, 'de', now);
  assert.match(txt, /BR-DE-15/);
  assert.match(txt, /ersetzt nicht die offizielle Validierung \(KoSIT-Validator\)/);
  const obj = reportObject(r, 'en', now);
  assert.equal(obj.result.status, 'error');
  assert.equal(obj.findings.find((f) => f.id === 'BR-DE-15').field, 'BT-10');
  assert.ok(obj.ustg14.length >= 9);
  JSON.parse(JSON.stringify(obj));
});

test('Alle Regeltexte haben Deutsch und Englisch', () => {
  for (const [k, v] of Object.entries(RULE_TEXT)) {
    assert.equal(v.length, 2, k);
    assert.ok(v[0] && v[1], k);
    assert.doesNotMatch(v[0], /[–—]/, `Gedankenstrich in ${k}`);
  }
});

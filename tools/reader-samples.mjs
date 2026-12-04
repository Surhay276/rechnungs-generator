/**
 * Erzeugt die Beispieldateien für den E-Rechnungs-Leser (assets/samples/) mit fiktiven Daten („Muster GmbH“).
 * - XRechnung 3.0 CII und ZUGFeRD-PDF (EN 16931) mit dem Code der Saldwell-App (app/js)
 * - XRechnung 3.0 UBL: aus der CII-Datei über das Modell des Lesers übertragen (gleicher Inhalt)
 *
 * Aufruf: node tools/reader-samples.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { toCII, invoiceTotals } from '../app/js/invoice.js';
import { buildInvoiceView } from '../app/js/view.js';
import { createInvoicePdf } from '../app/js/invoice-pdf.js';
import { parseCII } from '../js/reader/parse-cii.js';
import { parseXmlMini } from './tests/lib/mini-xml.mjs';

const outDir = new URL('../assets/samples/', import.meta.url);
mkdirSync(outDir, { recursive: true });

const settings = () => ({
  company: {
    name: 'Muster GmbH', contact: 'Erika Muster', street: 'Musterstraße 1', zip: '10115', city: 'Berlin', country: 'DE',
    taxId: '30/123/45678', vatId: 'DE123456788', email: 'rechnung@muster-gmbh.example', phone: '030 1234567',
    iban: 'DE89 3704 0044 0532 0130 00', bic: '', bank: 'Musterbank', logo: '', // pragma: allowlist secret
    legalForm: 'gmbh', registerCourt: 'Amtsgericht Berlin (Charlottenburg)', registerNumber: 'HRB 12345 B', officers: 'Erika Muster',
  },
  kleinunternehmer: false,
  numberFormat: { pattern: 'RE-{JJJJ}-{NR}', digits: 4 },
  defaults: { intro: '', note: 'Vielen Dank für deinen Auftrag.', paymentDays: 14 },
});

const invoice = (customer, number) => ({
  id: number, number, kind: 'invoice', status: 'entwurf', date: '2026-12-01', paymentDays: 14, dueDate: '',
  serviceMode: 'period', serviceFrom: '2026-11-01', serviceTo: '2026-11-30', currency: 'EUR', pricesGross: false,
  customer,
  items: [
    { description: 'Website-Wartung November', details: 'Updates, Sicherung, Kontrolle', quantity: '1', unit: 'MON', unitPrice: '450,00', taxType: 'S19', discount: null },
    { description: 'Beratung E-Rechnung', details: '', quantity: '6,5', unit: 'HUR', unitPrice: '95,00', taxType: 'S19', discount: { type: 'percent', value: '10' } },
    { description: 'Fachbuch „E-Rechnung kompakt“', details: '', quantity: '2', unit: 'H87', unitPrice: '24,90', taxType: 'S7', discount: null },
  ],
  discount: { type: 'amount', value: '' }, exemptionReason: '', retentionNotice: false,
  skonto: { enabled: true, percent: '2', days: 7 }, giroCode: true, intro: '', note: 'Vielen Dank für deinen Auftrag.',
});

const behoerde = { id: 'k1', name: 'Stadtverwaltung Musterstadt', street: 'Rathausplatz 1', zip: '12345', city: 'Musterstadt', country: 'DE', email: 'rechnungseingang@musterstadt.example', vatId: '', reference: '04011000-12345-03', isPublic: true };
const firma = { id: 'k2', name: 'Beispiel Handel KG', street: 'Hafenstraße 7', zip: '20457', city: 'Hamburg', country: 'DE', email: 'buchhaltung@beispiel-handel.example', vatId: 'DE987654328', reference: 'B-2026-118', isPublic: false };
const context = { today: '2026-12-01' };

// 1) XRechnung CII
const s1 = settings();
const inv1 = invoice(behoerde, 'RE-2026-0042');
const cii = toCII(inv1, s1, { profile: 'xrechnung', context });
writeFileSync(new URL('muster-xrechnung-cii.xml', outDir), cii);

// 2) XRechnung UBL mit gleichem Inhalt
const m = parseCII(parseXmlMini(cii));
writeFileSync(new URL('muster-xrechnung-ubl.xml', outDir), toUBL(m));

// 3) ZUGFeRD-PDF (Profil EN 16931) wie aus der App
const s3 = settings();
const inv3 = invoice(firma, 'RE-2026-0043');
const xml3 = toCII(inv3, s3, { profile: 'en16931', context });
const fonts = Object.fromEntries([['regular', 400], ['semibold', 600], ['bold', 700]].map(([k, w]) => [k, readFileSync(new URL(`../app/fonts/inter-pdf-${w}.ttf`, import.meta.url))]));
const view = buildInvoiceView(inv3, s3, invoiceTotals(inv3, s3), { color: '#0F6E63', head: 'filled' });
const pdf = await createInvoicePdf(view, { fonts, date: new Date('2026-12-01T10:00:00Z'), iccProfile: readFileSync(new URL('../app/assets/sRGB.icc', import.meta.url)), einvoice: { xml: xml3, conformance: 'EN 16931' } });
writeFileSync(new URL('muster-zugferd.pdf', outDir), pdf);
console.log('Beispiele geschrieben:', outDir.pathname);

// ---------- Modell → UBL 2.1 (nur die Felder, die die Beispiele brauchen) ----------
function toUBL(inv) {
  const e = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const el = (tag, v, attrs = '') => (v === '' || v === null || v === undefined ? '' : `<${tag}${attrs}>${e(v)}</${tag}>`);
  const amt = (tag, a) => (a ? `<${tag} currencyID="${inv.currency}">${a.raw}</${tag}>` : '');
  const addr = (a) => `<cac:PostalAddress>${el('cbc:StreetName', a.line1)}${el('cbc:CityName', a.city)}${el('cbc:PostalZone', a.zip)}<cac:Country>${el('cbc:IdentificationCode', a.country)}</cac:Country></cac:PostalAddress>`;
  const party = (p, seller) => '<cac:Party>'
    + (p.endpoint.id ? `<cbc:EndpointID schemeID="${e(p.endpoint.scheme || 'EM')}">${e(p.endpoint.id)}</cbc:EndpointID>` : '')
    + p.ids.map((x) => `<cac:PartyIdentification><cbc:ID>${e(x.id)}</cbc:ID></cac:PartyIdentification>`).join('')
    + addr(p.address)
    + (p.vatId ? `<cac:PartyTaxScheme><cbc:CompanyID>${e(p.vatId)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : '')
    + (seller && p.taxNumber ? `<cac:PartyTaxScheme><cbc:CompanyID>${e(p.taxNumber)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : '')
    + `<cac:PartyLegalEntity>${el('cbc:RegistrationName', p.name)}${el('cbc:CompanyID', p.legalId)}${el('cbc:CompanyLegalForm', p.legalInfo)}</cac:PartyLegalEntity>`
    + (p.contact.name || p.contact.phone || p.contact.email ? `<cac:Contact>${el('cbc:Name', p.contact.name)}${el('cbc:Telephone', p.contact.phone)}${el('cbc:ElectronicMail', p.contact.email)}</cac:Contact>` : '')
    + '</cac:Party>';
  const taxCat = (tag, cat, rate) => `<cac:${tag}><cbc:ID>${cat}</cbc:ID>${rate ? `<cbc:Percent>${rate.raw}</cbc:Percent>` : ''}<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:${tag}>`;
  const lines = inv.lines.map((l) => '<cac:InvoiceLine>'
    + `<cbc:ID>${e(l.id)}</cbc:ID><cbc:InvoicedQuantity unitCode="${e(l.unit)}">${l.quantity.raw}</cbc:InvoicedQuantity>${amt('cbc:LineExtensionAmount', l.net)}`
    + l.allowances.map((a) => `<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator>${el('cbc:AllowanceChargeReason', a.reason)}${amt('cbc:Amount', a.amount)}</cac:AllowanceCharge>`).join('')
    + `<cac:Item>${el('cbc:Description', l.item.description)}${el('cbc:Name', l.item.name)}${taxCat('ClassifiedTaxCategory', l.vat.category, l.vat.rate)}</cac:Item>`
    + `<cac:Price>${amt('cbc:PriceAmount', l.price.net)}</cac:Price></cac:InvoiceLine>`).join('\n');
  const pm = inv.payment.means.map((x) => `<cac:PaymentMeans><cbc:PaymentMeansCode>${e(x.code)}</cbc:PaymentMeansCode>${el('cbc:PaymentID', inv.payment.remittance)}`
    + (x.account ? `<cac:PayeeFinancialAccount>${el('cbc:ID', x.account.iban)}${el('cbc:Name', x.account.name)}</cac:PayeeFinancialAccount>` : '') + '</cac:PaymentMeans>').join('');
  const t = inv.totals;
  return `<?xml version="1.0" encoding="UTF-8"?>
<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
<cbc:CustomizationID>${e(inv.customizationId)}</cbc:CustomizationID>
<cbc:ProfileID>${e(inv.businessProcess)}</cbc:ProfileID>
<cbc:ID>${e(inv.number)}</cbc:ID>
<cbc:IssueDate>${inv.issueDate}</cbc:IssueDate>
${el('cbc:DueDate', inv.dueDate)}
<cbc:InvoiceTypeCode>${inv.typeCode}</cbc:InvoiceTypeCode>
${inv.notes.map((n) => el('cbc:Note', n.text)).join('')}
<cbc:DocumentCurrencyCode>${inv.currency}</cbc:DocumentCurrencyCode>
${el('cbc:BuyerReference', inv.buyerReference)}
${inv.period.start ? `<cac:InvoicePeriod><cbc:StartDate>${inv.period.start}</cbc:StartDate><cbc:EndDate>${inv.period.end}</cbc:EndDate></cac:InvoicePeriod>` : ''}
<cac:AccountingSupplierParty>${party(inv.seller, true)}</cac:AccountingSupplierParty>
<cac:AccountingCustomerParty>${party(inv.buyer, false)}</cac:AccountingCustomerParty>
${inv.delivery.date ? `<cac:Delivery><cbc:ActualDeliveryDate>${inv.delivery.date}</cbc:ActualDeliveryDate></cac:Delivery>` : ''}
${pm}
${inv.paymentTerms ? `<cac:PaymentTerms><cbc:Note>${e(inv.paymentTerms)}\n</cbc:Note></cac:PaymentTerms>` : ''}
<cac:TaxTotal>${amt('cbc:TaxAmount', t.vat)}${inv.vat.map((v) => `<cac:TaxSubtotal>${amt('cbc:TaxableAmount', v.base)}${amt('cbc:TaxAmount', v.amount)}${taxCat('TaxCategory', v.category, v.rate)}</cac:TaxSubtotal>`).join('')}</cac:TaxTotal>
<cac:LegalMonetaryTotal>${amt('cbc:LineExtensionAmount', t.lineNet)}${amt('cbc:TaxExclusiveAmount', t.net)}${amt('cbc:TaxInclusiveAmount', t.gross)}${amt('cbc:AllowanceTotalAmount', t.allowances)}${amt('cbc:ChargeTotalAmount', t.charges)}${amt('cbc:PrepaidAmount', t.prepaid)}${amt('cbc:PayableRoundingAmount', t.rounding)}${amt('cbc:PayableAmount', t.payable)}</cac:LegalMonetaryTotal>
${lines}
</ubl:Invoice>
`.replace(/\n{2,}/g, '\n');
}

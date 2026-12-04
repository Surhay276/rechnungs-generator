// E-Rechnungs-Leser: UBL 2.1 Invoice und CreditNote (XRechnung UBL, Peppol) in das gemeinsame Modell übertragen.
import { all, one, text, attr, kids } from './xml.js?v=1';
import { emptyInvoice, emptyLine, emptyParty, amount, isoDate, allowanceCharge, detectProfile } from './model.js?v=1';

function address(el) {
  if (!el) return null;
  return {
    line1: text(el, 'StreetName'),
    line2: text(el, 'AdditionalStreetName'),
    line3: text(el, 'AddressLine/Line'),
    city: text(el, 'CityName'),
    zip: text(el, 'PostalZone'),
    subdivision: text(el, 'CountrySubentity'),
    country: text(el, 'Country/IdentificationCode').toUpperCase(),
  };
}

function party(el, { nameFromLegal = true } = {}) {
  const p = emptyParty();
  if (!el) return p;
  const legalName = text(el, 'PartyLegalEntity/RegistrationName');
  const tradeName = text(el, 'PartyName/Name');
  p.name = nameFromLegal ? (legalName || tradeName) : (tradeName || legalName);
  p.tradingName = nameFromLegal && legalName && tradeName !== legalName ? tradeName : '';
  p.legalId = text(el, 'PartyLegalEntity/CompanyID');
  p.legalInfo = text(el, 'PartyLegalEntity/CompanyLegalForm');
  p.ids = all(el, 'PartyIdentification/ID').map((n) => ({ id: String(n.textContent).trim(), scheme: n.getAttribute('schemeID') || '' })).filter((x) => x.id);
  for (const ts of kids(el, 'PartyTaxScheme')) {
    const scheme = text(ts, 'TaxScheme/ID').toUpperCase();
    const v = text(ts, 'CompanyID');
    if (scheme === 'VAT' && !p.vatId) p.vatId = v;
    else if (scheme !== 'VAT' && !p.taxNumber) p.taxNumber = v;
  }
  const ep = one(el, 'EndpointID');
  if (ep) p.endpoint = { id: String(ep.textContent).trim(), scheme: ep.getAttribute('schemeID') || '' };
  const addr = address(one(el, 'PostalAddress'));
  if (addr) p.address = addr;
  const c = one(el, 'Contact');
  if (c) p.contact = { name: text(c, 'Name'), phone: text(c, 'Telephone'), email: text(c, 'ElectronicMail') };
  return p;
}

function allowanceChargesOf(el) {
  const out = { allowances: [], charges: [] };
  for (const ac of kids(el, 'AllowanceCharge')) {
    const item = allowanceCharge({
      amountRaw: text(ac, 'Amount'),
      baseRaw: text(ac, 'BaseAmount'),
      percentRaw: text(ac, 'MultiplierFactorNumeric'),
      category: text(ac, 'TaxCategory/ID'),
      rateRaw: text(ac, 'TaxCategory/Percent'),
      reason: text(ac, 'AllowanceChargeReason'),
      reasonCode: text(ac, 'AllowanceChargeReasonCode'),
    });
    (text(ac, 'ChargeIndicator').toLowerCase() === 'true' ? out.charges : out.allowances).push(item);
  }
  return out;
}

function line(el, credit) {
  const l = emptyLine();
  l.id = text(el, 'ID');
  l.note = kids(el, 'Note').map((n) => String(n.textContent).trim()).join('\n');
  const qty = one(el, credit ? 'CreditedQuantity' : 'InvoicedQuantity');
  l.quantity = amount(qty?.textContent);
  l.unit = qty?.getAttribute('unitCode') || '';
  l.net = amount(text(el, 'LineExtensionAmount'));
  l.accountingRef = text(el, 'AccountingCost');
  l.period = { start: isoDate(text(el, 'InvoicePeriod/StartDate')), end: isoDate(text(el, 'InvoicePeriod/EndDate')) };
  l.orderLineRef = text(el, 'OrderLineReference/LineID');
  l.objectId = text(el, 'DocumentReference/ID');
  Object.assign(l, allowanceChargesOf(el));
  const item = one(el, 'Item');
  l.item.name = text(item, 'Name');
  l.item.description = text(item, 'Description');
  l.item.buyerId = text(item, 'BuyersItemIdentification/ID');
  l.item.sellerId = text(item, 'SellersItemIdentification/ID');
  l.item.standardId = text(item, 'StandardItemIdentification/ID');
  l.item.origin = text(item, 'OriginCountry/IdentificationCode');
  l.item.classification = all(item, 'CommodityClassification/ItemClassificationCode').map((n) => String(n.textContent).trim());
  l.item.attributes = all(item, 'AdditionalItemProperty').map((p) => ({ name: text(p, 'Name'), value: text(p, 'Value') }));
  l.vat.category = text(item, 'ClassifiedTaxCategory/ID');
  l.vat.rate = amount(text(item, 'ClassifiedTaxCategory/Percent'));
  const price = one(el, 'Price');
  l.price.net = amount(text(price, 'PriceAmount'));
  l.price.baseQty = amount(text(price, 'BaseQuantity'));
  l.price.baseUnit = attr(price, 'BaseQuantity', 'unitCode');
  l.price.discount = amount(text(price, 'AllowanceCharge/Amount'));
  l.price.gross = amount(text(price, 'AllowanceCharge/BaseAmount'));
  return l;
}

/** Wandelt das Wurzelelement einer UBL-Rechnung oder -Gutschrift in das Modell. */
export function parseUBL(root) {
  const inv = emptyInvoice();
  const credit = root.localName === 'CreditNote';
  inv.syntax = 'UBL';
  inv.docKind = credit ? 'CreditNote' : 'Invoice';
  inv.customizationId = text(root, 'CustomizationID');
  inv.businessProcess = text(root, 'ProfileID');
  inv.profile = detectProfile(inv.customizationId, 'UBL');
  inv.number = text(root, 'ID');
  inv.issueDate = isoDate(text(root, 'IssueDate'));
  inv.dueDate = isoDate(text(root, 'DueDate')) || isoDate(text(root, 'PaymentMeans/PaymentDueDate'));
  inv.typeCode = text(root, credit ? 'CreditNoteTypeCode' : 'InvoiceTypeCode');
  inv.notes = kids(root, 'Note').map((n) => {
    const t = String(n.textContent).trim();
    const m = /^#([A-Z]{3})#([\s\S]*)$/.exec(t);
    return m ? { subject: m[1], text: m[2].trim() } : { subject: '', text: t };
  }).filter((n) => n.text);
  inv.taxPointDate = isoDate(text(root, 'TaxPointDate'));
  inv.currency = text(root, 'DocumentCurrencyCode');
  inv.taxCurrency = text(root, 'TaxCurrencyCode');
  inv.buyerAccountingRef = text(root, 'AccountingCost');
  inv.buyerReference = text(root, 'BuyerReference');
  inv.period = { start: isoDate(text(root, 'InvoicePeriod/StartDate')), end: isoDate(text(root, 'InvoicePeriod/EndDate')) };
  inv.orderRef = text(root, 'OrderReference/ID');
  inv.salesOrderRef = text(root, 'OrderReference/SalesOrderID');
  inv.precedingInvoices = all(root, 'BillingReference/InvoiceDocumentReference').map((r) => ({ id: text(r, 'ID'), date: isoDate(text(r, 'IssueDate')) })).filter((r) => r.id);
  inv.despatchAdviceRef = text(root, 'DespatchDocumentReference/ID');
  inv.receivingAdviceRef = text(root, 'ReceiptDocumentReference/ID');
  inv.tenderRef = text(root, 'OriginatorDocumentReference/ID');
  inv.contractRef = text(root, 'ContractDocumentReference/ID');
  inv.projectRef = text(root, 'ProjectReference/ID');
  for (const ref of kids(root, 'AdditionalDocumentReference')) {
    const id = text(ref, 'ID');
    if (text(ref, 'DocumentTypeCode') === '130') { inv.invoicedObject = id; continue; }
    const bin = one(ref, 'Attachment/EmbeddedDocumentBinaryObject');
    inv.attachments.push({
      id,
      description: text(ref, 'DocumentDescription'),
      uri: text(ref, 'Attachment/ExternalReference/URI'),
      data: bin ? { base64: String(bin.textContent || '').replace(/\s+/g, ''), mime: bin.getAttribute('mimeCode') || '', filename: bin.getAttribute('filename') || '' } : null,
    });
  }

  const sellerParty = one(root, 'AccountingSupplierParty/Party');
  inv.seller = party(sellerParty);
  inv.buyer = party(one(root, 'AccountingCustomerParty/Party'));
  // BT-90 Gläubiger-ID steht in UBL als PartyIdentification mit schemeID „SEPA“ beim Verkäufer oder Zahlungsempfänger.
  const payeeEl = one(root, 'PayeeParty');
  if (payeeEl) inv.payee = party(payeeEl, { nameFromLegal: false });
  for (const p of [inv.seller, inv.payee].filter(Boolean)) {
    const sepa = p.ids.find((x) => x.scheme.toUpperCase() === 'SEPA');
    if (sepa) { inv.payment.creditorId = sepa.id; p.ids = p.ids.filter((x) => x !== sepa); }
  }
  const rep = one(root, 'TaxRepresentativeParty');
  if (rep) inv.taxRep = party(rep, { nameFromLegal: false });

  const del = one(root, 'Delivery');
  if (del) {
    inv.delivery.date = isoDate(text(del, 'ActualDeliveryDate'));
    inv.delivery.locationId = text(del, 'DeliveryLocation/ID');
    inv.delivery.address = address(one(del, 'DeliveryLocation/Address'));
    inv.delivery.name = text(del, 'DeliveryParty/PartyName/Name');
  }

  for (const pm of kids(root, 'PaymentMeans')) {
    const acct = one(pm, 'PayeeFinancialAccount');
    const card = one(pm, 'CardAccount');
    if (!inv.payment.remittance) inv.payment.remittance = text(pm, 'PaymentID');
    if (!inv.payment.mandateId) inv.payment.mandateId = text(pm, 'PaymentMandate/ID');
    inv.payment.means.push({
      code: text(pm, 'PaymentMeansCode'),
      text: attr(pm, 'PaymentMeansCode', 'name'),
      account: acct ? { iban: text(acct, 'ID'), name: text(acct, 'Name'), bic: text(acct, 'FinancialInstitutionBranch/ID') } : null,
      card: card ? { pan: text(card, 'PrimaryAccountNumberID'), holder: text(card, 'HolderName') } : null,
      debitAccount: text(pm, 'PaymentMandate/PayerFinancialAccount/ID'),
    });
  }
  inv.paymentTerms = all(root, 'PaymentTerms/Note').map((n) => String(n.textContent).trim()).filter(Boolean).join('\n');
  Object.assign(inv, allowanceChargesOf(root));

  for (const tt of kids(root, 'TaxTotal')) {
    const taxAmt = one(tt, 'TaxAmount');
    const cur = taxAmt?.getAttribute('currencyID') || '';
    const a = amount(taxAmt?.textContent);
    if (!cur || cur === inv.currency) {
      if (!inv.totals.vat) inv.totals.vat = a;
      for (const st of kids(tt, 'TaxSubtotal')) {
        inv.vat.push({
          base: amount(text(st, 'TaxableAmount')),
          amount: amount(text(st, 'TaxAmount')),
          category: text(st, 'TaxCategory/ID'),
          rate: amount(text(st, 'TaxCategory/Percent')),
          exemptionReason: text(st, 'TaxCategory/TaxExemptionReason'),
          exemptionCode: text(st, 'TaxCategory/TaxExemptionReasonCode'),
        });
      }
    } else {
      inv.totals.vatTaxCurrency = a;
    }
  }
  const m = one(root, 'LegalMonetaryTotal');
  const t = inv.totals;
  t.lineNet = amount(text(m, 'LineExtensionAmount'));
  t.net = amount(text(m, 'TaxExclusiveAmount'));
  t.gross = amount(text(m, 'TaxInclusiveAmount'));
  t.allowances = amount(text(m, 'AllowanceTotalAmount'));
  t.charges = amount(text(m, 'ChargeTotalAmount'));
  t.prepaid = amount(text(m, 'PrepaidAmount'));
  t.rounding = amount(text(m, 'PayableRoundingAmount'));
  t.payable = amount(text(m, 'PayableAmount'));

  inv.lines = kids(root, credit ? 'CreditNoteLine' : 'InvoiceLine').map((el) => line(el, credit));
  return inv;
}

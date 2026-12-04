// E-Rechnungs-Leser: UN/CEFACT CII (CrossIndustryInvoice D16B, XRechnung CII, ZUGFeRD 2.x/Factur-X)
// sowie das ältere ZUGFeRD 1.0 (CrossIndustryDocument) in das gemeinsame Modell übertragen.
import { all, one, text, attr, kids } from './xml.js?v=1';
import { emptyInvoice, emptyLine, emptyParty, amount, isoDate, allowanceCharge, detectProfile } from './model.js?v=1';

// Namen, die sich zwischen CII D16B (ZUGFeRD 2) und ZUGFeRD 1.0 unterscheiden, als Alternativen.
const P = {
  context: 'ExchangedDocumentContext|SpecifiedExchangedDocumentContext',
  doc: 'ExchangedDocument|HeaderExchangedDocument',
  tx: 'SupplyChainTradeTransaction|SpecifiedSupplyChainTradeTransaction',
  agreement: 'ApplicableHeaderTradeAgreement|ApplicableSupplyChainTradeAgreement',
  delivery: 'ApplicableHeaderTradeDelivery|ApplicableSupplyChainTradeDelivery',
  settlement: 'ApplicableHeaderTradeSettlement|ApplicableSupplyChainTradeSettlement',
  lineAgreement: 'SpecifiedLineTradeAgreement|SpecifiedSupplyChainTradeAgreement',
  lineDelivery: 'SpecifiedLineTradeDelivery|SpecifiedSupplyChainTradeDelivery',
  lineSettlement: 'SpecifiedLineTradeSettlement|SpecifiedSupplyChainTradeSettlement',
  lineSum: 'SpecifiedTradeSettlementLineMonetarySummation|SpecifiedTradeSettlementMonetarySummation',
  headerSum: 'SpecifiedTradeSettlementHeaderMonetarySummation|SpecifiedTradeSettlementMonetarySummation',
  rate: 'RateApplicablePercent|ApplicablePercent',
  date: 'DateTimeString|DateString',
};

const dateOf = (el, path) => isoDate(text(el, `${path}/${P.date}`));

function address(el) {
  if (!el) return null;
  return {
    line1: text(el, 'LineOne'),
    line2: text(el, 'LineTwo'),
    line3: text(el, 'LineThree'),
    city: text(el, 'CityName'),
    zip: text(el, 'PostcodeCode'),
    subdivision: text(el, 'CountrySubDivisionName'),
    country: text(el, 'CountryID').toUpperCase(),
  };
}

function party(el) {
  const p = emptyParty();
  if (!el) return p;
  p.name = text(el, 'Name');
  p.tradingName = text(el, 'SpecifiedLegalOrganization/TradingBusinessName');
  p.legalInfo = text(el, 'Description');
  p.legalId = text(el, 'SpecifiedLegalOrganization/ID');
  p.ids = [
    ...kids(el, 'ID').map((n) => ({ id: String(n.textContent).trim(), scheme: n.getAttribute('schemeID') || '' })),
    ...kids(el, 'GlobalID').map((n) => ({ id: String(n.textContent).trim(), scheme: n.getAttribute('schemeID') || '' })),
  ].filter((x) => x.id);
  for (const reg of all(el, 'SpecifiedTaxRegistration/ID')) {
    const scheme = (reg.getAttribute('schemeID') || '').toUpperCase();
    const v = String(reg.textContent).trim();
    if (scheme === 'VA' && !p.vatId) p.vatId = v;
    else if (scheme === 'FC' && !p.taxNumber) p.taxNumber = v;
  }
  const ep = one(el, 'URIUniversalCommunication/URIID');
  if (ep) p.endpoint = { id: String(ep.textContent).trim(), scheme: ep.getAttribute('schemeID') || '' };
  const addr = address(one(el, 'PostalTradeAddress'));
  if (addr) p.address = addr;
  const c = one(el, 'DefinedTradeContact');
  if (c) {
    p.contact = {
      name: text(c, 'PersonName') || text(c, 'DepartmentName'),
      phone: text(c, 'TelephoneUniversalCommunication/CompleteNumber'),
      email: text(c, 'EmailURIUniversalCommunication/URIID'),
    };
  }
  return p;
}

function allowanceChargesOf(el) {
  const out = { allowances: [], charges: [] };
  for (const ac of kids(el, 'SpecifiedTradeAllowanceCharge')) {
    const ind = text(ac, 'ChargeIndicator/Indicator').toLowerCase();
    const item = allowanceCharge({
      amountRaw: text(ac, 'ActualAmount'),
      baseRaw: text(ac, 'BasisAmount'),
      percentRaw: text(ac, 'CalculationPercent'),
      category: text(ac, 'CategoryTradeTax/CategoryCode'),
      rateRaw: text(ac, `CategoryTradeTax/${P.rate}`),
      reason: text(ac, 'Reason'),
      reasonCode: text(ac, 'ReasonCode'),
    });
    (ind === 'true' ? out.charges : out.allowances).push(item);
  }
  return out;
}

function line(el) {
  const l = emptyLine();
  l.id = text(el, 'AssociatedDocumentLineDocument/LineID');
  l.note = all(el, 'AssociatedDocumentLineDocument/IncludedNote/Content').map((n) => String(n.textContent).trim()).join('\n');
  const prod = one(el, 'SpecifiedTradeProduct');
  l.item.name = text(prod, 'Name');
  l.item.description = text(prod, 'Description');
  l.item.sellerId = text(prod, 'SellerAssignedID');
  l.item.buyerId = text(prod, 'BuyerAssignedID');
  l.item.standardId = text(prod, 'GlobalID');
  l.item.classification = all(prod, 'DesignatedProductClassification/ClassCode').map((n) => String(n.textContent).trim());
  l.item.origin = text(prod, 'OriginTradeCountry/ID');
  l.item.attributes = all(prod, 'ApplicableProductCharacteristic').map((c) => ({ name: text(c, 'Description'), value: text(c, 'Value') }));
  const agr = one(el, P.lineAgreement);
  l.orderLineRef = text(agr, 'BuyerOrderReferencedDocument/LineID');
  l.price.gross = amount(text(agr, 'GrossPriceProductTradePrice/ChargeAmount'));
  l.price.discount = amount(text(agr, 'GrossPriceProductTradePrice/AppliedTradeAllowanceCharge/ActualAmount'));
  l.price.net = amount(text(agr, 'NetPriceProductTradePrice/ChargeAmount'));
  l.price.baseQty = amount(text(agr, 'NetPriceProductTradePrice/BasisQuantity') || text(agr, 'GrossPriceProductTradePrice/BasisQuantity'));
  l.price.baseUnit = attr(agr, 'NetPriceProductTradePrice/BasisQuantity', 'unitCode');
  const del = one(el, P.lineDelivery);
  l.quantity = amount(text(del, 'BilledQuantity'));
  l.unit = attr(del, 'BilledQuantity', 'unitCode');
  const set = one(el, P.lineSettlement);
  l.vat.category = text(set, 'ApplicableTradeTax/CategoryCode');
  l.vat.rate = amount(text(set, `ApplicableTradeTax/${P.rate}`));
  l.period = { start: dateOf(set, 'BillingSpecifiedPeriod/StartDateTime'), end: dateOf(set, 'BillingSpecifiedPeriod/EndDateTime') };
  Object.assign(l, allowanceChargesOf(set));
  l.net = amount(text(set, `${P.lineSum}/LineTotalAmount`));
  l.accountingRef = text(set, 'ReceivableSpecifiedTradeAccountingAccount/ID');
  for (const ref of all(set, 'AdditionalReferencedDocument')) {
    if (text(ref, 'TypeCode') === '130') l.objectId = text(ref, 'IssuerAssignedID');
  }
  return l;
}

/** Wandelt das Wurzelelement einer CII- oder ZUGFeRD-1-Rechnung in das Modell. */
export function parseCII(root) {
  const inv = emptyInvoice();
  const zf1 = root.localName === 'CrossIndustryDocument';
  inv.syntax = zf1 ? 'ZF1' : 'CII';
  const ctx = one(root, P.context);
  inv.customizationId = text(ctx, 'GuidelineSpecifiedDocumentContextParameter/ID');
  inv.businessProcess = text(ctx, 'BusinessProcessSpecifiedDocumentContextParameter/ID');
  inv.profile = detectProfile(inv.customizationId, inv.syntax);

  const doc = one(root, P.doc);
  inv.number = text(doc, 'ID');
  inv.typeCode = text(doc, 'TypeCode');
  inv.issueDate = dateOf(doc, 'IssueDateTime');
  inv.notes = all(doc, 'IncludedNote').map((n) => ({ subject: text(n, 'SubjectCode'), text: text(n, 'Content') })).filter((n) => n.text);
  if (['381', '261', '396', '532'].includes(inv.typeCode)) inv.docKind = 'CreditNote';

  const tx = one(root, P.tx);
  inv.lines = kids(tx, 'IncludedSupplyChainTradeLineItem').map(line);

  const agr = one(tx, P.agreement);
  inv.buyerReference = text(agr, 'BuyerReference');
  inv.seller = party(one(agr, 'SellerTradeParty'));
  inv.buyer = party(one(agr, 'BuyerTradeParty'));
  const rep = one(agr, 'SellerTaxRepresentativeTradeParty');
  if (rep) inv.taxRep = party(rep);
  inv.salesOrderRef = text(agr, 'SellerOrderReferencedDocument/IssuerAssignedID');
  inv.orderRef = text(agr, 'BuyerOrderReferencedDocument/IssuerAssignedID') || text(agr, 'BuyerOrderReferencedDocument/ID');
  inv.contractRef = text(agr, 'ContractReferencedDocument/IssuerAssignedID') || text(agr, 'ContractReferencedDocument/ID');
  inv.projectRef = text(agr, 'SpecifiedProcuringProject/ID');
  for (const ref of all(agr, 'AdditionalReferencedDocument')) {
    const type = text(ref, 'TypeCode');
    const id = text(ref, 'IssuerAssignedID');
    if (type === '50') { inv.tenderRef = id; continue; }
    if (type === '130') { inv.invoicedObject = id; continue; }
    const bin = one(ref, 'AttachmentBinaryObject');
    inv.attachments.push({
      id,
      description: text(ref, 'Name'),
      uri: text(ref, 'URIID'),
      data: bin ? { base64: String(bin.textContent || '').replace(/\s+/g, ''), mime: bin.getAttribute('mimeCode') || '', filename: bin.getAttribute('filename') || '' } : null,
    });
  }

  const del = one(tx, P.delivery);
  const ship = one(del, 'ShipToTradeParty');
  if (ship) {
    inv.delivery.name = text(ship, 'Name');
    inv.delivery.locationId = text(ship, 'ID') || text(ship, 'GlobalID');
    inv.delivery.address = address(one(ship, 'PostalTradeAddress'));
  }
  inv.delivery.date = dateOf(del, 'ActualDeliverySupplyChainEvent/OccurrenceDateTime');
  inv.despatchAdviceRef = text(del, 'DespatchAdviceReferencedDocument/IssuerAssignedID');
  inv.receivingAdviceRef = text(del, 'ReceivingAdviceReferencedDocument/IssuerAssignedID');

  const set = one(tx, P.settlement);
  inv.payment.creditorId = text(set, 'CreditorReferenceID');
  inv.payment.remittance = text(set, 'PaymentReference');
  inv.taxCurrency = text(set, 'TaxCurrencyCode');
  inv.currency = text(set, 'InvoiceCurrencyCode');
  const payee = one(set, 'PayeeTradeParty');
  if (payee) inv.payee = party(payee);
  for (const pm of kids(set, 'SpecifiedTradeSettlementPaymentMeans')) {
    const acct = one(pm, 'PayeePartyCreditorFinancialAccount');
    const card = one(pm, 'ApplicableTradeSettlementFinancialCard');
    inv.payment.means.push({
      code: text(pm, 'TypeCode'),
      text: text(pm, 'Information'),
      account: acct ? {
        iban: text(acct, 'IBANID') || text(acct, 'ProprietaryID'),
        name: text(acct, 'AccountName'),
        bic: text(pm, 'PayeeSpecifiedCreditorFinancialInstitution/BICID'),
      } : null,
      card: card ? { pan: text(card, 'ID'), holder: text(card, 'CardholderName') } : null,
      debitAccount: text(pm, 'PayerPartyDebtorFinancialAccount/IBANID'),
    });
  }
  for (const t of kids(set, 'ApplicableTradeTax')) {
    inv.vat.push({
      base: amount(text(t, 'BasisAmount')),
      amount: amount(text(t, 'CalculatedAmount')),
      category: text(t, 'CategoryCode'),
      rate: amount(text(t, P.rate)),
      exemptionReason: text(t, 'ExemptionReason'),
      exemptionCode: text(t, 'ExemptionReasonCode'),
    });
    if (!inv.taxPointDate) inv.taxPointDate = dateOf(t, 'TaxPointDate');
  }
  inv.period = { start: dateOf(set, 'BillingSpecifiedPeriod/StartDateTime'), end: dateOf(set, 'BillingSpecifiedPeriod/EndDateTime') };
  Object.assign(inv, allowanceChargesOf(set));
  const terms = kids(set, 'SpecifiedTradePaymentTerms');
  inv.paymentTerms = terms.map((t) => text(t, 'Description')).filter(Boolean).join('\n');
  inv.dueDate = terms.map((t) => dateOf(t, 'DueDateDateTime')).find(Boolean) || '';
  inv.payment.mandateId = terms.map((t) => text(t, 'DirectDebitMandateID')).find(Boolean) || '';

  const sum = one(set, P.headerSum);
  const tt = inv.totals;
  tt.lineNet = amount(text(sum, 'LineTotalAmount'));
  tt.charges = amount(text(sum, 'ChargeTotalAmount'));
  tt.allowances = amount(text(sum, 'AllowanceTotalAmount'));
  tt.net = amount(text(sum, 'TaxBasisTotalAmount'));
  for (const n of kids(sum, 'TaxTotalAmount')) {
    const cur = n.getAttribute('currencyID') || '';
    const a = amount(n.textContent);
    if (!cur || cur === inv.currency) { if (!tt.vat) tt.vat = a; } else tt.vatTaxCurrency = a;
  }
  tt.rounding = amount(text(sum, 'RoundingAmount'));
  tt.gross = amount(text(sum, 'GrandTotalAmount'));
  tt.prepaid = amount(text(sum, 'TotalPrepaidAmount'));
  tt.payable = amount(text(sum, 'DuePayableAmount'));
  inv.precedingInvoices = all(set, 'InvoiceReferencedDocument').map((r) => ({ id: text(r, 'IssuerAssignedID'), date: dateOf(r, 'FormattedIssueDateTime') })).filter((r) => r.id);
  inv.buyerAccountingRef = text(set, 'ReceivableSpecifiedTradeAccountingAccount/ID');
  return inv;
}

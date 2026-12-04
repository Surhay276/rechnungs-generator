// E-Rechnungs-Leser: gemeinsames Datenmodell nach EN 16931 (BT-/BG-Nummern) und Hilfsfunktionen.

/** Betrag aus XML: Text bleibt erhalten (für die Prüfung der Nachkommastellen), dazu die Zahl. */
export function amount(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const n = /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  return { raw: s, value: n };
}

/** Zahl eines Betrags oder null. */
export const num = (a) => (a && Number.isFinite(a.value) ? a.value : null);

/** Anzahl Nachkommastellen eines Betrags-Textes. */
export function decimals(a) {
  if (!a) return 0;
  const m = /\.(\d+)$/.exec(a.raw);
  return m ? m[1].length : 0;
}

/** Auf 2 Stellen kaufmännisch runden (auch für negative Werte symmetrisch). */
export function round2(x) {
  const s = Math.sign(x) || 1;
  return (s * Math.round(Math.abs(x) * 100 + 1e-7)) / 100;
}

/** Gleichheit mit Toleranz 0,01. */
export const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol + 1e-9;

/** Datum aus CII (Format 102: JJJJMMTT) oder UBL (JJJJ-MM-TT) als ISO-Text; ungültig → raw behalten. */
export function isoDate(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return s;
}

export const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** Leere Partei (Verkäufer, Käufer, Zahlungsempfänger, Steuervertreter). */
export function emptyParty() {
  return {
    name: '', tradingName: '', ids: [], legalId: '', vatId: '', taxNumber: '', legalInfo: '',
    endpoint: { id: '', scheme: '' },
    address: { line1: '', line2: '', line3: '', city: '', zip: '', subdivision: '', country: '' },
    contact: { name: '', phone: '', email: '' },
  };
}

/** Leeres Rechnungsmodell. Jede Eigenschaft trägt im Kommentar ihre BT-/BG-Nummer. */
export function emptyInvoice() {
  return {
    syntax: '', // 'UBL' | 'CII' | 'ZF1'
    docKind: 'Invoice', // 'Invoice' | 'CreditNote'
    customizationId: '', // BT-24
    businessProcess: '', // BT-23
    profile: null,
    number: '', // BT-1
    issueDate: '', // BT-2
    typeCode: '', // BT-3
    currency: '', // BT-5
    taxCurrency: '', // BT-6
    taxPointDate: '', // BT-7
    dueDate: '', // BT-9
    buyerReference: '', // BT-10 (Leitweg-ID)
    projectRef: '', // BT-11
    contractRef: '', // BT-12
    orderRef: '', // BT-13
    salesOrderRef: '', // BT-14
    receivingAdviceRef: '', // BT-15
    despatchAdviceRef: '', // BT-16
    tenderRef: '', // BT-17
    invoicedObject: '', // BT-18
    buyerAccountingRef: '', // BT-19
    paymentTerms: '', // BT-20
    notes: [], // BG-1: { subject BT-21, text BT-22 }
    precedingInvoices: [], // BG-3: { id BT-25, date BT-26 }
    seller: emptyParty(), // BG-4
    buyer: emptyParty(), // BG-7
    payee: null, // BG-10
    taxRep: null, // BG-11
    delivery: { name: '', locationId: '', date: '', address: null }, // BG-13 (BT-70, BT-71, BT-72, BG-15)
    period: { start: '', end: '' }, // BG-14 (BT-73, BT-74)
    payment: { means: [], remittance: '', creditorId: '', mandateId: '' }, // BG-16, BT-83, BT-90, BT-89
    allowances: [], // BG-20
    charges: [], // BG-21
    totals: {
      lineNet: null, // BT-106
      allowances: null, // BT-107
      charges: null, // BT-108
      net: null, // BT-109
      vat: null, // BT-110
      vatTaxCurrency: null, // BT-111
      gross: null, // BT-112
      prepaid: null, // BT-113
      rounding: null, // BT-114
      payable: null, // BT-115
    },
    vat: [], // BG-23: { base BT-116, amount BT-117, category BT-118, rate BT-119, exemptionReason BT-120, exemptionCode BT-121 }
    attachments: [], // BG-24: { id BT-122, description BT-123, uri BT-124, data BT-125 { base64, mime, filename } }
    lines: [], // BG-25
  };
}

/** Leere Position (BG-25). */
export function emptyLine() {
  return {
    id: '', // BT-126
    note: '', // BT-127
    objectId: '', // BT-128
    quantity: null, // BT-129
    unit: '', // BT-130
    net: null, // BT-131
    orderLineRef: '', // BT-132
    accountingRef: '', // BT-133
    period: { start: '', end: '' }, // BG-26
    allowances: [], // BG-27
    charges: [], // BG-28
    price: { net: null, discount: null, gross: null, baseQty: null, baseUnit: '' }, // BG-29 (BT-146..150)
    vat: { category: '', rate: null }, // BG-30 (BT-151, BT-152)
    item: { name: '', description: '', sellerId: '', buyerId: '', standardId: '', classification: [], origin: '', attributes: [] }, // BG-31
  };
}

/** Zu- oder Abschlag (Belegebene BG-20/21, Positionsebene BG-27/28). */
export function allowanceCharge({ amountRaw, baseRaw, percentRaw, category, rateRaw, reason, reasonCode }) {
  return {
    amount: amount(amountRaw),
    base: amount(baseRaw),
    percent: amount(percentRaw),
    category: category || '',
    rate: amount(rateRaw),
    reason: reason || '',
    reasonCode: reasonCode || '',
  };
}

/**
 * Profil erkennen über BT-24 (CII: GuidelineSpecifiedDocumentContextParameter, UBL: CustomizationID).
 * isEInvoice: false bei MINIMUM und BASIC WL (keine E-Rechnung nach § 14 UStG).
 */
export function detectProfile(id, syntax) {
  const s = String(id || '').trim();
  const low = s.toLowerCase();
  const xr = /xrechnung_(\d+(?:\.\d+)*)/.exec(low);
  if (syntax === 'ZF1') {
    const level = /:(basic|comfort|extended)$/.exec(low)?.[1];
    return { key: 'zf1', label: `ZUGFeRD 1.0${level ? ` ${level.toUpperCase()}` : ''}`, en16931: false, isEInvoice: true, legacy: true, xrechnung: null };
  }
  if (xr) {
    const ext = low.includes('extension');
    return { key: 'xrechnung', label: `XRechnung ${xr[1]}${ext ? ' (Extension)' : ''}`, en16931: true, isEInvoice: true, xrechnung: xr[1], extension: ext };
  }
  if (/minimum/.test(low)) return { key: 'minimum', label: 'MINIMUM', en16931: false, isEInvoice: false, xrechnung: null };
  if (/basicwl|basic-wl|basic_wl/.test(low)) return { key: 'basicwl', label: 'BASIC WL', en16931: false, isEInvoice: false, xrechnung: null };
  if (/:basic$|#.*:basic\b/.test(low)) return { key: 'basic', label: 'BASIC', en16931: true, isEInvoice: true, xrechnung: null };
  if (/extended/.test(low)) return { key: 'extended', label: 'EXTENDED', en16931: true, isEInvoice: true, xrechnung: null };
  if (/peppol\.eu:2017:poacc:billing:3\.0/.test(low)) return { key: 'peppol', label: 'Peppol BIS Billing 3.0', en16931: true, isEInvoice: true, xrechnung: null };
  if (/^urn:cen\.eu:en16931:2017/.test(low)) return { key: 'en16931', label: 'EN 16931', en16931: true, isEInvoice: true, xrechnung: null };
  if (!s) return { key: 'unknown', label: '', en16931: true, isEInvoice: true, xrechnung: null };
  return { key: 'other', label: s.length > 80 ? `${s.slice(0, 77)}…` : s, en16931: true, isEInvoice: true, xrechnung: null };
}

/** Leitweg-ID: Aufbau (Grob-, Feinadressierung, Prüfziffer) und Prüfziffer nach ISO 7064 Mod 97-10. */
export function checkLeitwegId(raw) {
  const s = String(raw || '').trim().toUpperCase();
  const m = /^(\d{2,12})(?:-([0-9A-Z]{1,30}))?-(\d{2})$/.exec(s);
  if (!m) return { looksLike: false, valid: false };
  const body = (m[1] + (m[2] || '') + m[3]).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rest = 0;
  for (const ch of body) rest = (rest * 10 + Number(ch)) % 97;
  return { looksLike: true, valid: rest === 1 };
}

/** IBAN-Prüfung (Aufbau und Prüfziffer Mod 97). */
export function checkIban(raw) {
  const s = String(raw || '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const moved = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rest = 0;
  for (const ch of moved) rest = (rest * 10 + Number(ch)) % 97;
  return rest === 1;
}

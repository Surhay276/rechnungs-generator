// E-Rechnungs-Leser: Codes in Klartext (DE/EN/TR). Unbekannte Codes zeigen wir unverändert.
// Quellen: UN/ECE Recommendation 20 (Einheiten), UNTDID 5305 (USt-Kategorien), UNTDID 4461 (Zahlungsarten),
// UNTDID 1001 (Rechnungsarten), UNTDID 5189/7161 (Gründe für Nachlässe/Zuschläge), UNTDID 4451 (Notiz-Themen).

const pick = (table, code, lang) => {
  const e = table[String(code || '').trim()];
  if (!e) return '';
  return e[lang] || e.en || e.de || '';
};

export const UNITS = {
  C62: { de: 'Stück', en: 'unit', tr: 'adet' },
  H87: { de: 'Stück', en: 'piece', tr: 'adet' },
  EA: { de: 'Stück', en: 'each', tr: 'adet' },
  XPP: { de: 'Stück', en: 'piece', tr: 'adet' },
  NAR: { de: 'Anzahl', en: 'number of articles', tr: 'adet' },
  SET: { de: 'Satz', en: 'set', tr: 'set' },
  PR: { de: 'Paar', en: 'pair', tr: 'çift' },
  LS: { de: 'pauschal', en: 'lump sum', tr: 'götürü' },
  E48: { de: 'Leistungseinheit', en: 'service unit', tr: 'hizmet birimi' },
  ZZ: { de: 'Einheit', en: 'unit', tr: 'birim' },
  P1: { de: 'Prozent', en: 'percent', tr: 'yüzde' },
  SEC: { de: 'Sekunde', en: 'second', tr: 'saniye' },
  MIN: { de: 'Minute', en: 'minute', tr: 'dakika' },
  HUR: { de: 'Stunde', en: 'hour', tr: 'saat' },
  DAY: { de: 'Tag', en: 'day', tr: 'gün' },
  WEE: { de: 'Woche', en: 'week', tr: 'hafta' },
  MON: { de: 'Monat', en: 'month', tr: 'ay' },
  QAN: { de: 'Quartal', en: 'quarter', tr: 'çeyrek' },
  ANN: { de: 'Jahr', en: 'year', tr: 'yıl' },
  GRM: { de: 'g', en: 'g', tr: 'g' },
  KGM: { de: 'kg', en: 'kg', tr: 'kg' },
  TNE: { de: 't', en: 't', tr: 't' },
  MMT: { de: 'mm', en: 'mm', tr: 'mm' },
  CMT: { de: 'cm', en: 'cm', tr: 'cm' },
  MTR: { de: 'm', en: 'm', tr: 'm' },
  KTM: { de: 'km', en: 'km', tr: 'km' },
  KMT: { de: 'km', en: 'km', tr: 'km' },
  MTK: { de: 'm²', en: 'm²', tr: 'm²' },
  MTQ: { de: 'm³', en: 'm³', tr: 'm³' },
  MLT: { de: 'ml', en: 'ml', tr: 'ml' },
  LTR: { de: 'l', en: 'l', tr: 'l' },
  KWH: { de: 'kWh', en: 'kWh', tr: 'kWh' },
  KWT: { de: 'kW', en: 'kW', tr: 'kW' },
  MWH: { de: 'MWh', en: 'MWh', tr: 'MWh' },
  XBX: { de: 'Karton', en: 'box', tr: 'kutu' },
  XPK: { de: 'Packung', en: 'package', tr: 'paket' },
  XPA: { de: 'Päckchen', en: 'packet', tr: 'paket' },
  XRO: { de: 'Rolle', en: 'roll', tr: 'rulo' },
  XBO: { de: 'Flasche', en: 'bottle', tr: 'şişe' },
  PK: { de: 'Packung', en: 'pack', tr: 'paket' },
  D64: { de: 'Block', en: 'block', tr: 'blok' },
  '4L': { de: 'Megabyte', en: 'megabyte', tr: 'megabayt' },
  E34: { de: 'Gigabyte', en: 'gigabyte', tr: 'gigabayt' },
  A9: { de: 'Rate', en: 'rate', tr: 'oran' },
};

export const VAT_CATEGORIES = {
  S: { de: 'Steuerpflichtig', en: 'Standard rate', tr: 'Standart oran' },
  Z: { de: 'Nullsatz (0 %)', en: 'Zero rated', tr: 'Sıfır oranlı' },
  E: { de: 'Steuerbefreit', en: 'Exempt from tax', tr: 'Vergiden muaf' },
  AE: { de: 'Steuerschuldnerschaft des Leistungsempfängers (Reverse Charge)', en: 'Reverse charge', tr: 'Ters ibraz (alıcı öder)' },
  K: { de: 'Innergemeinschaftliche Lieferung oder Leistung (EU)', en: 'Intra-community supply (EU)', tr: 'AB içi teslim' },
  G: { de: 'Ausfuhr außerhalb der EU', en: 'Export outside the EU', tr: 'AB dışına ihracat' },
  O: { de: 'Nicht steuerbar', en: 'Outside the scope of VAT', tr: 'KDV kapsamı dışında' },
  L: { de: 'IGIC (Kanarische Inseln)', en: 'IGIC (Canary Islands)', tr: 'IGIC (Kanarya Adaları)' },
  M: { de: 'IPSI (Ceuta und Melilla)', en: 'IPSI (Ceuta and Melilla)', tr: 'IPSI (Ceuta ve Melilla)' },
};

export const PAYMENT_MEANS = {
  1: { de: 'Nicht festgelegt', en: 'Not defined', tr: 'Belirtilmemiş' },
  10: { de: 'Bargeld', en: 'Cash', tr: 'Nakit' },
  20: { de: 'Scheck', en: 'Cheque', tr: 'Çek' },
  30: { de: 'Überweisung', en: 'Credit transfer', tr: 'Havale' },
  31: { de: 'Zahlung per Lastschrift (Debit Transfer)', en: 'Debit transfer', tr: 'Borç transferi' },
  42: { de: 'Zahlung auf Bankkonto', en: 'Payment to bank account', tr: 'Banka hesabına ödeme' },
  48: { de: 'Bankkarte', en: 'Bank card', tr: 'Banka kartı' },
  49: { de: 'Lastschrift', en: 'Direct debit', tr: 'Otomatik ödeme' },
  54: { de: 'Kreditkarte', en: 'Credit card', tr: 'Kredi kartı' },
  55: { de: 'Debitkarte', en: 'Debit card', tr: 'Banka kartı' },
  57: { de: 'Dauerauftrag', en: 'Standing agreement', tr: 'Düzenli ödeme talimatı' },
  58: { de: 'SEPA-Überweisung', en: 'SEPA credit transfer', tr: 'SEPA havalesi' },
  59: { de: 'SEPA-Lastschrift', en: 'SEPA direct debit', tr: 'SEPA otomatik ödeme' },
  68: { de: 'Online-Bezahldienst', en: 'Online payment service', tr: 'Çevrim içi ödeme hizmeti' },
  97: { de: 'Verrechnung', en: 'Clearing between partners', tr: 'Mahsup' },
  ZZZ: { de: 'Sonstige Zahlungsart', en: 'Other means', tr: 'Diğer ödeme yolu' },
};

export const TYPE_CODES = {
  326: { de: 'Teilrechnung', en: 'Partial invoice', tr: 'Kısmi fatura' },
  380: { de: 'Rechnung', en: 'Commercial invoice', tr: 'Fatura' },
  381: { de: 'Gutschrift (Rechnungskorrektur)', en: 'Credit note', tr: 'Alacak dekontu' },
  383: { de: 'Belastungsanzeige', en: 'Debit note', tr: 'Borç dekontu' },
  384: { de: 'Korrigierte Rechnung', en: 'Corrected invoice', tr: 'Düzeltilmiş fatura' },
  386: { de: 'Vorauszahlungsrechnung', en: 'Prepayment invoice', tr: 'Ön ödeme faturası' },
  389: { de: 'Gutschrift im Gutschriftverfahren (Selbstfakturierung)', en: 'Self-billed invoice', tr: 'Kendi kendine fatura' },
  261: { de: 'Selbst ausgestellte Gutschrift', en: 'Self-billed credit note', tr: 'Kendi kendine alacak dekontu' },
  393: { de: 'Factoring-Rechnung', en: 'Factored invoice', tr: 'Faktoring faturası' },
  395: { de: 'Konsignationsrechnung', en: 'Consignment invoice', tr: 'Konsinye faturası' },
  751: { de: 'Rechnungsinformation für Buchungszwecke', en: 'Invoice information for accounting purposes', tr: 'Muhasebe için fatura bilgisi' },
  875: { de: 'Abschlagsrechnung (Bau)', en: 'Partial construction invoice', tr: 'Kısmi inşaat faturası' },
  876: { de: 'Teilschlussrechnung (Bau)', en: 'Partial final construction invoice', tr: 'Kısmi kesin inşaat faturası' },
  877: { de: 'Schlussrechnung (Bau)', en: 'Final construction invoice', tr: 'Kesin inşaat faturası' },
};

export const ALLOWANCE_REASONS = {
  41: { de: 'Bonus für vorzeitige Arbeit', en: 'Bonus for works ahead of schedule', tr: 'Erken iş primi' },
  42: { de: 'Sonstiger Bonus', en: 'Other bonus', tr: 'Diğer prim' },
  60: { de: 'Herstellerrabatt', en: "Manufacturer's consumer discount", tr: 'Üretici indirimi' },
  62: { de: 'Wegen Militärstatus', en: 'Due to military status', tr: 'Askeri statü nedeniyle' },
  63: { de: 'Wegen Arbeitsunfall', en: 'Due to work accident', tr: 'İş kazası nedeniyle' },
  64: { de: 'Sondervereinbarung', en: 'Special agreement', tr: 'Özel anlaşma' },
  65: { de: 'Produktionsfehler', en: 'Production error discount', tr: 'Üretim hatası indirimi' },
  66: { de: 'Neue Verkaufsstelle', en: 'New outlet discount', tr: 'Yeni satış noktası indirimi' },
  67: { de: 'Musterrabatt', en: 'Sample discount', tr: 'Numune indirimi' },
  68: { de: 'Restposten', en: 'End-of-range discount', tr: 'Stok sonu indirimi' },
  70: { de: 'Incoterm-Nachlass', en: 'Incoterm discount', tr: 'Incoterm indirimi' },
  71: { de: 'Point-of-Sale-Schwelle', en: 'Point of sales threshold allowance', tr: 'Satış noktası eşiği' },
  88: { de: 'Materialzuschlag oder -abzug', en: 'Material surcharge/deduction', tr: 'Malzeme farkı' },
  95: { de: 'Rabatt', en: 'Discount', tr: 'İndirim' },
  100: { de: 'Sonderrabatt', en: 'Special rebate', tr: 'Özel indirim' },
  102: { de: 'Fester langfristiger Rabatt', en: 'Fixed long term', tr: 'Uzun vadeli sabit indirim' },
  103: { de: 'Vorübergehend', en: 'Temporary', tr: 'Geçici' },
  104: { de: 'Standardrabatt', en: 'Standard', tr: 'Standart indirim' },
  105: { de: 'Jahresumsatzrabatt', en: 'Yearly turnover', tr: 'Yıllık ciro indirimi' },
};

export const CHARGE_REASONS = {
  AA: { de: 'Werbung', en: 'Advertising', tr: 'Reklam' },
  AAA: { de: 'Telekommunikation', en: 'Telecommunication', tr: 'Telekomünikasyon' },
  ABK: { de: 'Sonstiges', en: 'Miscellaneous', tr: 'Çeşitli' },
  ABL: { de: 'Zusätzliche Verpackung', en: 'Additional packaging', tr: 'Ek ambalaj' },
  ADR: { de: 'Sonstige Leistungen', en: 'Other services', tr: 'Diğer hizmetler' },
  ADT: { de: 'Abholung', en: 'Pick-up', tr: 'Teslim alma' },
  FC: { de: 'Frachtkosten', en: 'Freight service', tr: 'Nakliye' },
  FI: { de: 'Finanzierung', en: 'Financing', tr: 'Finansman' },
  LA: { de: 'Etikettierung', en: 'Labelling', tr: 'Etiketleme' },
  PC: { de: 'Verpackung', en: 'Packing', tr: 'Paketleme' },
  SH: { de: 'Sonderbehandlung', en: 'Special handling', tr: 'Özel işlem' },
  TAC: { de: 'Versicherung', en: 'Insurance', tr: 'Sigorta' },
  TV: { de: 'Transport', en: 'Transportation', tr: 'Taşıma' },
  ZZZ: { de: 'Sonstiges', en: 'Mutually defined', tr: 'Karşılıklı belirlenmiş' },
};

export const NOTE_SUBJECTS = {
  AAI: { de: 'Allgemeine Information', en: 'General information', tr: 'Genel bilgi' },
  AAK: { de: 'Preisbedingungen', en: 'Price conditions', tr: 'Fiyat koşulları' },
  ABL: { de: 'Rechtliche Hinweise', en: 'Legal information', tr: 'Yasal bilgi' },
  ADU: { de: 'Hinweis', en: 'Note', tr: 'Not' },
  PMT: { de: 'Zahlungsinformation', en: 'Payment information', tr: 'Ödeme bilgisi' },
  PMD: { de: 'Zahlungsbedingungen', en: 'Payment detail', tr: 'Ödeme ayrıntısı' },
  REG: { de: 'Registerangaben', en: 'Regulatory information', tr: 'Sicil bilgisi' },
  SUR: { de: 'Anmerkungen des Verkäufers', en: 'Supplier remarks', tr: 'Satıcı notları' },
  TXD: { de: 'Steuerliche Hinweise', en: 'Tax declaration', tr: 'Vergi beyanı' },
};

export const unitName = (code, lang) => pick(UNITS, code, lang);
export const vatCategoryName = (code, lang) => pick(VAT_CATEGORIES, code, lang);
export const paymentMeansName = (code, lang) => pick(PAYMENT_MEANS, code, lang);
export const typeCodeName = (code, lang) => pick(TYPE_CODES, code, lang);
export const allowanceReasonName = (code, lang) => pick(ALLOWANCE_REASONS, code, lang);
export const chargeReasonName = (code, lang) => pick(CHARGE_REASONS, code, lang);
export const noteSubjectName = (code, lang) => pick(NOTE_SUBJECTS, code, lang);

const LOCALES = { de: 'de-DE', en: 'en-GB', tr: 'tr-TR' };
export const locale = (lang) => LOCALES[lang] || 'de-DE';

/** Länder- und Währungsnamen über Intl (im Browser eingebaut). */
export function countryName(code, lang) {
  const c = String(code || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) return c;
  try { return new Intl.DisplayNames([locale(lang)], { type: 'region' }).of(c) || c; } catch { return c; }
}
export function currencyName(code, lang) {
  const c = String(code || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(c)) return c;
  try { return new Intl.DisplayNames([locale(lang)], { type: 'currency' }).of(c) || c; } catch { return c; }
}

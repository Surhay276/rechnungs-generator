// Prüf-Ampel (TP17): prüft eine Rechnung vor dem Versand nach den Regeln der Gratis-App
// (shared/validate.js) und ergänzt Regeln aus EN 16931 und XRechnung, die der KoSIT-Validator prüft.
// Rein, ohne Datenbank.
//
// rot  = Pflichtangabe nach § 14 UStG fehlt oder die E-Rechnung wäre ungültig (Versand gesperrt)
// gelb = Hinweis (Tippfehler, Fälligkeit vorbei, XRechnung nicht möglich bei privatem Auftraggeber …)
// gruen = alles gut
import { checkInvoice, validateXRechnungFields, validateEInvoiceFields, isError } from '../../shared/validate.js';
import { toCII } from '../../shared/einvoice.js';
import { invoiceTotals } from '../../shared/calc.js';
import { dueDate, isValidIsoDate } from '../../shared/dates.js';
import { kindOf, taxTypeOf, isEU, TAX_TYPES } from '../../shared/tax.js';
import { settingsFor } from '../../shared/lock.js';
import { texteFuer } from './texte.js';

const USTG_ADRESSE = '§ 14 Abs. 4 Nr. 1 UStG';

/** Regel-Kennung je Feld (EN 16931 / XRechnung, sonst UStG bzw. HGB). */
const REGELN = {
  'company.name': 'BR-06',
  'company.street': USTG_ADRESSE,
  'company.zip': 'BR-DE-4',
  'company.city': 'BR-DE-3',
  'company.email': 'BR-DE-7',
  'company.phone': 'BR-DE-6',
  'company.contact': 'BR-DE-5',
  'company.taxId': '§ 14 Abs. 4 Nr. 2 UStG',
  'company.vatId': 'BR-CO-9',
  'company.iban': 'BR-DE-23',
  'company.legalForm': '§ 37a HGB',
  'company.registerCourt': '§ 37a HGB',
  'company.registerNumber': '§ 37a HGB',
  'company.officers': '§ 35a GmbHG',
  'customer.name': 'BR-07',
  'customer.street': USTG_ADRESSE,
  'customer.zip': 'BR-DE-9',
  'customer.city': 'BR-DE-8',
  'customer.email': 'PEPPOL-EN16931-R010',
  'customer.vatId': '§ 14a UStG',
  'customer.reference': 'BR-DE-15',
  number: 'BR-02',
  date: 'BR-03',
  serviceFrom: '§ 14 Abs. 4 Nr. 6 UStG',
  serviceTo: '§ 14 Abs. 4 Nr. 6 UStG',
  'reference.number': 'BR-55',
  'reference.date': 'BR-55',
  currency: 'BR-05',
  fxRate: 'BR-53',
  items: 'BR-16',
  'items.*.description': 'BR-25',
  'items.*.quantity': 'BR-22',
  'items.*.unitPrice': 'BR-26',
  'items.*.taxType': 'BR-CO-4',
  exemptionReason: 'BR-E-10',
};

const filled = (v) => String(v ?? '').trim() !== '';
const istObjekt = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Feld mit Positionsnummern als Muster: „items.2.unitPrice“ → „items.*.unitPrice“. */
export function feldMuster(feld) {
  const muster = String(feld ?? '').replace(/\.\d+(?=\.|$)/g, '.*');
  if (muster.startsWith('prepayments.*')) return 'prepayments.*';
  if (muster.startsWith('skonto.')) return 'skonto';
  return muster;
}

/** Text für ein Feld: genaues Muster, sonst allgemein. */
function feldText(t, feld) {
  return t.felder[feldMuster(feld)] ?? t.felder.allgemein;
}

/** Vorsatz „Leistung 2: “ bzw. „Item 2: “ für Positionsfelder (nur en/tr, auf Deutsch steht er in der Meldung). */
function vorsatz(t, feld) {
  const m = /^(items|prepayments)\.(\d+)\./.exec(String(feld));
  if (!m) return '';
  const n = Number(m[2]) + 1;
  return m[1] === 'items' ? t.position(n) : t.abschlag(n);
}

/** Punkt aus einer Meldung von shared/validate.js. */
function punktAusMeldung(t, sprache, issue, stufe, zusatz = '') {
  const text = feldText(t, issue.field);
  const was = sprache === 'de'
    ? issue.message
    : vorsatz(t, issue.field) + (stufe === 'gelb' && issue.level === 'warning' ? t.pruefen : text.tun);
  return {
    stufe,
    feld: issue.field,
    titel: text.titel,
    erklaerung: [was, text.warum, zusatz].filter(Boolean).join(' '),
    regel: regelFuer(issue),
  };
}

/** Regel zu einer Meldung; USt-IdNr. bei Reverse-Charge, EU-Lieferung und Ausfuhr nach Steuerart. */
function regelFuer(issue) {
  const meldung = String(issue.message ?? '');
  if (issue.field === 'customer.vatId') {
    if (meldung.startsWith(TAX_TYPES.AE.label)) return 'BR-AE-02';
    if (meldung.startsWith(TAX_TYPES.K.label) || /innergemeinschaftlichen/.test(meldung)) return 'BR-IC-02';
  }
  if (issue.field === 'company.vatId') {
    if (meldung.startsWith(TAX_TYPES.K.label)) return 'BR-IC-02';
    if (meldung.startsWith(TAX_TYPES.G.label)) return 'BR-G-02';
  }
  return REGELN[feldMuster(issue.field)] ?? null;
}

const hinweis = (t, schluessel, stufe, feld, regel = null) => ({
  stufe, feld, titel: t.hinweise[schluessel].titel, erklaerung: t.hinweise[schluessel].text, regel,
});

// ---------- Prüfung der erzeugten E-Rechnung (XML) ----------

/** Dezimalbetrag aus dem XML in Cent, ohne Gleitkomma („-12.5“ → -1250). */
export function centAus(text) {
  const m = /^\s*(-?)(\d+)(?:\.(\d{1,2}))?\s*$/.exec(String(text ?? ''));
  if (!m) return null;
  const cent = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] ? -cent : cent;
}

const wert = (xml, tag) => {
  const m = new RegExp(`<ram:${tag}(?:\\s[^>]*)?>([^<]*)</ram:${tag}>`).exec(xml);
  return m ? centAus(m[1]) : null;
};
const alle = (xml, tag) => [...xml.matchAll(new RegExp(`<ram:${tag}(?:\\s[^>]*)?>([^<]*)</ram:${tag}>`, 'g'))].map((m) => centAus(m[1]));
const block = (xml, tag) => [...xml.matchAll(new RegExp(`<ram:${tag}>([\\s\\S]*?)</ram:${tag}>`, 'g'))].map((m) => m[1]);

/**
 * Summenregeln von EN 16931 an der fertigen E-Rechnung (CII) nachrechnen.
 * @returns Liste verletzter Regeln, z. B. ['BR-CO-15']
 */
export function pruefeXml(xml) {
  const fehler = [];
  const kopf = block(xml, 'SpecifiedTradeSettlementHeaderMonetarySummation')[0];
  if (!kopf) return ['BR-CO-10'];
  const waehrung = /<ram:InvoiceCurrencyCode>([A-Z]{3})<\/ram:InvoiceCurrencyCode>/.exec(xml)?.[1] ?? 'EUR';
  const positionen = block(xml, 'IncludedSupplyChainTradeLineItem')
    .map((p) => wert(block(p, 'SpecifiedTradeSettlementLineMonetarySummation')[0] ?? '', 'LineTotalAmount'));
  const summeZeilen = wert(kopf, 'LineTotalAmount');
  const nachlass = wert(kopf, 'AllowanceTotalAmount') ?? 0;
  const zuschlag = wert(kopf, 'ChargeTotalAmount') ?? 0;
  const basis = wert(kopf, 'TaxBasisTotalAmount');
  const steuerTreffer = new RegExp(`<ram:TaxTotalAmount currencyID="${waehrung}">([^<]*)</ram:TaxTotalAmount>`).exec(kopf);
  const steuer = steuerTreffer ? centAus(steuerTreffer[1]) : 0;
  const brutto = wert(kopf, 'GrandTotalAmount');
  const bezahlt = wert(kopf, 'TotalPrepaidAmount') ?? 0;
  const rundung = wert(kopf, 'RoundingAmount') ?? 0;
  const zahlbar = wert(kopf, 'DuePayableAmount');

  if ([summeZeilen, basis, brutto, zahlbar, steuer].some((x) => x === null) || positionen.some((x) => x === null)) return ['BR-CO-10'];
  if (positionen.reduce((s, x) => s + x, 0) !== summeZeilen) fehler.push('BR-CO-10');
  if (summeZeilen - nachlass + zuschlag !== basis) fehler.push('BR-CO-13');
  // Steuer-Aufstellung im Abrechnungsteil: nur die Kopf-Einträge mit CalculatedAmount
  const aufstellung = block(xml, 'ApplicableHeaderTradeSettlement')[0] ?? '';
  const steuerSumme = alle(aufstellung, 'CalculatedAmount');
  if (steuerSumme.some((x) => x === null) || steuerSumme.reduce((s, x) => s + x, 0) !== steuer) fehler.push('BR-CO-14');
  if (basis + steuer !== brutto) fehler.push('BR-CO-15');
  if (brutto - bezahlt + rundung !== zahlbar) fehler.push('BR-CO-16');
  // BR-CO-25: offener Betrag braucht Fälligkeit oder Zahlungsbedingungen
  const bedingungen = block(aufstellung, 'SpecifiedTradePaymentTerms')[0] ?? '';
  if (zahlbar > 0 && !/<ram:DueDateDateTime>/.test(bedingungen) && !/<ram:Description>[^<]+<\/ram:Description>/.test(bedingungen)) {
    fehler.push('BR-CO-25');
  }
  return fehler;
}

// ---------- Ampel ----------

/**
 * Prüft eine Rechnung.
 * @param data Rechnung (JSON der Gratis-App)
 * @param settings Firmeneinstellungen; bei abgeschlossenen Rechnungen gilt der eingefrorene Stand (settingsFor)
 * @param opts.sprache 'de' | 'en' | 'tr'
 * @param opts.heute ISO-Datum für Datumsprüfungen (Standard: heute)
 * @param opts.andere andere Rechnungen der Firma ({ id, number, date, status }) für doppelte Nummern und Reihenfolge
 * @returns {{ stufe: 'gruen'|'gelb'|'rot', titel: string, punkte: Array<{ stufe, feld, titel, erklaerung, regel }> }}
 */
export function ampel(data, settings, { sprache = 'de', heute, andere = [] } = {}) {
  const t = texteFuer(sprache);
  const lang = ['de', 'en', 'tr'].includes(sprache) ? sprache : 'de';
  const punkte = [];
  const ergebnis = () => {
    // pro Feld nur ein Punkt, rot vor gelb
    const gesehen = new Set();
    const sortiert = [...punkte.filter((p) => p.stufe === 'rot'), ...punkte.filter((p) => p.stufe === 'gelb')]
      .filter((p) => {
        const schluessel = p.feld ?? `regel:${p.regel}:${p.titel}`;
        if (gesehen.has(schluessel)) return false;
        gesehen.add(schluessel);
        return true;
      });
    const stufe = sortiert.some((p) => p.stufe === 'rot') ? 'rot' : sortiert.length ? 'gelb' : 'gruen';
    return { stufe, titel: t.stufe[stufe], punkte: sortiert };
  };

  if (!istObjekt(data) || (data.items !== undefined && !Array.isArray(data.items))) {
    punkte.push(hinweis(t, 'nichtPruefbar', 'rot', null));
    return ergebnis();
  }
  const s = settingsFor(data, istObjekt(settings) ? settings : {});
  const context = { others: Array.isArray(andere) ? andere : [], ...(heute ? { today: heute } : {}) };
  const today = heute ?? undefined;

  let issues;
  let xrLuecken;
  let eLuecken;
  try {
    issues = checkInvoice(data, s, context);
    xrLuecken = validateXRechnungFields(data, s, context)
      .filter((e) => !issues.some((x) => x.field === e.field && isError(x)));
    // Die E-Rechnung (EN 16931) verlangt mehr als die PDF-Rechnung, z. B. bei Kleinbetragsrechnungen (§ 33 UStDV)
    eLuecken = validateEInvoiceFields(data, s, context);
  } catch {
    punkte.push(hinweis(t, 'nichtPruefbar', 'rot', null));
    return ergebnis();
  }

  // 1. Meldungen der Gratis-App: Fehler rot, Warnungen gelb
  for (const issue of issues) punkte.push(punktAusMeldung(t, lang, issue, isError(issue) ? 'rot' : 'gelb'));

  // 2. Zusätzliche Pflichtangaben der XRechnung: bei öffentlichen Auftraggebern rot, sonst gelb
  const oeffentlich = Boolean(data.customer?.isPublic);
  for (const issue of xrLuecken) {
    punkte.push(punktAusMeldung(t, lang, issue, oeffentlich ? 'rot' : 'gelb', oeffentlich ? t.hinweise.oeffentlich : ''));
  }

  const kind = kindOf(data);
  const ohneFehler = !punkte.some((p) => p.stufe === 'rot');

  // 3. E-Rechnung erzeugen und Summenregeln nachrechnen (nur wenn die Angaben für eine E-Rechnung vollständig sind)
  if (ohneFehler && !eLuecken.length) {
    const profil = xrLuecken.length ? 'en16931' : 'xrechnung';
    let xml = null;
    try {
      xml = toCII(data, s, { profile: profil, context });
    } catch {
      punkte.push(hinweis(t, 'xmlFehler', 'rot', null));
    }
    if (xml) {
      for (const regel of pruefeXml(xml)) {
        punkte.push(hinweis(t, regel === 'BR-CO-25' ? 'zahlungsbedingungen' : 'summen', 'rot', regel === 'BR-CO-25' ? 'dueDate' : 'items', regel));
      }
    }
  }

  // 4. Eigene Hinweise (gelb)
  if (ohneFehler) {
    let summen = null;
    try { summen = invoiceTotals(data, s); } catch { summen = null; }
    if (summen && kind.key !== 'storno' && summen.gross === 0) punkte.push(hinweis(t, 'betragNull', 'gelb', 'items'));

    const faellig = kind.key === 'storno' ? null : dueDate(data);
    const tag = today ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    if (faellig && isValidIsoDate(faellig) && faellig < tag && summen && summen.payable > 0) {
      punkte.push(hinweis(t, 'faelligVorbei', 'gelb', 'dueDate'));
    }

    // Kunde in anderem EU-Land mit USt-IdNr., aber deutsche Umsatzsteuer: oft Reverse-Charge
    const land = String(data.customer?.country || 'DE').toUpperCase();
    if (!s.kleinunternehmer && land !== 'DE' && isEU(land) && filled(data.customer?.vatId)) {
      const regelsteuer = (data.items ?? []).some((item) => {
        try { return taxTypeOf(item).category === 'S'; } catch { return false; }
      });
      if (regelsteuer) punkte.push(hinweis(t, 'euB2b', 'gelb', 'customer.vatId', '§ 13b UStG'));
    }
  }

  return ergebnis();
}

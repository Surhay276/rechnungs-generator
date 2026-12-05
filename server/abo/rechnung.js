// Eigene Abo-Rechnungen von Saldwell (TP24): Rechnung bei bezahlter Stripe-Rechnung (invoice.paid),
// Stornorechnung bzw. Rechnungskorrektur bei Erstattung (charge.refunded), Versand per Mail, Download.
// Vertrag: server/abo/README.md (Teil D). Schema: billing_invoices, billing_counters (Migration 011).
//
// Rechnet und erzeugt die Dateien mit denselben Modulen aus shared/ wie die App: Bruttopreise
// (pricesGross), Zerlegung in Netto und Steuer mit splitGross. Geht ein Bruttobetrag rechnerisch nicht
// auf (8,99 € zu 19 %: 7,55 € + 1,43 € = 8,98 €), bleibt ein Rundungsbetrag von 0,01 € (BT-114), so wie
// die App es bei Bruttopreisen macht. Rechnungsbetrag (BT-112 + BT-114) = Bruttopreis.
//
// Die Rechnungen sind bei Ausstellung schon bezahlt (Stripe). Saldwell nennt keine IBAN; die Zahlung steht
// als bereits gezahlter Betrag (BT-113) in der E-Rechnung, der offene Betrag (BT-115) ist 0, Zahlungsart
// „Online-Zahlungsdienst“ (BT-81 = 68) mit Hinweis auf Stripe (BT-82). Weil shared/ für XRechnung eine IBAN
// verlangt, erzeugt rechnung.js die XML mit einer Platzhalter-IBAN und ersetzt danach den Zahlungsteil
// (zahlungEintragen). Die Platzhalter-IBAN erscheint nie in einer Datei (wird geprüft).
import { requireAnmeldung } from '../auth/guard.js';
import { anfragefehler } from '../lib/fehler.js';
import { ulid, ULID_MUSTER } from '../lib/ids.js';
import { inTransaktion, jsonLesen } from '../daten/repo.js';
import { heuteBerlin, anhangKopf } from '../archiv/index.js';
import { sha256Hex } from '../archiv/kanonisch.js';
import { ressourcenLaden, designVon } from '../versand/dokumente.js';
import { escapeHtml, spracheVon } from '../mail/vorlagen.js';
import { toCII, xmlText } from '../../shared/einvoice.js';
import { invoiceTotals } from '../../shared/calc.js';
import { buildInvoiceView } from '../../shared/view.js';
import { createInvoicePdf } from '../../shared/invoice-pdf.js';
import { createStorno } from '../../shared/lock.js';
import { formatDate, isValidIsoDate } from '../../shared/dates.js';
import { formatMoney } from '../../shared/money.js';
import { cleanVatId, vatIdError, isValidEmail } from '../../shared/checks.js';
import { ausLookupKey, PLAENE, INTERVALLE } from './preise.js';
import { verkaeuferEinstellungen, NUMMER_PRAEFIX, NUMMER_STELLEN } from './verkaeufer.js';

/** Zahlungsart der Abo-Rechnungen (UNTDID 4461): 68 = Online-Zahlungsdienst. */
export const ZAHLUNGSART_CODE = '68';
/** Muster-IBAN nur für die Prüfung in shared/ (BR-DE-23); wird vor dem Speichern ersetzt. */
const PLATZHALTER_IBAN = 'DE89370400440532013000'; // pragma: allowlist secret

const PLAN_NAME = Object.freeze({ plus: 'Saldwell Plus', pro: 'Saldwell Pro' });
const INTERVALL_NAME = Object.freeze({ monat: 'monatlich', jahr: 'jährlich' });
const INTERVALL_EINHEIT = Object.freeze({ monat: 'MON', jahr: 'ANN' });

// ---------------------------------------------------------------------------------------------
// Reine Hilfen (ohne Datenbank)
// ---------------------------------------------------------------------------------------------

/** Kalendertag in Berlin (YYYY-MM-DD) zu einem Date oder Unix-Sekunden. */
export function berlinTag(zeit) {
  const d = zeit instanceof Date ? zeit : new Date(Number(zeit) * 1000);
  if (Number.isNaN(d.getTime())) throw new TypeError('Ungültiger Zeitpunkt');
  return heuteBerlin(d);
}

const tagMinusEins = (iso) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

/**
 * Leistungszeitraum (BT-73/74) aus einer Stripe-Periode { start, end } (Unix-Sekunden).
 * Stripe-Perioden enden mit dem Beginn der nächsten (5.12. bis 5.1.), der Zeitraum auf der Rechnung
 * endet am Tag davor (05.12.2026 bis 04.01.2027). null, wenn die Periode fehlt.
 */
export function zeitraumAus(periode) {
  const start = Number(periode?.start);
  const ende = Number(periode?.end);
  if (!Number.isSafeInteger(start) || start <= 0) return null;
  const von = berlinTag(start);
  if (!Number.isSafeInteger(ende) || ende <= start) return { von, bis: von };
  const endTag = berlinTag(ende);
  const bis = endTag > von ? tagMinusEins(endTag) : von;
  return { von, bis };
}

/** SW-2026-00001 */
export function nummerFormatieren(jahr, laufend) {
  if (!Number.isInteger(jahr) || !Number.isSafeInteger(laufend) || laufend < 1) throw new TypeError('Ungültige Rechnungsnummer');
  return `${NUMMER_PRAEFIX}-${jahr}-${String(laufend).padStart(NUMMER_STELLEN, '0')}`;
}

/** Cent als Preis im Format der App: 899 → „8,99“, -50 → „-0,50“ (ohne Gleitkomma). */
export function centAlsPreis(cent) {
  if (!Number.isSafeInteger(cent)) throw new TypeError('Betrag muss in ganzen Cent sein');
  const abs = Math.abs(cent);
  return `${cent < 0 ? '-' : ''}${Math.trunc(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

const text = (v, max = 200) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Gültige USt-IdNr. oder ''. Ungültige fallen weg, statt die Rechnung zu blockieren. */
function ustIdOderLeer(v) {
  const s = cleanVatId(text(v, 40));
  return s && vatIdError(s) === null ? s : '';
}

/** EU-USt-IdNr. aus customer_tax_ids des Stripe-Rechnungsobjekts ([{ type, value }]). */
function ustIdAusStripe(ids) {
  if (!Array.isArray(ids)) return '';
  for (const t of ids) {
    if (['eu_vat', 'de_vat'].includes(t?.type)) {
      const s = ustIdOderLeer(t.value);
      if (s) return s;
    }
  }
  return '';
}

/**
 * Käufer im Format der App (customer). Quellen: Rechnungsanschrift aus subscriptions.billing
 * ({ name, firma, strasse, plz, ort, land, ustId, email }) und die beim Abschluss der Stripe-Rechnung
 * eingefrorenen Felder (customer_name, customer_address, customer_email, customer_tax_ids).
 * Die Anschrift kommt als Ganzes aus einer Quelle: zuerst Stripe (Stand der Rechnung), sonst billing.
 * Name: Firma, sonst Name aus Stripe, sonst Name aus billing. Kundennummer (BT-10) = Konto-ID.
 */
export function kaeuferAus({ billing = null, stripeInvoice = null, kontoEmail = '', kundennummer = '' } = {}) {
  const b = billing && typeof billing === 'object' ? billing : {};
  const inv = stripeInvoice && typeof stripeInvoice === 'object' ? stripeInvoice : {};
  const sa = inv.customer_address && typeof inv.customer_address === 'object' ? inv.customer_address : null;
  const ausStripe = Boolean(text(sa?.line1));
  const strasse = ausStripe ? [text(sa.line1), text(sa.line2)].filter(Boolean).join(', ') : text(b.strasse);
  const plz = ausStripe ? text(sa.postal_code, 20) : text(b.plz, 20);
  const ort = ausStripe ? text(sa.city, 100) : text(b.ort, 100);
  const land = (ausStripe ? text(sa.country, 2) : text(b.land, 2)).toUpperCase() || 'DE';
  const firma = text(b.firma);
  const name = firma || text(inv.customer_name) || text(b.name);
  const email = [b.email, inv.customer_email, kontoEmail].map((e) => text(e, 254)).find((e) => isValidEmail(e)) ?? '';
  return {
    id: kundennummer || '',
    name,
    firma,
    street: strasse,
    zip: plz,
    city: ort,
    country: /^[A-Z]{2}$/.test(land) ? land : 'DE',
    email,
    vatId: ustIdAusStripe(inv.customer_tax_ids) || ustIdOderLeer(b.ustId),
    reference: kundennummer || '',
    isPublic: false,
  };
}

/** lookup_key eines Rechnungspostens, je nach Stripe-API-Version an anderer Stelle (oder gar nicht). */
function lookupKeyVon(line) {
  const kandidaten = [
    line?.price?.lookup_key, // ältere API-Versionen: Price-Objekt am Posten
    line?.pricing?.price_details?.price?.lookup_key, // neuere: pricing.price_details.price (nur expandiert ein Objekt)
    line?.plan?.lookup_key,
  ];
  return kandidaten.find((k) => typeof k === 'string' && k) ?? null;
}

const gruenderWert = (v) => v === true || v === 1 || v === '1' || v === 'true';

/**
 * Tarif eines Postens: lookup_key, sonst Metadaten (Posten, Abo-Schnappschuss der Rechnung), sonst das Abo
 * aus der Datenbank. → { plan, intervall, gruender } oder null.
 */
export function tarifAus(line, stripeInvoice, abo = null) {
  const ausKey = ausLookupKey(lookupKeyVon(line));
  if (ausKey) return ausKey;
  const metas = [line?.metadata, stripeInvoice?.parent?.subscription_details?.metadata, stripeInvoice?.subscription_details?.metadata];
  for (const m of metas) {
    if (m && PLAENE.includes(m.plan) && INTERVALLE.includes(m.intervall)) {
      return { plan: m.plan, intervall: m.intervall, gruender: gruenderWert(m.gruender) };
    }
  }
  if (abo && PLAENE.includes(abo.plan) && INTERVALLE.includes(abo.intervall)) {
    return { plan: abo.plan, intervall: abo.intervall, gruender: gruenderWert(abo.founder ?? abo.gruender) };
  }
  return null;
}

const istAnteilig = (line) => Boolean(line?.parent?.subscription_item_details?.proration ?? line?.parent?.invoice_item_details?.proration ?? line?.proration);

/** Text eines Postens: „Saldwell Plus, monatlich, Zeitraum 01.12.2026 bis 31.12.2026“. */
export function positionsText(tarif, zeitraum, { anteilig = false, gutschrift = false } = {}) {
  const teile = [tarif ? `${PLAN_NAME[tarif.plan]}, ${INTERVALL_NAME[tarif.intervall]}` : 'Saldwell Abo'];
  if (zeitraum) teile.push(`Zeitraum ${formatDate(zeitraum.von)} bis ${formatDate(zeitraum.bis)}`);
  const kern = teile.join(', ');
  if (gutschrift) return `Gutschrift anteilig: ${kern}`;
  return anteilig ? `Anteilig: ${kern}` : kern;
}

/**
 * Positionen (Bruttopreise in Cent) aus dem Stripe-Rechnungsobjekt. Ergeben die Posten zusammen genau den
 * bezahlten Betrag, wird jeder Posten eine Position (z. B. Tarifwechsel mit anteiliger Gutschrift).
 * Sonst (Rabatte, Guthaben, nur ein Teil der Posten geliefert) eine Position über den bezahlten Betrag
 * mit Tarif und Zeitraum des Abo-Postens.
 * @returns {{ items: object[], zeitraum: { von, bis }|null }}
 */
export function positionenAus(stripeInvoice, bruttoCents, abo = null) {
  const lines = Array.isArray(stripeInvoice?.lines?.data) ? stripeInvoice.lines.data : [];
  const summe = lines.reduce((s, l) => s + (Number.isSafeInteger(l?.amount) ? l.amount : Number.NaN), 0);
  const posten = (line, cent) => {
    const tarif = tarifAus(line, stripeInvoice, abo);
    const zeitraum = zeitraumAus(line?.period);
    const anteilig = istAnteilig(line);
    return {
      zeitraum,
      item: {
        description: positionsText(tarif, zeitraum, { anteilig, gutschrift: cent < 0 }),
        details: tarif?.gruender && !anteilig ? 'Gründerpreis' : '',
        quantity: '1',
        unit: tarif ? INTERVALL_EINHEIT[tarif.intervall] : 'C62',
        unitPrice: centAlsPreis(cent),
        taxType: 'S19',
        discount: null,
      },
    };
  };
  let teile;
  if (lines.length && summe === bruttoCents && lines.every((l) => l.amount !== 0)) {
    teile = lines.map((l) => posten(l, l.amount));
  } else {
    const haupt = lines.find((l) => !istAnteilig(l) && Number(l?.amount) > 0) ?? lines[0] ?? null;
    const p = posten(haupt ?? { period: { start: stripeInvoice?.period_start, end: stripeInvoice?.period_end } }, bruttoCents);
    teile = [p];
  }
  const zeitraeume = teile.map((t) => t.zeitraum).filter(Boolean);
  const zeitraum = zeitraeume.length
    ? { von: zeitraeume.map((z) => z.von).sort()[0], bis: zeitraeume.map((z) => z.bis).sort().at(-1) }
    : null;
  return { items: teile.map((t) => t.item), zeitraum };
}

/**
 * Rechnungsobjekt im Format der App (wie shared/samples.mjs: sampleInvoice) für eine bezahlte Abo-Rechnung.
 * @param o.nummer       SW-2026-00001
 * @param o.datum        Rechnungsdatum (YYYY-MM-DD)
 * @param o.kaeufer      aus kaeuferAus()
 * @param o.items        aus positionenAus()
 * @param o.zeitraum     { von, bis } oder null (dann Leistungsdatum = Rechnungsdatum)
 * @param o.bezahltAm    YYYY-MM-DD
 * @param o.stripe       { invoiceId, invoiceNumber } (nur zur Nachverfolgung)
 */
export function aboRechnungDaten({ nummer, datum, kaeufer, items, zeitraum, bezahltAm, stripe = {} }) {
  const modus = !zeitraum ? 'same' : zeitraum.von === zeitraum.bis ? 'date' : 'period';
  return {
    id: nummer,
    number: nummer,
    kind: 'invoice',
    status: 'erstellt',
    date: datum,
    paymentDays: 0,
    dueDate: '',
    serviceMode: modus,
    serviceFrom: zeitraum?.von ?? '',
    serviceTo: modus === 'period' ? zeitraum.bis : '',
    currency: 'EUR',
    pricesGross: true,
    customer: kaeufer,
    items,
    discount: { type: 'amount', value: '' },
    exemptionReason: '',
    retentionNotice: false,
    skonto: { enabled: false, percent: '', days: 0 },
    giroCode: false,
    intro: 'Vielen Dank für dein Abo bei Saldwell. Wir berechnen dir:',
    note: 'Bei Fragen zu dieser Rechnung schreib uns an kontakt@saldwell.com.',
    abo: { bezahltAm, stripeInvoiceId: stripe.invoiceId ?? null, stripeNummer: stripe.invoiceNumber ?? null },
  };
}

/**
 * Stornorechnung bzw. Rechnungskorrektur (Typcode 381, Bezug BT-25 auf die Originalnummer) wie
 * createStorno() der App. Volle Erstattung: alle Positionen des Originals. Teilerstattung: eine Position
 * über den erstatteten Bruttobetrag.
 */
export function aboStornoDaten(original, { nummer, datum, betragCents, erstattetAm, refundId = null, bisherErstattet = 0 }) {
  // Volle Erstattung nur, wenn vorher nichts erstattet wurde; sonst bleibt auch der Rest eine Teilerstattung
  const voll = bisherErstattet === 0 && betragCents === bruttoVon(original);
  const s = createStorno(original, { id: nummer, number: nummer, date: datum });
  const ref = `${original.number} vom ${formatDate(original.date)}`;
  const { updatedAt: _, ...rest } = s;
  const daten = { ...rest, status: 'erstellt', abo: { erstattetAm, refundId, stripeInvoiceId: original.abo?.stripeInvoiceId ?? null } };
  if (voll) {
    daten.intro = `Hiermit stornieren wir die Rechnung ${ref} in voller Höhe.`;
  } else {
    const erste = original.items?.[0] ?? {};
    daten.items = [{
      description: `Teilerstattung zu Rechnung ${original.number}`,
      details: erste.description ?? '',
      quantity: '1',
      unit: 'C62',
      unitPrice: centAlsPreis(betragCents),
      taxType: 'S19',
      discount: null,
    }];
    daten.intro = `Hiermit korrigieren wir die Rechnung ${ref} um ${formatMoney(betragCents, 'EUR')} (Teilerstattung).`;
  }
  daten.note = 'Bei Fragen schreib uns an kontakt@saldwell.com.';
  return daten;
}

/** Rechnungsbetrag (BT-112 + BT-114) in Cent. */
export function bruttoVon(data) {
  return invoiceTotals(data, verkaeuferEinstellungen()).total;
}

/** Beträge einer Abo-Rechnung: { netto, steuer, rundung, brutto } in Cent; brutto = netto + steuer + rundung. */
export function betraegeVon(data) {
  const t = invoiceTotals(data, verkaeuferEinstellungen());
  return { netto: t.net, steuer: t.tax, rundung: t.rounding, brutto: t.total };
}

/**
 * Zahlung in die E-Rechnung eintragen: Zahlungsart 68 mit Hinweis (BT-81/82), Zahlungsbedingungen als
 * Text (BT-20), bezahlter Betrag (BT-113) = Rechnungsbetrag, offener Betrag (BT-115) = 0.
 * Wirft, wenn die erwartete Struktur fehlt oder die Platzhalter-IBAN übrig bliebe.
 */
export function zahlungEintragen(xml, { betragCents, hinweis, bedingungen }) {
  const ersetzeEinmal = (s, muster, neu, was) => {
    const treffer = s.match(new RegExp(muster.source, 'g')) ?? [];
    if (treffer.length !== 1) throw new Error(`E-Rechnung: ${was} nicht eindeutig gefunden`);
    return s.replace(muster, neu);
  };
  let x = ersetzeEinmal(xml, /<ram:SpecifiedTradeSettlementPaymentMeans>[\s\S]*?<\/ram:SpecifiedTradeSettlementPaymentMeans>/,
    `<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>${ZAHLUNGSART_CODE}</ram:TypeCode><ram:Information>${xmlText(hinweis)}</ram:Information></ram:SpecifiedTradeSettlementPaymentMeans>`,
    'Zahlungsart');
  x = ersetzeEinmal(x, /<ram:SpecifiedTradePaymentTerms>[\s\S]*?<\/ram:SpecifiedTradePaymentTerms>/,
    `<ram:SpecifiedTradePaymentTerms><ram:Description>${xmlText(bedingungen)}</ram:Description></ram:SpecifiedTradePaymentTerms>`,
    'Zahlungsbedingungen');
  const betrag = centAlsPreis(betragCents).replace(',', '.');
  x = ersetzeEinmal(x, /<ram:DuePayableAmount>-?\d+\.\d{2}<\/ram:DuePayableAmount>/,
    `<ram:TotalPrepaidAmount>${betrag}</ram:TotalPrepaidAmount><ram:DuePayableAmount>0.00</ram:DuePayableAmount>`,
    'Zahlbetrag');
  if (!x.includes(`<ram:GrandTotalAmount>`) || x.includes(PLATZHALTER_IBAN)) throw new Error('E-Rechnung: Zahlungsteil fehlerhaft');
  return x;
}

/** PDF-Ansicht anpassen: kein Fälligkeitsdatum, Kundennummer statt Referenz, bezahlter und offener Betrag. */
function ansichtBezahlt(view, { storno, betragCents, am }) {
  const datum = formatDate(am);
  view.meta = view.meta.filter(([label]) => label !== 'Fällig am')
    .map(([label, wert]) => (label === 'Ihre Referenz' || label === 'Leitweg-ID' ? ['Kundennummer', wert] : [label, wert]));
  view.sums = [
    ...(view.sums ?? []),
    { label: storno ? `Erstattet am ${datum}` : `Bezahlt am ${datum}`, value: formatMoney(storno ? betragCents : -betragCents, 'EUR') },
    { label: 'Offener Betrag', value: formatMoney(0, 'EUR') },
  ];
  view.payTexts = [storno
    ? `Der Betrag von ${formatMoney(betragCents, 'EUR')} wurde am ${datum} über Stripe auf dein Zahlungsmittel erstattet.`
    : `Der Rechnungsbetrag von ${formatMoney(betragCents, 'EUR')} wurde am ${datum} über Stripe bezahlt. Es ist nichts mehr zu zahlen.`];
  view.qr = null;
  view.qrMissing = null;
  return view;
}

/**
 * Erzeugt XRechnung (CII) und ZUGFeRD-PDF (PDF/A-3b, EN 16931) einer Abo-Rechnung oder Stornorechnung.
 * Deterministisch: gleiche Daten, gleiches pdfDatum, gleiche Bytes.
 * @param data  aus aboRechnungDaten() oder aboStornoDaten()
 * @param opts.pdfDatum  Zeitpunkt im PDF (Standard: Rechnungsdatum 12:00 UTC)
 * @returns {Promise<{ xml: Buffer, pdf: Buffer, betraege: { netto, steuer, rundung, brutto }, pdfName, xmlName }>}
 */
export async function aboDateien(data, { pdfDatum = new Date(`${data.date}T12:00:00Z`) } = {}) {
  const s = verkaeuferEinstellungen();
  const storno = data.kind === 'storno';
  const am = storno ? data.abo?.erstattetAm : data.abo?.bezahltAm;
  if (!isValidIsoDate(am)) throw new TypeError('aboDateien: Zahlungsdatum fehlt');
  const betraege = betraegeVon(data);
  const pruefSettings = { ...s, company: { ...s.company, iban: PLATZHALTER_IBAN } };
  const context = { others: [], today: data.date };
  const zahlung = {
    betragCents: betraege.brutto,
    hinweis: storno ? 'Erstattung über Stripe' : 'Bezahlt über Stripe',
    bedingungen: storno ? `Erstattet über Stripe am ${formatDate(am)}.` : `Bezahlt über Stripe am ${formatDate(am)}. Es ist nichts mehr zu zahlen.`,
  };
  const xml = zahlungEintragen(toCII(data, pruefSettings, { profile: 'xrechnung', context }), zahlung);
  const eingebettet = zahlungEintragen(toCII(data, pruefSettings, { profile: 'en16931', context }), zahlung);

  const view = ansichtBezahlt(buildInvoiceView(data, s, invoiceTotals(data, s), designVon(s)), { storno, betragCents: betraege.brutto, am });
  const { fonts, icc } = await ressourcenLaden();
  const pdf = await createInvoicePdf(view, { fonts, logo: null, date: pdfDatum, iccProfile: icc, einvoice: { xml: eingebettet, conformance: 'EN 16931' } });
  return {
    xml: Buffer.from(xml, 'utf8'),
    pdf: Buffer.from(pdf.buffer, pdf.byteOffset, pdf.byteLength),
    betraege,
    pdfName: `${data.number}.pdf`,
    xmlName: `${data.number}.xml`,
  };
}

// ---------------------------------------------------------------------------------------------
// Datenbank
// ---------------------------------------------------------------------------------------------

/** fn(conn) in einer Transaktion: db ist ein Pool (neue Transaktion) oder schon eine Verbindung in einer. */
const mitTransaktion = (db, fn) => (typeof db?.getConnection === 'function' ? inTransaktion(db, fn) : fn(db));

/** Nächste laufende Nummer des Jahres (Zeile gesperrt bis zum Ende der Transaktion, keine Lücken). */
export async function naechsteNummer(conn, jahr) {
  await conn.query('INSERT INTO billing_counters (year, last) VALUES (?, 0) ON DUPLICATE KEY UPDATE year = year', [jahr]);
  const [[z]] = await conn.query('SELECT last FROM billing_counters WHERE year = ? FOR UPDATE', [jahr]);
  const naechste = Number(z.last) + 1;
  await conn.query('UPDATE billing_counters SET last = ? WHERE year = ?', [naechste, jahr]);
  return nummerFormatieren(jahr, naechste);
}

async function kontoLesen(conn, userId) {
  const [[u]] = await conn.query('SELECT id, email, locale FROM users WHERE id = ?', [userId]);
  const [[abo]] = await conn.query('SELECT plan, intervall, founder, billing, stripe_customer_id FROM subscriptions WHERE user_id = ?', [userId]);
  return { user: u ?? null, abo: abo ? { ...abo, billing: jsonLesen(abo.billing) } : null };
}

const istDoppelt = (err) => err?.code === 'ER_DUP_ENTRY' || err?.errno === 1062;

async function speichern(conn, z) {
  await conn.query(
    `INSERT INTO billing_invoices (id, user_id, number, kind, stripe_invoice_id, stripe_refund_id, issue_date,
       period_start, period_end, net_cents, tax_cents, gross_cents, currency, buyer, data, xml, pdf, xml_sha256, pdf_sha256)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'EUR', ?, ?, ?, ?, ?, ?)`,
    [z.id, z.userId, z.nummer, z.art, z.stripeInvoiceId, z.stripeRefundId, z.datum, z.von, z.bis,
      z.betraege.netto, z.betraege.steuer, z.betraege.brutto, JSON.stringify(z.kaeufer), JSON.stringify(z.data),
      z.dateien.xml, z.dateien.pdf, sha256Hex(z.dateien.xml), sha256Hex(z.dateien.pdf)]);
}

/**
 * Rechnung zu einer bezahlten Stripe-Rechnung (invoice.paid). Idempotent über stripe_invoice_id.
 * Nummer SW-<Jahr>-<00001> fortlaufend je Kalenderjahr (Berlin), vergeben in derselben Transaktion wie
 * das Speichern: Schlägt etwas fehl, wird die Nummer nicht verbraucht.
 * gross_cents = Rechnungsbetrag (BT-112 + BT-114) = bezahlter Betrag; net_cents + tax_cents kann 1 Cent
 * darunter liegen (Rundungsbetrag).
 * @param db  Pool oder Verbindung in einer Transaktion
 * @returns {Promise<{ id, nummer, neu: boolean }|null>}  null bei 0-€-Rechnungen (z. B. Testphase im Abo)
 */
export async function aboRechnungErstellen(db, { userId, stripeInvoice, jetzt = new Date() }) {
  const inv = stripeInvoice;
  if (!inv || typeof inv.id !== 'string' || !inv.id) throw new TypeError('aboRechnungErstellen: Stripe-Rechnung fehlt');
  if (String(inv.currency ?? 'eur').toLowerCase() !== 'eur') throw new Error(`Abo-Rechnung: Währung ${inv.currency} wird nicht unterstützt`);
  const brutto = Number.isSafeInteger(inv.amount_paid) ? inv.amount_paid : inv.total;
  if (!Number.isSafeInteger(brutto) || brutto < 0) throw new TypeError('aboRechnungErstellen: Betrag fehlt');
  if (brutto === 0) return null;

  try {
    return await mitTransaktion(db, async (conn) => {
      const [[schon]] = await conn.query("SELECT id, number FROM billing_invoices WHERE stripe_invoice_id = ? AND kind = 'rechnung'", [inv.id]);
      if (schon) return { id: schon.id, nummer: schon.number, neu: false };
      const { user, abo } = await kontoLesen(conn, userId);
      if (!user) throw anfragefehler(404, 'not_found', 'Konto nicht gefunden.');

      const datum = berlinTag(jetzt);
      const bezahltAm = Number(inv.status_transitions?.paid_at) > 0 ? berlinTag(inv.status_transitions.paid_at) : datum;
      const kaeufer = kaeuferAus({ billing: abo?.billing, stripeInvoice: inv, kontoEmail: user.email, kundennummer: userId });
      const { items, zeitraum } = positionenAus(inv, brutto, abo);
      const nummer = await naechsteNummer(conn, Number(datum.slice(0, 4)));
      const data = aboRechnungDaten({ nummer, datum, kaeufer, items, zeitraum, bezahltAm, stripe: { invoiceId: inv.id, invoiceNumber: inv.number ?? null } });
      const dateien = await aboDateien(data, { pdfDatum: jetzt });
      if (dateien.betraege.brutto !== brutto) throw new Error(`Abo-Rechnung: Betrag ${dateien.betraege.brutto} statt ${brutto}`);
      const id = ulid(jetzt.getTime());
      await speichern(conn, {
        id, userId, nummer, art: 'rechnung', stripeInvoiceId: inv.id, stripeRefundId: null, datum,
        von: zeitraum?.von ?? null, bis: zeitraum?.bis ?? null, betraege: dateien.betraege, kaeufer, data, dateien,
      });
      return { id, nummer, neu: true };
    });
  } catch (err) {
    if (!istDoppelt(err)) throw err;
    // Gleichzeitig schon angelegt (Webhook doppelt zugestellt): die vorhandene Rechnung zurückgeben
    const [[z]] = await db.query(
      "SELECT id, number FROM billing_invoices WHERE stripe_invoice_id = ? AND kind = 'rechnung'", [inv.id]);
    if (!z) throw err;
    return { id: z.id, nummer: z.number, neu: false };
  }
}

/**
 * Stornorechnung bzw. Rechnungskorrektur zu einer Erstattung (charge.refunded). Idempotent über refund.id.
 * Mehrere Teilerstattungen sind möglich, zusammen höchstens der Rechnungsbetrag.
 * Gespeichert mit stripe_invoice_id = NULL (uq_billing_stripe erlaubt nur ein Storno je Stripe-Rechnung);
 * der Bezug steht in data.reference (Originalnummer) und data.abo.stripeInvoiceId.
 * @param refund  Stripe-Refund { id, amount, currency, created }
 * @returns {Promise<{ id, nummer, neu: boolean }>}
 * @throws 409 invoice_missing (Originalrechnung noch nicht da, Stripe stellt später erneut zu), 409 refund_too_high
 */
export async function aboStornoErstellen(db, { userId, stripeInvoiceId, refund, jetzt = new Date() }) {
  if (!refund || typeof refund.id !== 'string' || !refund.id) throw new TypeError('aboStornoErstellen: Erstattung fehlt');
  if (!Number.isSafeInteger(refund.amount) || refund.amount <= 0) throw new TypeError('aboStornoErstellen: Betrag fehlt');
  if (String(refund.currency ?? 'eur').toLowerCase() !== 'eur') throw new Error(`Abo-Storno: Währung ${refund.currency} wird nicht unterstützt`);
  const vorhanden = async (conn) => {
    const [[z]] = await conn.query('SELECT id, number FROM billing_invoices WHERE stripe_refund_id = ?', [refund.id]);
    return z ? { id: z.id, nummer: z.number, neu: false } : null;
  };
  try {
    return await mitTransaktion(db, async (conn) => {
      const schon = await vorhanden(conn);
      if (schon) return schon;
      const [[orig]] = await conn.query(
        "SELECT id, number, data, buyer, gross_cents FROM billing_invoices WHERE stripe_invoice_id = ? AND kind = 'rechnung' AND user_id = ? FOR UPDATE",
        [stripeInvoiceId, userId]);
      if (!orig) throw anfragefehler(409, 'invoice_missing', 'Zu dieser Erstattung gibt es noch keine Abo-Rechnung.');
      const original = jsonLesen(orig.data);
      const [stornos] = await conn.query("SELECT gross_cents, data FROM billing_invoices WHERE user_id = ? AND kind = 'storno'", [userId]);
      const bisher = stornos.map((z) => ({ brutto: Number(z.gross_cents), data: jsonLesen(z.data) }))
        .filter((z) => z.data?.reference?.number === orig.number).reduce((s, z) => s + z.brutto, 0);
      if (bisher + refund.amount > Number(orig.gross_cents)) {
        throw anfragefehler(409, 'refund_too_high', `Die Erstattungen übersteigen den Betrag der Rechnung ${orig.number}.`);
      }
      const datum = berlinTag(jetzt);
      const erstattetAm = Number(refund.created) > 0 ? berlinTag(refund.created) : datum;
      const nummer = await naechsteNummer(conn, Number(datum.slice(0, 4)));
      const data = aboStornoDaten(original, { nummer, datum, betragCents: refund.amount, erstattetAm, refundId: refund.id, bisherErstattet: bisher });
      const dateien = await aboDateien(data, { pdfDatum: jetzt });
      if (dateien.betraege.brutto !== refund.amount) throw new Error(`Abo-Storno: Betrag ${dateien.betraege.brutto} statt ${refund.amount}`);
      const id = ulid(jetzt.getTime());
      await speichern(conn, {
        id, userId, nummer, art: 'storno', stripeInvoiceId: null, stripeRefundId: refund.id, datum,
        von: original.serviceFrom || null, bis: original.serviceTo || original.serviceFrom || null,
        betraege: dateien.betraege, kaeufer: jsonLesen(orig.buyer), data, dateien,
      });
      return { id, nummer, neu: true };
    });
  } catch (err) {
    if (!istDoppelt(err)) throw err;
    const z = await vorhanden(db);
    if (!z) throw err;
    return z;
  }
}

/** Liste der eigenen Abo-Rechnungen (ohne Dateien), neueste zuerst. Für GET /api/abo und den DSGVO-Export. */
export async function aboRechnungenListe(db, userId) {
  const [zeilen] = await db.query(
    `SELECT id, number, kind, issue_date, period_start, period_end, net_cents, tax_cents, gross_cents, currency, sent_at
       FROM billing_invoices WHERE user_id = ? ORDER BY issue_date DESC, number DESC`, [userId]);
  const tag = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
  return zeilen.map((z) => ({
    id: z.id,
    nummer: z.number,
    art: z.kind,
    datum: tag(z.issue_date),
    zeitraumVon: tag(z.period_start),
    zeitraumBis: tag(z.period_end),
    nettoCents: Number(z.net_cents),
    steuerCents: Number(z.tax_cents),
    bruttoCents: Number(z.gross_cents),
    waehrung: z.currency,
    versendetAm: z.sent_at instanceof Date ? z.sent_at.toISOString() : z.sent_at ?? null,
  }));
}

// ---------------------------------------------------------------------------------------------
// Mail
// ---------------------------------------------------------------------------------------------

const MAILTEXTE = {
  de: {
    rechnung: (n) => ({ subject: `Deine Rechnung ${n} von Saldwell`, absaetze: ['Hallo,', `vielen Dank für dein Abo. Im Anhang findest du deine Rechnung ${n} als PDF (ZUGFeRD) und als XRechnung.`, 'Der Betrag ist schon über Stripe bezahlt. Du musst nichts weiter tun.'] }),
    storno: (n, ref) => ({ subject: `Deine Rechnungskorrektur ${n} von Saldwell`, absaetze: ['Hallo,', `im Anhang findest du die Rechnungskorrektur ${n} zur Rechnung ${ref} als PDF (ZUGFeRD) und als XRechnung.`, 'Die Erstattung läuft über Stripe auf dein Zahlungsmittel.'] }),
    nach: 'Alle Rechnungen findest du auch in deinem Konto unter „Tarif und Abo“. Fragen? Antworte einfach auf diese E-Mail.',
    gruss: ['Viele Grüße', 'Dein Saldwell-Team'],
  },
  en: {
    rechnung: (n) => ({ subject: `Your Saldwell invoice ${n}`, absaetze: ['Hello,', `thank you for your subscription. Attached is your invoice ${n} as PDF (ZUGFeRD) and as XRechnung.`, 'The amount has already been paid via Stripe. There is nothing else to do.'] }),
    storno: (n, ref) => ({ subject: `Your Saldwell credit note ${n}`, absaetze: ['Hello,', `attached is the credit note ${n} for invoice ${ref} as PDF (ZUGFeRD) and as XRechnung.`, 'The refund goes back to your payment method via Stripe.'] }),
    nach: 'You can also find all invoices in your account under “Plan and subscription”. Questions? Simply reply to this email.',
    gruss: ['Best regards', 'Your Saldwell team'],
  },
  tr: {
    rechnung: (n) => ({ subject: `Saldwell faturan ${n}`, absaetze: ['Merhaba,', `aboneliğin için teşekkürler. ${n} numaralı faturanı ekte PDF (ZUGFeRD) ve XRechnung olarak bulabilirsin.`, 'Tutar Stripe üzerinden zaten ödendi. Başka bir şey yapmana gerek yok.'] }),
    storno: (n, ref) => ({ subject: `Saldwell fatura düzeltmen ${n}`, absaetze: ['Merhaba,', `${ref} numaralı faturaya ait ${n} numaralı düzeltme faturasını ekte PDF (ZUGFeRD) ve XRechnung olarak bulabilirsin.`, 'İade Stripe üzerinden ödeme yöntemine yapılır.'] }),
    nach: 'Tüm faturalarını hesabında „Tarife ve abonelik“ altında da bulabilirsin. Sorun mu var? Bu e-postayı yanıtlaman yeterli.',
    gruss: ['Sevgiler', 'Saldwell ekibi'],
  },
};
const FUSSZEILE = 'Saldwell by Surhay.Design';

/** Mail zu einer Abo-Rechnung: { subject, text, html } in de/en/tr. */
export function aboRechnungsMail({ locale, nummer, art = 'rechnung', bezug = '' }) {
  const sprache = spracheVon(locale);
  const t = MAILTEXTE[sprache];
  const { subject, absaetze } = art === 'storno' ? t.storno(nummer, bezug) : t.rechnung(nummer);
  const alle = [...absaetze, t.nach];
  const absatz = (s) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#1f2933">${escapeHtml(s)}</p>`;
  const html = [
    '<!doctype html>',
    `<html lang="${sprache}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>`,
    '<body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif">',
    '<div style="max-width:560px;margin:0 auto;padding:24px 16px">',
    '<div style="background:#ffffff;border-radius:8px;padding:28px 24px">',
    '<p style="margin:0 0 20px;font-size:20px;font-weight:bold;color:#1f2933">Saldwell</p>',
    ...alle.map(absatz),
    `<p style="margin:0;font-size:15px;line-height:1.5;color:#1f2933">${t.gruss.map(escapeHtml).join('<br>')}</p>`,
    '</div>',
    `<p style="margin:16px 0 0;font-size:12px;color:#7b8794;text-align:center">${escapeHtml(FUSSZEILE)}</p>`,
    '</div></body></html>',
  ].join('\n');
  const text = `${[...alle, t.gruss.join('\n'), FUSSZEILE].join('\n\n')}\n`;
  return { subject, text, html };
}

/**
 * Schickt die Abo-Rechnung (PDF und XML im Anhang) an buyer.email bzw. die Konto-E-Mail, Sprache nach
 * users.locale, und setzt sent_at. Schon versendete Rechnungen gehen nur mit { erneut: true } noch einmal raus
 * (Webhook-Wiederholungen schicken so keine doppelten Mails).
 * @returns {Promise<{ gesendet: boolean, an: string|null }>}
 */
export async function aboRechnungSenden(db, mailer, id, { erneut = false } = {}) {
  const [[z]] = await db.query(
    `SELECT b.id, b.number, b.kind, b.buyer, b.data, b.xml, b.pdf, b.sent_at, u.email, u.locale
       FROM billing_invoices b LEFT JOIN users u ON u.id = b.user_id WHERE b.id = ?`, [id]);
  if (!z) throw anfragefehler(404, 'not_found', 'Nicht gefunden.');
  if (z.sent_at && !erneut) return { gesendet: false, an: null };
  const buyer = jsonLesen(z.buyer) ?? {};
  const an = [buyer.email, z.email].find((e) => isValidEmail(e));
  if (!an) throw anfragefehler(409, 'no_recipient', 'Für diese Rechnung ist keine E-Mail-Adresse bekannt.');
  const data = jsonLesen(z.data) ?? {};
  const mail = aboRechnungsMail({ locale: z.locale, nummer: z.number, art: z.kind, bezug: data.reference?.number ?? '' });
  await mailer.send({
    to: an,
    ...mail,
    replyTo: 'kontakt@saldwell.com',
    attachments: [
      { filename: `${z.number}.pdf`, content: Buffer.from(z.pdf), contentType: 'application/pdf' },
      { filename: `${z.number}.xml`, content: Buffer.from(z.xml), contentType: 'application/xml' },
    ],
  });
  await db.query('UPDATE billing_invoices SET sent_at = CURRENT_TIMESTAMP(3) WHERE id = ?', [id]);
  return { gesendet: true, an };
}

// ---------------------------------------------------------------------------------------------
// Routen
// ---------------------------------------------------------------------------------------------

/**
 * GET /api/abo/rechnungen/:id/pdf und /xml: nur eigene Rechnungen (user_id der angemeldeten Person),
 * sonst 404. Auch für Mitarbeiter-Konten und ohne aktive Firma (die Rechnung gehört der Person).
 */
export async function aboRechnungRouten(app, { pool }) {
  const laden = async (request, spalte) => {
    const id = String(request.params.id ?? '');
    if (!ULID_MUSTER.test(id)) throw anfragefehler(404, 'not_found', 'Nicht gefunden.');
    const [[z]] = await pool.query(`SELECT number, ${spalte} AS datei FROM billing_invoices WHERE id = ? AND user_id = ?`,
      [id, request.konto.user.id]);
    if (!z) throw anfragefehler(404, 'not_found', 'Nicht gefunden.');
    return z;
  };
  const senden = (reply, z, typ, endung) => reply
    .header('Content-Disposition', anhangKopf(`${z.number}.${endung}`))
    .header('Cache-Control', 'private, no-store')
    .header('Content-Length', z.datei.length)
    .type(typ)
    .send(Buffer.from(z.datei));
  app.get('/api/abo/rechnungen/:id/pdf', { preHandler: requireAnmeldung }, async (request, reply) =>
    senden(reply, await laden(request, 'pdf'), 'application/pdf', 'pdf'));
  app.get('/api/abo/rechnungen/:id/xml', { preHandler: requireAnmeldung }, async (request, reply) =>
    senden(reply, await laden(request, 'xml'), 'application/xml; charset=utf-8', 'xml'));
}

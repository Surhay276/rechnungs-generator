/**
 * Beispiel-Abo-Rechnungen von Saldwell (TP24) für den KoSIT-Validator (XRechnung 3.0, CII) und veraPDF
 * (ZUGFeRD-PDF, PDF/A-3b). Erzeugt mit server/abo/rechnung.js, also genau so wie am Server.
 * Getrennt von scripts/xrechnung-samples.mjs, damit die Referenz-Hashes der Gratis-App
 * (npm run check:app) unverändert bleiben. Dateien heißen abo_*.xml bzw. zugferd/abo_*.pdf und können
 * in denselben Ordner wie die übrigen Beispiele geschrieben werden (die CI zählt alle Dateien).
 *
 * Aufruf: node scripts/abo-rechnung-samples.mjs <zielordner> [--pdf]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  kaeuferAus, positionenAus, aboRechnungDaten, aboStornoDaten, aboDateien,
} from '../server/abo/rechnung.js';
import { PREISE, lookupKey } from '../server/abo/preise.js';

const out = process.argv[2] ?? 'xrechnung-out';
const withPdf = process.argv.includes('--pdf');
mkdirSync(out, { recursive: true });
if (withPdf) mkdirSync(join(out, 'zugferd'), { recursive: true });

const sek = (iso) => Math.floor(Date.parse(iso) / 1000);
const KUNDE = '01KBSAMPLE0000000000000001';

/** Stripe-Rechnung wie im Webhook invoice.paid (nur die Felder, die rechnung.js liest). */
function stripeRechnung({ plan, intervall, gruender = false, brutto, start, ende, kunde = {}, lines = null }) {
  return {
    id: `in_beispiel_${plan}_${intervall}${gruender ? '_g' : ''}`,
    object: 'invoice',
    number: 'ABCD1234-0001',
    currency: 'eur',
    amount_paid: brutto,
    total: brutto,
    status: 'paid',
    status_transitions: { paid_at: sek(start) + 60 },
    customer_name: kunde.name ?? 'Erika Mustermann',
    customer_email: kunde.email ?? 'erika@example.com',
    customer_address: kunde.address ?? { line1: 'Heidestraße 17', line2: null, postal_code: '51147', city: 'Köln', state: null, country: 'DE' },
    customer_tax_ids: kunde.taxIds ?? [],
    parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_beispiel', metadata: { plan, intervall, gruender: String(gruender) } } },
    lines: {
      object: 'list',
      data: lines ?? [{
        id: 'il_beispiel',
        amount: brutto,
        currency: 'eur',
        period: { start: sek(start), end: sek(ende) },
        pricing: { type: 'price_details', price_details: { price: 'price_beispiel', product: 'prod_beispiel' }, unit_amount_decimal: String(brutto) },
        price: { lookup_key: lookupKey(plan, intervall, gruender) },
        parent: { type: 'subscription_item_details', subscription_item_details: { proration: false, subscription: 'sub_beispiel' } },
        quantity: 1,
      }],
    },
  };
}

function rechnung(nummer, datum, inv, billing = null) {
  const kaeufer = kaeuferAus({ billing, stripeInvoice: inv, kontoEmail: 'konto@example.com', kundennummer: KUNDE });
  const { items, zeitraum } = positionenAus(inv, inv.amount_paid, null);
  return aboRechnungDaten({ nummer, datum, kaeufer, items, zeitraum, bezahltAm: datum, stripe: { invoiceId: inv.id, invoiceNumber: inv.number } });
}

const beispiele = {};
let lfd = 0;
const nr = () => `SW-2026-${String(++lfd).padStart(5, '0')}`;

// Alle 8 Preise (Plus/Pro, Monat/Jahr, normal/Gründerpreis), Verbraucher in Köln
for (const plan of ['plus', 'pro']) {
  for (const intervall of ['monat', 'jahr']) {
    for (const gruender of [false, true]) {
      const brutto = PREISE[plan][intervall][gruender ? 'gruender' : 'normal'];
      const ende = intervall === 'monat' ? '2027-01-05T09:30:00Z' : '2027-12-05T09:30:00Z';
      const inv = stripeRechnung({ plan, intervall, gruender, brutto, start: '2026-12-05T09:30:00Z', ende });
      beispiele[`abo_${plan}_${intervall}_${gruender ? 'gruender' : 'normal'}`] = rechnung(nr(), '2026-12-05', inv);
    }
  }
}

// Unternehmer mit deutscher USt-IdNr. (Firma aus der Rechnungsanschrift, Steuer-ID aus Stripe)
beispiele.abo_unternehmer_ustid = rechnung(nr(), '2026-12-05',
  stripeRechnung({
    plan: 'pro', intervall: 'jahr', brutto: PREISE.pro.jahr.normal, start: '2026-12-05T09:30:00Z', ende: '2027-12-05T09:30:00Z',
    kunde: { name: 'Max Mustermann', email: 'buchhaltung@muster-gmbh.de', taxIds: [{ type: 'eu_vat', value: 'DE136695976' }], address: { line1: 'Friedrichstraße 123', line2: '3. OG', postal_code: '10117', city: 'Berlin', country: 'DE' } },
  }),
  { firma: 'Muster Software GmbH', name: 'Max Mustermann', email: 'buchhaltung@muster-gmbh.de' });

// Verbraucher ohne Firma, Anschrift nur aus subscriptions.billing (Stripe-Rechnung ohne Anschrift)
beispiele.abo_verbraucher = rechnung(nr(), '2026-12-05',
  stripeRechnung({ plan: 'plus', intervall: 'monat', brutto: PREISE.plus.monat.normal, start: '2026-12-05T09:30:00Z', ende: '2027-01-05T09:30:00Z', kunde: { address: null, name: null } }),
  { name: 'Ayşe Yılmaz', strasse: 'Sonnenallee 50', plz: '12045', ort: 'Berlin', land: 'DE', email: 'ayse@example.com' });

// Tarifwechsel Plus → Pro mitten im Monat: anteilige Gutschrift und anteilige Belastung
beispiele.abo_tarifwechsel = rechnung(nr(), '2026-12-20',
  stripeRechnung({
    plan: 'pro', intervall: 'monat', brutto: 498, start: '2026-12-20T08:00:00Z', ende: '2027-01-05T09:30:00Z',
    lines: [
      { amount: -464, period: { start: sek('2026-12-20T08:00:00Z'), end: sek('2027-01-05T09:30:00Z') }, price: { lookup_key: 'saldwell_plus_monat' }, parent: { subscription_item_details: { proration: true } } },
      { amount: 962, period: { start: sek('2026-12-20T08:00:00Z'), end: sek('2027-01-05T09:30:00Z') }, price: { lookup_key: 'saldwell_pro_monat' }, parent: { subscription_item_details: { proration: true } } },
    ],
  }));

// Storno in voller Höhe und Teilerstattung (Rechnungskorrektur) zur Plus-Monatsrechnung
const original = beispiele.abo_plus_monat_normal;
beispiele.abo_storno = aboStornoDaten(original, { nummer: nr(), datum: '2026-12-08', betragCents: PREISE.plus.monat.normal, erstattetAm: '2026-12-08', refundId: 're_beispiel_voll' });
beispiele.abo_teilerstattung = aboStornoDaten(original, { nummer: nr(), datum: '2026-12-08', betragCents: 300, erstattetAm: '2026-12-08', refundId: 're_beispiel_teil' });

for (const [name, data] of Object.entries(beispiele)) {
  const d = await aboDateien(data, { pdfDatum: new Date('2026-12-05T10:00:00Z') });
  writeFileSync(join(out, `${name}.xml`), d.xml);
  if (withPdf) writeFileSync(join(out, 'zugferd', `${name}.pdf`), d.pdf);
  const b = d.betraege;
  console.log(`✓ ${name} (${data.number}): netto ${b.netto} + USt ${b.steuer} + Rundung ${b.rundung} = ${b.brutto} Cent`);
}

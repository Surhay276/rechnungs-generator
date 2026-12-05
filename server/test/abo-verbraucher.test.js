// Verbraucherrecht im Abo (Phase I, TP25), ohne Datenbank: Kündigung mit Monatsfrist nach § 309 Nr. 9 BGB
// (Fristen, anteilige Erstattung, Stripe-Aufrufe per gefälschtem fetch) und Vertragsbestätigung nach § 312f BGB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  monatSpaeter, erstattungCent, monatsKuendigungMoeglich, verbraucherKuendigen, VERLAENGERT_AB_TAGEN,
} from '../abo/kuendigung.js';
import { stripeAnfrage } from '../abo/stripe.js';
import { bestellBestaetigungMail, monatsKuendigungMail, vertragEingangMail, AGB_FASSUNG } from '../abo/vorlagen.js';
import { fakeStripe, stripeAbo, TEST_ENV } from './abo-hilfen.js';

const TAG = 86400;
const sek = (iso) => Math.floor(Date.parse(iso) / 1000);

test('monatSpaeter: gleicher Tag im Folgemonat, Monatsende gekürzt', () => {
  assert.equal(monatSpaeter(new Date('2026-12-05T10:00:00Z')).toISOString(), '2027-01-05T10:00:00.000Z');
  assert.equal(monatSpaeter(new Date('2027-01-31T08:00:00Z')).toISOString(), '2027-02-28T08:00:00.000Z');
  assert.equal(monatSpaeter(new Date('2028-01-31T08:00:00Z')).toISOString(), '2028-02-29T08:00:00.000Z');
});

test('erstattungCent: anteilig, ganzzahlig, zugunsten der Kundin aufgerundet, nie mehr als bezahlt', () => {
  assert.equal(erstattungCent(3600, 0, 360, 120), 2400); // glatt
  assert.equal(erstattungCent(3599, 0, 365, 100), 2613); // 3599 * 265 / 365 = 2612,97… → 2613
  assert.equal(erstattungCent(100, 0, 3, 1), 67); // 66,67 → 67 (aufgerundet)
  assert.equal(erstattungCent(3599, 0, 365, 365), 0);
  assert.equal(erstattungCent(3599, 0, 365, 400), 0);
  assert.equal(erstattungCent(3599, 100, 465, 0), 3599); // Ende vor Periodenbeginn: höchstens alles
  assert.equal(erstattungCent(0, 0, 365, 10), 0);
  assert.equal(erstattungCent(3599, 10, 10, 5), 0);
});

/** Jahresabo, das sich am beginn verlängert hat (Start ein Jahr davor). */
function verlaengertesJahresabo({ beginn = sek('2026-10-01T00:00:00Z'), erstesJahr = false, ...rest } = {}) {
  return stripeAbo({
    key: 'saldwell_plus_jahr_gruender',
    startDate: erstesJahr ? beginn : beginn - 365 * TAG,
    beginn,
    ende: beginn + 365 * TAG,
    ...rest,
  });
}

test('monatsKuendigungMoeglich: nur Verbraucher, Jahresabo, schon verlängert, laufend', () => {
  const sub = verlaengertesJahresabo();
  assert.equal(monatsKuendigungMoeglich(sub, { business: 0, intervall: 'jahr' }), true);
  assert.equal(monatsKuendigungMoeglich(sub, { business: null, intervall: 'jahr' }), true);
  assert.equal(monatsKuendigungMoeglich(sub, { business: 1, intervall: 'jahr' }), false);
  assert.equal(monatsKuendigungMoeglich(sub, { business: 0, intervall: 'monat' }), false);
  assert.equal(monatsKuendigungMoeglich(verlaengertesJahresabo({ erstesJahr: true }), { business: 0, intervall: 'jahr' }), false);
  assert.equal(monatsKuendigungMoeglich({ ...sub, status: 'canceled' }, { business: 0, intervall: 'jahr' }), false);
  // knapp unter der Schwelle: noch erstes Jahr
  const knapp = { ...sub, start_date: sub.items.data[0].current_period_start - (VERLAENGERT_AB_TAGEN - 1) * TAG };
  assert.equal(monatsKuendigungMoeglich(knapp, { business: 0, intervall: 'jahr' }), false);
});

function stripeMit(routen) {
  const fake = fakeStripe(routen);
  const stripe = (m, p, params, extra = {}) => stripeAnfrage({ secretKey: TEST_ENV.STRIPE_SECRET_KEY }, m, p, params, { fetch: fake.fetch, ...extra });
  return { fake, stripe };
}

const ROUTEN = {
  'POST /v1/subscriptions/:id': (a) => ({ id: a.pfad.split('/').pop(), cancel_at: Number(a.params.cancel_at) }),
  'GET /v1/invoices': () => ({ data: [{ id: 'in_jahr', amount_paid: 3599 }] }),
  'GET /v1/invoice_payments': () => ({ data: [{ id: 'inpay_1', status: 'paid', payment: { type: 'payment_intent', payment_intent: 'pi_jahr' } }] }),
  'POST /v1/refunds': (a) => ({ id: 're_309', amount: Number(a.params.amount) }),
};

test('verbraucherKuendigen: cancel_at = Erklärung + 1 Monat ohne Proration, Erstattung für den Rest', async () => {
  const sub = verlaengertesJahresabo();
  const { fake, stripe } = stripeMit(ROUTEN);
  const erklaert = new Date('2026-12-05T10:00:00Z');
  const r = await verbraucherKuendigen(stripe, sub, erklaert, { business: 0, intervall: 'jahr' });
  const ende = sek('2027-01-05T10:00:00Z');
  assert.equal(r.endetAm.toISOString(), '2027-01-05T10:00:00.000Z');
  const post = fake.aufrufe.find((a) => a.method === 'POST' && a.pfad === `/v1/subscriptions/${sub.id}`);
  assert.equal(post.params.cancel_at, String(ende));
  assert.equal(post.params.proration_behavior, 'none');
  assert.equal(post.params.cancel_at_period_end, undefined);
  assert.equal(post.kopf['Idempotency-Key'], `saldwell-309-ende-${sub.id}-${ende}`);
  const inv = fake.aufrufe.find((a) => a.pfad === '/v1/invoices');
  assert.equal(inv.params.subscription, sub.id);
  assert.equal(inv.params.status, 'paid');
  const refund = fake.aufrufe.find((a) => a.pfad === '/v1/refunds');
  const pBeginn = sub.items.data[0].current_period_start;
  const pEnde = sub.items.data[0].current_period_end;
  const erwartet = erstattungCent(3599, pBeginn, pEnde, ende);
  assert.ok(erwartet > 0 && erwartet < 3599);
  assert.equal(refund.params.amount, String(erwartet));
  assert.equal(refund.params.payment_intent, 'pi_jahr');
  assert.equal(refund.params.reason, 'requested_by_customer');
  assert.equal(refund.params['metadata[grund]'], 'kuendigung_309_nr9');
  assert.equal(refund.kopf['Idempotency-Key'], `saldwell-309-erstattung-${sub.id}-${ende}`);
  assert.deepEqual({ cent: r.erstattetCent, fehler: r.erstattungFehler, id: r.refundId }, { cent: erwartet, fehler: false, id: 're_309' });
});

test('verbraucherKuendigen: greift nicht (Unternehmer, Monat, erstes Jahr, Ende ohnehin früher, schon erledigt)', async () => {
  const erklaert = new Date('2026-12-05T10:00:00Z');
  const { fake, stripe } = stripeMit(ROUTEN);
  const v = { business: 0, intervall: 'jahr' };
  assert.equal(await verbraucherKuendigen(stripe, verlaengertesJahresabo(), erklaert, { business: 1, intervall: 'jahr' }), null);
  assert.equal(await verbraucherKuendigen(stripe, verlaengertesJahresabo(), erklaert, { business: 0, intervall: 'monat' }), null);
  assert.equal(await verbraucherKuendigen(stripe, verlaengertesJahresabo({ erstesJahr: true }), erklaert, v), null);
  // Laufzeitende in drei Wochen: das normale Ende kommt früher
  const bald = verlaengertesJahresabo({ beginn: sek('2025-12-26T00:00:00Z') });
  assert.equal(await verbraucherKuendigen(stripe, bald, erklaert, v), null);
  // cancel_at schon gesetzt (zweite Zustellung, eigenes Update)
  const erledigt = verlaengertesJahresabo({ cancelAt: sek('2027-01-05T10:00:00Z') });
  assert.equal(await verbraucherKuendigen(stripe, erledigt, erklaert, v), null);
  assert.equal(fake.aufrufe.length, 0);
});

test('verbraucherKuendigen: Erstattung scheitert → Ende bleibt, Fehler gemeldet und geloggt', async () => {
  const { fake, stripe } = stripeMit({ ...ROUTEN, 'POST /v1/refunds': { status: 400, body: { error: { message: 'nope' } } } });
  const fehler = [];
  const r = await verbraucherKuendigen(stripe, verlaengertesJahresabo(), new Date('2026-12-05T10:00:00Z'),
    { business: 0, intervall: 'jahr' }, { log: { error: (o, m) => fehler.push(m) } });
  assert.equal(r.erstattungFehler, true);
  assert.equal(r.erstattetCent, 0);
  assert.equal(fehler.length, 1);
  assert.ok(fake.aufrufe.some((a) => a.method === 'POST' && a.pfad.startsWith('/v1/subscriptions/')));
});

const ORIGIN = 'https://app.example.test';
const basis = {
  appOrigin: ORIGIN, plan: 'plus', intervall: 'jahr', preisCent: 3599,
  beginn: new Date('2026-12-05T10:00:00Z'), verlaengerung: new Date('2027-12-05T10:00:00Z'),
};

test('Vertragsbestätigung (Verbraucher, DE): Angaben, Links, Widerrufsbelehrung mit Formular, AGB als Anhang', () => {
  const m = bestellBestaetigungMail({ ...basis, locale: 'de', verbraucher: true, sofortBeginn: true });
  assert.match(m.subject, /Saldwell Plus: Vertragsbestätigung/);
  for (const teil of [
    'Tarif: Saldwell Plus', 'Preis: 35,99 € pro Jahr inkl. 19 % USt.', 'Zahlweise: jährlich im Voraus', 'Beginn: 05.12.2026',
    'verlängert sich automatisch', 'Nächste Verlängerung: 05.12.2027', `${ORIGIN}/konto/kuendigen.html`, `${ORIGIN}/konto/widerrufen.html`,
    'Frist von einem Monat', 'Bestellt als: Verbraucher', 'sofort beginnen', 'WIDERRUFSBELEHRUNG', 'Muster-Widerrufsformular',
    'Hiermit widerrufe(n) ich/wir', 'Stand: 5. Dezember 2026',
  ]) assert.ok(m.text.includes(teil), teil);
  assert.ok(m.html.includes('Muster-Widerrufsformular'));
  assert.equal(m.attachments.length, 1);
  const [a] = m.attachments;
  assert.equal(a.filename, `Saldwell-Nutzungsbedingungen-${AGB_FASSUNG}.txt`);
  assert.equal(a.contentType, 'text/plain; charset=utf-8');
  const agb = a.content.toString('utf8');
  assert.match(agb, /Nutzungsbedingungen \(AGB\), Fassung vom 5\. Dezember 2026/);
  assert.match(agb, /Kostenpflichtige Tarife Plus und Pro/);
  // Eigene Texte ohne Gedankenstriche (die Belehrung ist Wortlaut der Website)
  const eigen = m.text.slice(0, m.text.indexOf('WIDERRUFSBELEHRUNG'));
  assert.doesNotMatch(eigen, /[–—]/);
});

test('Vertragsbestätigung (Unternehmer, Monat): ohne Widerruf und Belehrung, mit AGB', () => {
  const m = bestellBestaetigungMail({ ...basis, intervall: 'monat', preisCent: 399, locale: 'de', verbraucher: false });
  assert.ok(m.text.includes('Bestellt als: Unternehmer'));
  assert.ok(m.text.includes('Preis: 3,99 € pro Monat'));
  assert.ok(!m.text.includes('widerrufen.html'));
  assert.ok(!m.text.includes('Widerrufsbelehrung') && !m.text.includes('WIDERRUFSBELEHRUNG'));
  assert.ok(!m.text.includes('Frist von einem Monat'));
  assert.equal(m.attachments.length, 1);
});

test('Vertragsbestätigung EN/TR: übersetzte Belehrung mit Hinweis auf die verbindliche deutsche Fassung', () => {
  const en = bestellBestaetigungMail({ ...basis, locale: 'en', verbraucher: true });
  assert.match(en.subject, /contract confirmation/);
  assert.ok(en.text.includes('Model withdrawal form'));
  assert.ok(en.text.includes('Only the German version is legally binding'));
  assert.ok(en.text.includes('Ordered as: Consumer'));
  const tr = bestellBestaetigungMail({ ...basis, locale: 'tr', verbraucher: true });
  assert.ok(tr.text.includes('Örnek cayma formu'));
  assert.ok(tr.text.includes('Tüketici'));
  for (const m of [en, tr]) assert.doesNotMatch(m.text.slice(0, m.text.indexOf(m === en ? 'RIGHT OF' : 'CAYMA HAKKI B')), /[–—]/);
});

test('Eingangsbestätigung und Portal-Mail nennen Ende und Erstattung', () => {
  const ende = new Date('2027-01-05T10:00:00Z');
  const m = vertragEingangMail({
    locale: 'de', kind: 'kuendigung', daten: { name: 'Ada', email: 'a@example.test', art: 'ordentlich', zeitpunkt: 'naechstmoeglich' },
    eingegangenAm: new Date('2026-12-05T10:00:00Z'), ergebnis: { art: 'gekuendigt', endetAm: ende, erstattetCent: 2614 },
  });
  assert.match(m.text, /Dein Abo endet zum 05\.01\.2027/);
  assert.match(m.text, /26,14 €/);
  const p = monatsKuendigungMail({ locale: 'en', endetAm: ende, erstattetCent: 2614, link: `${ORIGIN}/konto/abo.html` });
  assert.match(p.text, /05\/01\/2027/);
  assert.match(p.text, /26,14 €/);
});

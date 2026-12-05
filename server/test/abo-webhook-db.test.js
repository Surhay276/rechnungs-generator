// Stripe-Webhook gegen eine echte MySQL/MariaDB (Phase H, Teil B): doppelte Events, alte Events, jeder
// Event-Typ, Tarif wird gesetzt (planAktualisieren), Rechnung wird erzeugt und verschickt, Storno bei Erstattung.
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { kontoPlugin } from '../auth/index.js';
import { rollenPlugin } from '../firmen/index.js';
import { aboPlugin } from '../abo/index.js';
import { createMemoryMailer } from '../mail/index.js';
import {
  fakeStripe, fakePlan, fakeRechnung, TEST_ENV, stripeAbo, stripeEvent, webhookSenden,
} from './abo-hilfen.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

let pool;
let app;
let stripe;
let plan;
let rechnung;
let mailer;
const nutzer = [];
const events = [];
const abos = new Map(); // id → Stripe-Abo für GET /v1/subscriptions/:id

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 6 });
  stripe = fakeStripe({
    'GET /v1/subscriptions/:id': (a) => abos.get(a.pfad.split('/').pop()),
    'GET /v1/invoice_payments': (a) => (a.params.invoice
      ? { data: [{ id: 'inpay_2', status: 'paid', payment: { type: 'payment_intent', payment_intent: `pi_von_${a.params.invoice}` } }] }
      : { data: [{ id: 'inpay_1', invoice: `in_von_${a.params['payment[payment_intent]']}` }] }),
    'POST /v1/subscriptions/:id': (a) => ({ ...abos.get(a.pfad.split('/').pop()), cancel_at: Number(a.params.cancel_at) }),
    'GET /v1/invoices': (a) => ({ data: [{ id: `in_jahr_${a.params.subscription}`, amount_paid: 3599 }] }),
    'POST /v1/refunds': (a) => ({ id: `re_309_${ulid()}`, amount: Number(a.params.amount) }),
    'GET /v1/refunds': (a) => ({ data: [{ id: `re_${a.params.charge}`, amount: 399, created: 1_765_000_000 }] }),
  });
  plan = fakePlan(pool);
  rechnung = fakeRechnung();
  mailer = createMemoryMailer();
  app = await buildApp({ logger: false, konto: false });
  await app.register(kontoPlugin, { pool, mailer: null, appOrigin: TEST_ENV.APP_ORIGIN, production: false, aufraeumen: false });
  await app.register(rollenPlugin);
  await app.register(aboPlugin, { pool, mailer, env: TEST_ENV, fetch: stripe.fetch, plan, rechnung });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  if (nutzer.length) {
    await pool.query('DELETE FROM billing_invoices WHERE user_id IN (?)', [nutzer]);
    await pool.query("DELETE FROM audit_log WHERE action = 'abo.bestaetigung' AND user_id IN (?)", [nutzer]);
    await pool.query('DELETE FROM subscriptions WHERE user_id IN (?)', [nutzer]);
    await pool.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
  }
  if (events.length) await pool.query('DELETE FROM stripe_events WHERE id IN (?)', [events]);
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

async function neuePerson(locale = 'de') {
  const userId = ulid();
  nutzer.push(userId);
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash, locale) VALUES (?, ?, ?, ?, ?)',
    [userId, `hook-${userId.toLowerCase()}@example.test`, new Date(), 'x', locale]);
  return userId;
}

function senden(event) {
  events.push(event.id);
  return webhookSenden(app, event);
}

const aboZeile = async (userId) => (await pool.query('SELECT * FROM subscriptions WHERE user_id = ?', [userId]))[0][0];
const planAufrufe = (userId) => plan.aufrufe.filter((a) => a.fn === 'planAktualisieren' && a.userId === userId).length;

/** checkout.session.completed für eine neue Person; liefert userId, Abo und Event. */
async function abschluss({ key = 'saldwell_plus_monat_gruender', metadata = {}, created } = {}) {
  const userId = await neuePerson();
  const sub = stripeAbo({ key, metadata: { userId, unternehmer: 'true', sofortBeginn: 'true', ...metadata } });
  abos.set(sub.id, sub);
  const session = {
    id: `cs_${ulid()}`, object: 'checkout.session', mode: 'subscription', client_reference_id: userId,
    customer: sub.customer, subscription: sub.id, metadata: { userId },
    customer_details: {
      email: 'rechnung@example.test', name: 'Ada Lovelace', business_name: 'Analytical GmbH',
      address: { line1: 'Hauptstr. 1', line2: null, postal_code: '10115', city: 'Berlin', country: 'DE' },
      tax_ids: [{ type: 'eu_vat', value: 'DE123456789' }],
    },
  };
  const event = stripeEvent('checkout.session.completed', session, created ? { created } : {});
  const r = await senden(event);
  assert.equal(r.statusCode, 200, r.body);
  return { userId, sub, event, antwort: r.json() };
}

dbTest('checkout.session.completed: Abo gespiegelt, Rechnungsanschrift, Tarif gesetzt', async () => {
  const { userId, sub, antwort } = await abschluss();
  assert.equal(antwort.ergebnis, 'verarbeitet');
  const z = await aboZeile(userId);
  assert.equal(z.stripe_subscription_id, sub.id);
  assert.equal(z.stripe_customer_id, sub.customer);
  assert.equal(z.plan, 'plus');
  assert.equal(z.intervall, 'monat');
  assert.equal(z.founder, 1);
  assert.equal(z.status, 'active');
  assert.equal(z.business, 1);
  assert.equal(z.immediate_start, 1);
  assert.equal(new Date(z.current_period_end).getTime(), 1_800_000_000 * 1000);
  const billing = typeof z.billing === 'string' ? JSON.parse(z.billing) : z.billing;
  assert.deepEqual(billing, {
    name: 'Ada Lovelace', firma: 'Analytical GmbH', strasse: 'Hauptstr. 1', plz: '10115', ort: 'Berlin', land: 'DE',
    ustId: 'DE123456789', email: 'rechnung@example.test',
  });
  assert.equal(planAufrufe(userId), 1);
});

dbTest('Doppelt zugestellt: nur einmal verarbeitet', async () => {
  const { userId, event } = await abschluss();
  const r = await webhookSenden(app, event);
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().ergebnis, 'doppelt');
  assert.equal(planAufrufe(userId), 1);
  const [[e]] = await pool.query('SELECT type FROM stripe_events WHERE id = ?', [event.id]);
  assert.equal(e.type, 'checkout.session.completed');
});

dbTest('customer.subscription.updated/deleted: Kündigung zum Ende, Ende; ältere Events übergangen', async () => {
  const { userId, sub, event } = await abschluss();
  const t0 = event.created;
  const gekuendigt = { ...sub, cancel_at_period_end: true, items: { data: [{ ...sub.items.data[0], price: { lookup_key: 'saldwell_pro_jahr' } }] } };
  assert.equal((await senden(stripeEvent('customer.subscription.updated', gekuendigt, { created: t0 + 10 }))).statusCode, 200);
  let z = await aboZeile(userId);
  assert.equal(z.cancel_at_period_end, 1);
  assert.equal(z.plan, 'pro');
  assert.equal(z.intervall, 'jahr');
  assert.equal(z.founder, 0);
  assert.equal(Number(z.stripe_event_created), t0 + 10);

  // älteres Event (kommt verspätet an): ändert nichts, wird aber gemerkt
  const alt = stripeEvent('customer.subscription.updated', { ...sub, status: 'past_due' }, { created: t0 + 5 });
  assert.equal((await senden(alt)).statusCode, 200);
  z = await aboZeile(userId);
  assert.equal(z.status, 'active');
  assert.equal(z.cancel_at_period_end, 1);

  const beendet = { ...gekuendigt, status: 'canceled', ended_at: t0 + 20, canceled_at: t0 + 15 };
  assert.equal((await senden(stripeEvent('customer.subscription.deleted', beendet, { created: t0 + 20 }))).statusCode, 200);
  z = await aboZeile(userId);
  assert.equal(z.status, 'canceled');
  assert.equal(new Date(z.canceled_at).getTime(), (t0 + 20) * 1000);
  assert.ok(planAufrufe(userId) >= 4);
});

dbTest('customer.subscription.created ohne bekannte Person (fremdes Abo) wird übergangen', async () => {
  const fremd = stripeAbo({ metadata: {} });
  const r = await senden(stripeEvent('customer.subscription.created', fremd));
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().ergebnis, 'ignoriert');
  // mit metadata.userId: neue Zeile, auch vor checkout.session.completed
  const userId = await neuePerson();
  const sub = stripeAbo({ metadata: { userId }, status: 'incomplete' });
  assert.equal((await senden(stripeEvent('customer.subscription.created', sub))).json().ergebnis, 'verarbeitet');
  assert.equal((await aboZeile(userId)).status, 'incomplete');
});

dbTest('Altes beendetes Abo überschreibt ein neueres Abo nicht', async () => {
  const { userId, event } = await abschluss();
  const altesAbo = stripeAbo({ status: 'canceled', metadata: { userId } });
  await senden(stripeEvent('customer.subscription.deleted', altesAbo, { created: event.created + 50 }));
  assert.equal((await aboZeile(userId)).status, 'active');
});

dbTest('invoice.paid: eigene Rechnung erzeugt und verschickt (neue und alte API-Form)', async () => {
  const { userId, sub } = await abschluss();
  const inv = {
    id: `in_${ulid()}`, object: 'invoice', customer: sub.customer, amount_paid: 399, total: 399,
    parent: { type: 'subscription_details', subscription_details: { subscription: sub.id, metadata: { userId } } },
  };
  const r = await senden(stripeEvent('invoice.paid', inv));
  assert.equal(r.statusCode, 200, r.body);
  const erstellt = rechnung.aufrufe.find((a) => a.fn === 'erstellen' && a.stripeInvoice.id === inv.id);
  assert.equal(erstellt.userId, userId);
  assert.ok(erstellt.jetzt instanceof Date);
  const [[b]] = await pool.query('SELECT id, sent_at FROM billing_invoices WHERE stripe_invoice_id = ?', [inv.id]);
  assert.ok(b.sent_at, 'verschickt');
  assert.ok(rechnung.aufrufe.some((a) => a.fn === 'senden' && a.id === b.id));

  // alte Form (invoice.subscription), schon verschickt: kein zweiter Versand
  const sendenVorher = rechnung.aufrufe.filter((a) => a.fn === 'senden').length;
  const alt = { id: inv.id, customer: sub.customer, subscription: sub.id, amount_paid: 399 };
  assert.equal((await senden(stripeEvent('invoice.paid', alt))).statusCode, 200);
  assert.equal(rechnung.aufrufe.filter((a) => a.fn === 'senden').length, sendenVorher);

  // 0-Euro-Rechnung und Rechnung ohne Abo: keine eigene Rechnung
  const zahl = rechnung.aufrufe.length;
  await senden(stripeEvent('invoice.paid', { ...inv, id: `in_${ulid()}`, amount_paid: 0 }));
  await senden(stripeEvent('invoice.paid', { id: `in_${ulid()}`, customer: sub.customer, amount_paid: 500, parent: null }));
  assert.equal(rechnung.aufrufe.length, zahl);
});

dbTest('invoice.paid vor checkout.session.completed: Person über metadata.userId', async () => {
  const userId = await neuePerson();
  const sub = stripeAbo({ metadata: { userId } });
  // Person existiert, aber Abo noch unbekannt und Person über metadata gefunden → wird direkt verarbeitet
  const inv = { id: `in_${ulid()}`, customer: sub.customer, amount_paid: 399, parent: { subscription_details: { subscription: sub.id, metadata: { userId } } } };
  assert.equal((await senden(stripeEvent('invoice.paid', inv))).statusCode, 200);
  // unbekannte Person in metadata (Konto gelöscht): übergangen
  const geloescht = { ...inv, id: `in_${ulid()}`, parent: { subscription_details: { subscription: `sub_${ulid()}`, metadata: { userId: ulid() } } } };
  assert.equal((await senden(stripeEvent('invoice.paid', geloescht))).json().ergebnis, 'ignoriert');
});

dbTest('Fehler in der Verarbeitung → 500 und Event nicht gemerkt (Stripe stellt erneut zu)', async () => {
  const { userId, sub } = await abschluss();
  const original = rechnung.aboRechnungErstellen;
  rechnung.aboRechnungErstellen = async () => { throw new Error('PDF kaputt'); };
  const ev = stripeEvent('invoice.paid', { id: `in_${ulid()}`, customer: sub.customer, amount_paid: 399, parent: { subscription_details: { subscription: sub.id, metadata: { userId } } } });
  try {
    const r = await senden(ev);
    assert.equal(r.statusCode, 500);
  } finally {
    rechnung.aboRechnungErstellen = original;
  }
  const [z] = await pool.query('SELECT id FROM stripe_events WHERE id = ?', [ev.id]);
  assert.equal(z.length, 0);
  assert.equal((await webhookSenden(app, ev)).statusCode, 200);
});

dbTest('invoice.payment_failed: eine Mail beim ersten Fehlversuch', async () => {
  const { userId, sub } = await abschluss();
  await pool.query("UPDATE users SET locale = 'en' WHERE id = ?", [userId]);
  const vorher = mailer.outbox.length;
  const inv = { id: `in_${ulid()}`, customer: sub.customer, amount_due: 899, attempt_count: 1, parent: { subscription_details: { subscription: sub.id, metadata: { userId } } } };
  assert.equal((await senden(stripeEvent('invoice.payment_failed', inv))).statusCode, 200);
  assert.equal(mailer.outbox.length, vorher + 1);
  const m = mailer.outbox.at(-1);
  assert.match(m.to, /^hook-/);
  assert.match(m.subject, /did not go through/);
  assert.ok(m.text.includes(`${TEST_ENV.APP_ORIGIN}/konto/abo.html`));
  assert.ok(m.text.includes('8,99 €'));
  await senden(stripeEvent('invoice.payment_failed', { ...inv, attempt_count: 2 }));
  assert.equal(mailer.outbox.length, vorher + 1);
});

dbTest('charge.refunded: Storno über Invoice Payments (basil) und charge.invoice (alt)', async () => {
  const { userId, sub } = await abschluss();
  const neu = { id: `ch_${ulid()}`, object: 'charge', customer: sub.customer, payment_intent: 'pi_1', amount: 399, amount_refunded: 399, refunded: true };
  assert.equal((await senden(stripeEvent('charge.refunded', neu))).statusCode, 200);
  const s = rechnung.aufrufe.find((a) => a.fn === 'storno' && a.refund.id === `re_${neu.id}`);
  assert.equal(s.userId, userId);
  assert.equal(s.stripeInvoiceId, 'in_von_pi_1');
  assert.equal(s.refund.amount, 399);
  assert.equal(s.refund.created, 1_765_000_000);
  const [[b]] = await pool.query("SELECT sent_at FROM billing_invoices WHERE stripe_refund_id = ?", [`re_${neu.id}`]);
  assert.ok(b.sent_at);

  // Zwei Teilerstattungen an einer Charge: je eine Stornorechnung, älteste zuerst
  const r1 = `re_alt1_${ulid()}`;
  const r2 = `re_alt2_${ulid()}`;
  const alt = { id: `ch_${ulid()}`, customer: sub.customer, invoice: `in_alt_${ulid()}`, amount: 399, amount_refunded: 150, refunded: false, currency: 'eur',
    refunds: { data: [{ id: r2, amount: 50, created: 1_765_000_200 }, { id: r1, amount: 100, created: 1_765_000_100 }] } };
  assert.equal((await senden(stripeEvent('charge.refunded', alt))).statusCode, 200);
  const teile = rechnung.aufrufe.filter((a) => a.fn === 'storno' && a.stripeInvoiceId === alt.invoice);
  assert.deepEqual(teile.map((a) => [a.refund.id, a.refund.amount, a.refund.currency]), [[r1, 100, 'eur'], [r2, 50, 'eur']]);

  // Erstattung ohne Rechnung (keine Abo-Zahlung): übergangen
  const zahl = rechnung.aufrufe.length;
  await senden(stripeEvent('charge.refunded', { id: `ch_${ulid()}`, customer: sub.customer, amount_refunded: 1 }));
  assert.equal(rechnung.aufrufe.length, zahl);
});

dbTest('Unbekannter Event-Typ wird bestätigt und gemerkt', async () => {
  const ev = stripeEvent('customer.created', { id: 'cus_x' });
  const r = await senden(ev);
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().ergebnis, 'ignoriert');
  assert.equal((await webhookSenden(app, ev)).json().ergebnis, 'doppelt');
});

// ---------- Phase I (TP25): Vertragsbestätigung (§ 312f BGB) und Kündigung mit Monatsfrist (§ 309 Nr. 9 BGB) ----------

const mailsAn = async (userId) => {
  const [[u]] = await pool.query('SELECT email FROM users WHERE id = ?', [userId]);
  return mailer.outbox.filter((m) => m.to === u.email);
};

dbTest('Vertragsbestätigung: einmal je Abo, Verbraucher mit Belehrung und AGB-Anhang, auch bei neuem Event', async () => {
  const { userId, sub } = await abschluss({ key: 'saldwell_plus_jahr_gruender', metadata: { unternehmer: 'false', sofortBeginn: 'true' } });
  let mails = (await mailsAn(userId)).filter((m) => /Vertragsbestätigung/.test(m.subject));
  assert.equal(mails.length, 1);
  const [m] = mails;
  assert.ok(m.text.includes('Bestellt als: Verbraucher'));
  assert.ok(m.text.includes('Preis: 35,99 € pro Jahr inkl. 19 % USt.'));
  assert.ok(m.text.includes(`${TEST_ENV.APP_ORIGIN}/konto/kuendigen.html`));
  assert.ok(m.text.includes(`${TEST_ENV.APP_ORIGIN}/konto/widerrufen.html`));
  assert.ok(m.text.includes('Muster-Widerrufsformular'));
  assert.ok(m.text.includes('sofort beginnen'));
  assert.equal(m.attachments?.length, 1);
  assert.match(m.attachments[0].filename, /Nutzungsbedingungen.*\.txt$/);
  // Stripe schickt die Session erneut mit neuer Event-ID: keine zweite Mail
  const session = { id: `cs_${ulid()}`, object: 'checkout.session', mode: 'subscription', client_reference_id: userId, customer: sub.customer, subscription: sub.id };
  assert.equal((await senden(stripeEvent('checkout.session.completed', session))).statusCode, 200);
  mails = (await mailsAn(userId)).filter((m2) => /Vertragsbestätigung/.test(m2.subject));
  assert.equal(mails.length, 1);
  const [[log]] = await pool.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'abo.bestaetigung' AND entity_id = ?", [sub.id]);
  assert.equal(Number(log.n), 1);
});

dbTest('Vertragsbestätigung: Unternehmer ohne Belehrung; Überweisung beim Anlegen des Abos', async () => {
  const { userId } = await abschluss();
  const [m] = (await mailsAn(userId)).filter((x) => /Vertragsbestätigung/.test(x.subject));
  assert.ok(m.text.includes('Bestellt als: Unternehmer'));
  assert.ok(!m.text.includes('Muster-Widerrufsformular'));

  const zweite = await neuePerson('en');
  const sub = { ...stripeAbo({ key: 'saldwell_pro_jahr', metadata: { userId: zweite, unternehmer: 'false' } }), collection_method: 'send_invoice' };
  abos.set(sub.id, sub);
  assert.equal((await senden(stripeEvent('customer.subscription.created', sub))).statusCode, 200);
  const en = (await mailsAn(zweite)).filter((x) => /contract confirmation/.test(x.subject));
  assert.equal(en.length, 1);
  assert.ok(en[0].text.includes('143,99 €'));
  assert.ok(en[0].text.includes('Model withdrawal form'));
  // updated danach (z. B. Rechnung finalisiert): keine zweite Mail
  await senden(stripeEvent('customer.subscription.updated', sub));
  assert.equal((await mailsAn(zweite)).filter((x) => /contract confirmation/.test(x.subject)).length, 1);
});

/** Verbraucher mit verlängertem Jahresabo (Beginn vor gut einem Jahr, laufende Periode seit 60 Tagen). */
async function verlaengert({ unternehmer = 'false', key = 'saldwell_plus_jahr_gruender' } = {}) {
  const jetzt = Math.floor(Date.now() / 1000);
  const beginn = jetzt - 60 * 86400;
  const { userId, sub, event } = await abschluss({ key, metadata: { unternehmer } });
  const jahr = stripeAbo({ id: sub.id, customer: sub.customer, key, metadata: sub.metadata, startDate: beginn - 365 * 86400, beginn, ende: beginn + 365 * 86400 });
  abos.set(sub.id, jahr);
  return { userId, sub: jahr, t0: event.created };
}

dbTest('Kündigung im Portal: verlängertes Verbraucher-Jahresabo endet in einem Monat, anteilige Erstattung, Mail', async () => {
  const { userId, sub, t0 } = await verlaengert();
  const vorher = stripe.aufrufe.length;
  const erklaert = Math.floor(Date.now() / 1000);
  const gekuendigt = { ...sub, cancel_at_period_end: true, canceled_at: erklaert };
  assert.equal((await senden(stripeEvent('customer.subscription.updated', gekuendigt, { created: t0 + 10 }))).statusCode, 200);
  const neu = stripe.aufrufe.slice(vorher);
  const post = neu.find((a) => a.method === 'POST' && a.pfad === `/v1/subscriptions/${sub.id}`);
  const ende = Math.floor(new Date(new Date(erklaert * 1000).setUTCMonth(new Date(erklaert * 1000).getUTCMonth() + 1)).getTime() / 1000);
  assert.ok(Math.abs(Number(post.params.cancel_at) - ende) <= 3 * 86400, 'etwa ein Monat');
  assert.equal(post.params.proration_behavior, 'none');
  const refund = neu.find((a) => a.pfad === '/v1/refunds');
  assert.equal(refund.params.payment_intent, `pi_von_in_jahr_${sub.id}`);
  const betrag = Number(refund.params.amount);
  assert.ok(betrag > 2500 && betrag < 3000, String(betrag)); // rund 10 von 12 Monaten von 35,99 €
  const z = await aboZeile(userId);
  assert.equal(z.cancel_at_period_end, 1);
  assert.equal(Math.floor(new Date(z.current_period_end).getTime() / 1000), Number(post.params.cancel_at));
  const m = (await mailsAn(userId)).at(-1);
  assert.match(m.subject, /Ende in einem Monat/);
  assert.ok(m.text.includes(`${String(Math.floor(betrag / 100))},${String(betrag % 100).padStart(2, '0')} €`));

  // Stripe meldet das eigene Update (cancel_at gesetzt): keine zweite Erstattung
  const danach = stripe.aufrufe.length;
  const aktualisiert = { ...gekuendigt, cancel_at_period_end: false, cancel_at: Number(post.params.cancel_at) };
  assert.equal((await senden(stripeEvent('customer.subscription.updated', aktualisiert, { created: t0 + 20 }))).statusCode, 200);
  assert.equal(stripe.aufrufe.slice(danach).filter((a) => a.method === 'POST').length, 0);
  assert.equal(Math.floor(new Date((await aboZeile(userId)).current_period_end).getTime() / 1000), Number(post.params.cancel_at));
});

dbTest('Kündigung im Portal: Unternehmer und Jahresabo im ersten Jahr bleiben beim Laufzeitende', async () => {
  const u = await verlaengert({ unternehmer: 'true' });
  const vorher = stripe.aufrufe.length;
  await senden(stripeEvent('customer.subscription.updated', { ...u.sub, cancel_at_period_end: true }, { created: u.t0 + 10 }));
  const erst = await abschluss({ key: 'saldwell_plus_jahr_gruender', metadata: { unternehmer: 'false' } });
  const jetzt = Math.floor(Date.now() / 1000) - 30 * 86400; // erstes Jahr: Periode beginnt mit dem Abo
  const sub = { ...stripeAbo({ id: erst.sub.id, customer: erst.sub.customer, key: 'saldwell_plus_jahr_gruender', metadata: erst.sub.metadata,
    startDate: jetzt, beginn: jetzt, ende: jetzt + 365 * 86400 }), cancel_at_period_end: true };
  await senden(stripeEvent('customer.subscription.updated', sub, { created: erst.event.created + 10 }));
  assert.equal(stripe.aufrufe.slice(vorher).filter((a) => a.method === 'POST' || a.pfad === '/v1/invoices').length, 0);
  assert.equal(new Date((await aboZeile(u.userId)).current_period_end).getTime(), u.sub.items.data[0].current_period_end * 1000);
});

// Abo-Routen gegen eine echte MySQL/MariaDB mit gefälschtem Stripe (Phase H, Teil B):
// GET /api/abo, Checkout (Gründerpreis, Inhaber, E-Mail, AGB, bereits Abo, Überweisung nur Jahr), Portal,
// aboBeenden und Konto löschen. Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { kontoPlugin, cookieName } from '../auth/index.js';
import { erstelleSitzung } from '../auth/sitzungen.js';
import { hashPasswort } from '../auth/passwort.js';
import { rollenPlugin } from '../firmen/index.js';
import { datenschutzPlugin } from '../datenschutz/index.js';
import { aboPlugin, aboBeenden } from '../abo/index.js';
import { PREISE } from '../abo/preise.js';
import { fakeStripe, fakePlan, fakeRechnung, TEST_ENV } from './abo-hilfen.js';
import { createMemoryMailer } from '../mail/index.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

const ORIGIN = TEST_ENV.APP_ORIGIN;
const COOKIE = cookieName(false);
const PW = 'ein-sicheres-passwort-123';
let pool;
let pwHash;
const nutzer = [];
const apps = [];

const PREIS_LISTE = {
  data: ['plus', 'pro'].flatMap((p) => ['monat', 'jahr'].flatMap((i) => ['', '_gruender'].map((g) => ({
    id: `price_${p}_${i}${g}`, lookup_key: `saldwell_${p}_${i}${g}`,
  })))),
};

function stripeStandard(extra = {}) {
  return fakeStripe({
    'GET /v1/prices': PREIS_LISTE,
    'POST /v1/checkout/sessions': (a) => ({ id: 'cs_test_1', url: `https://checkout.stripe.test/${a.params['line_items[0][price]']}` }),
    'POST /v1/billing_portal/sessions': { id: 'bps_1', url: 'https://billing.stripe.test/p/1' },
    'POST /v1/customers': { id: 'cus_neu_ueberweisung' },
    'POST /v1/customers/:id': (a) => ({ id: a.pfad.split('/').pop() }),
    'POST /v1/subscriptions': { id: 'sub_ueberweisung', latest_invoice: { id: 'in_u1', status: 'draft' } },
    'POST /v1/invoices/:id/finalize': { id: 'in_u1', status: 'open', hosted_invoice_url: 'https://invoice.stripe.test/i/1' },
    'DELETE /v1/subscriptions/:id': (a) => ({ id: a.pfad.split('/').pop(), status: 'canceled' }),
    ...extra,
  });
}

async function neueApp({ envExtra = {}, stripe = stripeStandard(), datenschutz = false } = {}) {
  const app = await buildApp({ logger: false, konto: false });
  await app.register(kontoPlugin, { pool, mailer: null, appOrigin: ORIGIN, production: false, aufraeumen: false });
  await app.register(rollenPlugin);
  const plan = fakePlan(pool);
  await app.register(aboPlugin, {
    pool, env: { ...TEST_ENV, ...envExtra }, fetch: stripe.fetch, plan, rechnung: fakeRechnung(),
    drossel: { kaufen: { limit: 1000, fensterMs: 60_000 } },
  });
  const mailer = createMemoryMailer();
  if (datenschutz) {
    const hoch = { limit: 1000, fensterMs: 60_000 };
    await app.register(datenschutzPlugin, {
      pool, mailer, drossel: { export: hoch, loeschen: hoch, loeschCode: hoch, firmaLoeschen: hoch },
      aboBeenden: (p, userId) => aboBeenden(p, userId, { env: TEST_ENV, fetch: stripe.fetch }),
    });
  }
  await app.ready();
  apps.push(app);
  return { app, stripe, plan, mailer };
}

/** Konto löschen in zwei Schritten: Code per Mail anfordern, dann mit dem Code löschen. */
async function kontoLoeschen(p, mailer) {
  const c = await p.anfrage('POST', '/api/konto/loeschen/code', { passwort: PW });
  if (c.statusCode !== 200) return c;
  const code = /\b(\d{6})\b/.exec(mailer.outbox.at(-1).text)[1];
  return p.anfrage('POST', '/api/konto/loeschen', { code });
}

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 6 });
  pwHash = await hashPasswort(PW);
});

after(async () => {
  if (SKIP) return;
  for (const a of apps) await a.close();
  if (nutzer.length) {
    await pool.query('DELETE FROM billing_invoices WHERE user_id IN (?)', [nutzer]);
    await pool.query('DELETE FROM subscriptions WHERE user_id IN (?)', [nutzer]);
    const [z] = await pool.query('SELECT id FROM companies WHERE owner_user_id IN (?)', [nutzer]);
    const firmen = z.map((r) => r.id);
    if (firmen.length) {
      await pool.query('DELETE FROM audit_log WHERE company_id IN (?)', [firmen]);
      await pool.query('DELETE FROM company_members WHERE company_id IN (?)', [firmen]);
      await pool.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
    }
    await pool.query('DELETE FROM audit_log WHERE user_id IN (?)', [nutzer]);
    await pool.query('DELETE FROM sessions WHERE user_id IN (?)', [nutzer]);
    await pool.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
  }
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

/** Person mit Firma (Inhaber) und Sitzung. */
async function neuePerson(app, { bestaetigt = true, settings = null, locale = 'de' } = {}) {
  const userId = ulid();
  nutzer.push(userId);
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash, locale) VALUES (?, ?, ?, ?, ?)',
    [userId, `abo-${userId.toLowerCase()}@example.test`, bestaetigt ? new Date() : null, pwHash, locale]);
  const companyId = ulid();
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan, settings) VALUES (?, ?, ?, ?, ?)',
    [companyId, userId, 'Abo GmbH', 'free', settings ? JSON.stringify(settings) : null]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  return mitSitzung(app, { userId, companyId });
}

async function mitSitzung(app, p) {
  const token = await erstelleSitzung(pool, p.userId);
  const headers = { cookie: `${COOKIE}=${token}`, origin: ORIGIN };
  return { ...p, anfrage: (method, url, payload) => app.inject({ method, url, payload, headers }) };
}

const BESTELLUNG = { plan: 'plus', intervall: 'monat', unternehmer: false, sofortBeginn: true, agb: true };

dbTest('GET /api/abo: Stand ohne Abo, Preise, Kauf möglich, eigene Rechnungen', async () => {
  const { app, plan } = await neueApp();
  const p = await neuePerson(app);
  const r = await p.anfrage('GET', '/api/abo');
  assert.equal(r.statusCode, 200, r.body);
  const d = r.json();
  assert.equal(d.plan, 'free');
  assert.equal(d.abo, null);
  assert.equal(d.darfVerwalten, true);
  assert.equal(d.kaufMoeglich, true);
  assert.equal(d.testmodus, true);
  assert.equal(typeof d.gruenderFrei, 'boolean');
  assert.deepEqual(d.preise, JSON.parse(JSON.stringify(PREISE)));
  assert.deepEqual(d.rechnungen, []);
  assert.equal(plan.aufrufe.at(-1).userId, p.userId);

  // Rechnung und Abo vorhanden
  await pool.query(`INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, plan, intervall, founder, status,
      current_period_end, cancel_at_period_end) VALUES (?, ?, ?, 'pro', 'jahr', 1, 'active', ?, 1)`,
  [p.userId, `cus_${p.userId}`, `sub_${p.userId}`, new Date('2027-12-05T10:00:00Z')]);
  await fakeRechnung().aboRechnungErstellen(pool, { userId: p.userId, stripeInvoice: { id: `in_${p.userId}` } });
  const d2 = (await p.anfrage('GET', '/api/abo')).json();
  assert.deepEqual(d2.abo, { plan: 'pro', intervall: 'jahr', status: 'active', gruender: true, laeuftBis: '2027-12-05T10:00:00.000Z', kuendigungZumEnde: true });
  assert.equal(d2.rechnungen.length, 1);
  assert.deepEqual(Object.keys(d2.rechnungen[0]).sort(), ['art', 'bruttoCents', 'datum', 'id', 'nummer', 'waehrung']);
  assert.equal(d2.rechnungen[0].datum, '2026-12-05');
  assert.equal(d2.rechnungen[0].bruttoCents, 399);
});

dbTest('GET /api/abo: Testphase mit Resttagen, Mitarbeiter sieht Tarif des Inhabers', async () => {
  const stripe = stripeStandard();
  const app = await buildApp({ logger: false, konto: false });
  await app.register(kontoPlugin, { pool, mailer: null, appOrigin: ORIGIN, production: false, aufraeumen: false });
  await app.register(rollenPlugin);
  const jetzt = new Date('2026-12-05T12:00:00Z');
  const gefragt = [];
  await app.register(aboPlugin, {
    pool, env: TEST_ENV, fetch: stripe.fetch, rechnung: fakeRechnung(), jetzt: () => jetzt,
    plan: {
      planLesen: async (db, userId) => { gefragt.push(userId); return { plan: 'plus', quelle: 'test', testEndetAm: new Date('2026-12-12T11:00:00Z'), abo: null }; },
      planAktualisieren: async () => 'plus',
    },
  });
  await app.ready();
  apps.push(app);
  const inhaber = await neuePerson(app);
  const d = (await inhaber.anfrage('GET', '/api/abo')).json();
  assert.equal(d.quelle, 'test');
  assert.equal(d.testEndetAm, '2026-12-12T11:00:00.000Z');
  assert.equal(d.testTageRest, 7);

  const mitarbeiterId = ulid();
  nutzer.push(mitarbeiterId);
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [mitarbeiterId, `abo-m-${mitarbeiterId.toLowerCase()}@example.test`, new Date(), pwHash]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'member')", [inhaber.companyId, mitarbeiterId]);
  const m = await mitSitzung(app, { userId: mitarbeiterId });
  const dm = (await m.anfrage('GET', '/api/abo')).json();
  assert.equal(dm.darfVerwalten, false);
  assert.equal(dm.plan, 'plus');
  assert.deepEqual(dm.rechnungen, []);
  assert.equal(gefragt.at(-1), inhaber.userId);
  // Mitarbeiter kauft nicht und öffnet kein Portal
  assert.equal((await m.anfrage('POST', '/api/abo/checkout', BESTELLUNG)).json().code, 'owner_only');
  assert.equal((await m.anfrage('POST', '/api/abo/portal')).json().code, 'owner_only');
});

dbTest('Checkout: Session mit allen Parametern, Gründerpreis an', async () => {
  const { app, stripe } = await neueApp({ envExtra: { GRUENDER_MAX: '1000000' } });
  const p = await neuePerson(app, { locale: 'tr' });
  const r = await p.anfrage('POST', '/api/abo/checkout', BESTELLUNG);
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json(), { url: 'https://checkout.stripe.test/price_plus_monat_gruender', art: 'checkout', gruender: true });
  const preise = stripe.aufrufe.find((a) => a.pfad === '/v1/prices');
  assert.equal(preise.params['lookup_keys[0]'], 'saldwell_plus_monat');
  const s = stripe.aufrufe.find((a) => a.pfad === '/v1/checkout/sessions').params;
  assert.equal(s.mode, 'subscription');
  assert.equal(s['line_items[0][price]'], 'price_plus_monat_gruender');
  assert.equal(s['line_items[0][quantity]'], '1');
  assert.equal(s.client_reference_id, p.userId);
  assert.match(s.customer_email, /@example\.test$/);
  assert.equal(s.customer, undefined);
  assert.equal(s.locale, 'tr');
  assert.equal(s.billing_address_collection, 'required');
  assert.equal(s['tax_id_collection[enabled]'], 'true');
  for (const pre of ['metadata', 'subscription_data[metadata]']) {
    assert.equal(s[`${pre}[userId]`], p.userId);
    assert.equal(s[`${pre}[plan]`], 'plus');
    assert.equal(s[`${pre}[intervall]`], 'monat');
    assert.equal(s[`${pre}[gruender]`], 'true');
    assert.equal(s[`${pre}[unternehmer]`], 'false');
    assert.equal(s[`${pre}[sofortBeginn]`], 'true');
  }
  assert.equal(s.success_url, `${ORIGIN}/konto/abo.html?status=erfolg`);
  assert.equal(s.cancel_url, `${ORIGIN}/konto/abo.html?status=abbruch`);
  assert.match(s['custom_text[submit][message]'], /3,99 €/);
  assert.equal(s['payment_method_types[0]'], undefined); // Zahlungsarten aus dem Dashboard
  assert.equal(s['managed_payments[enabled]'], 'false'); // Saldwell bleibt Verkäufer
  assert.equal(s['adaptive_pricing[enabled]'], 'false'); // immer Euro
  assert.equal(s.submit_type, undefined); // 'pay' lehnt Stripe im Abo-Modus ab

  // Preise werden je Prozess nur einmal geholt; vorhandener Kunde wird wiederverwendet
  await pool.query('INSERT INTO subscriptions (user_id, stripe_customer_id, status) VALUES (?, ?, ?)', [p.userId, `cus_alt_${p.userId}`, 'canceled']);
  const r2 = await p.anfrage('POST', '/api/abo/checkout', { ...BESTELLUNG, plan: 'pro', intervall: 'jahr' });
  assert.equal(r2.statusCode, 200, r2.body);
  assert.equal(stripe.aufrufe.filter((a) => a.pfad === '/v1/prices').length, 1);
  const s2 = stripe.aufrufe.filter((a) => a.pfad === '/v1/checkout/sessions').at(-1).params;
  assert.equal(s2.customer, `cus_alt_${p.userId}`);
  assert.equal(s2.customer_email, undefined);
  assert.equal(s2['customer_update[name]'], 'auto');
  assert.equal(s2['customer_update[address]'], 'auto');
  assert.equal(s2['line_items[0][price]'], 'price_pro_jahr_gruender');
});

dbTest('Checkout: Gründerpreis aus, wenn GRUENDER_MAX erreicht', async () => {
  const { app, stripe } = await neueApp({ envExtra: { GRUENDER_MAX: '0' } });
  const p = await neuePerson(app);
  const r = await p.anfrage('POST', '/api/abo/checkout', BESTELLUNG);
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().gruender, false);
  const s = stripe.aufrufe.find((a) => a.pfad === '/v1/checkout/sessions').params;
  assert.equal(s['line_items[0][price]'], 'price_plus_monat');
  assert.equal(s['metadata[gruender]'], 'false');
  assert.equal((await p.anfrage('GET', '/api/abo')).json().gruenderFrei, false);
});

dbTest('Checkout: Fehlerfälle (E-Mail, AGB, bereits Abo, Überweisung nur Jahr, ohne Schlüssel, Preis fehlt)', async () => {
  const { app, stripe } = await neueApp();
  const unbestaetigt = await neuePerson(app, { bestaetigt: false });
  const r1 = await unbestaetigt.anfrage('POST', '/api/abo/checkout', BESTELLUNG);
  assert.equal(r1.statusCode, 403);
  assert.equal(r1.json().code, 'email_unverified');

  const p = await neuePerson(app);
  const ohneAgb = await p.anfrage('POST', '/api/abo/checkout', { ...BESTELLUNG, agb: false });
  assert.equal(ohneAgb.statusCode, 400);
  assert.equal(ohneAgb.json().code, 'terms_required');
  assert.equal((await p.anfrage('POST', '/api/abo/checkout', { ...BESTELLUNG, agb: 'true' })).json().code, 'terms_required');
  const { agb, ...ohne } = BESTELLUNG;
  assert.equal((await p.anfrage('POST', '/api/abo/checkout', ohne)).json().code, 'terms_required');
  assert.equal((await p.anfrage('POST', '/api/abo/checkout', { ...BESTELLUNG, plan: 'gold' })).json().code, 'invalid_request');
  const monatUeberweisung = await p.anfrage('POST', '/api/abo/checkout', { ...BESTELLUNG, ueberweisung: true });
  assert.equal(monatUeberweisung.statusCode, 400);
  assert.equal(monatUeberweisung.json().code, 'transfer_yearly_only');

  await pool.query(`INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, plan, intervall, status)
    VALUES (?, ?, ?, 'plus', 'monat', 'past_due')`, [p.userId, `cus_${p.userId}`, `sub_${p.userId}`]);
  const doppelt = await p.anfrage('POST', '/api/abo/checkout', BESTELLUNG);
  assert.equal(doppelt.statusCode, 409);
  assert.equal(doppelt.json().code, 'already_subscribed');
  assert.equal(stripe.aufrufe.filter((a) => a.pfad === '/v1/checkout/sessions').length, 0);

  const { app: ohneSchluessel } = await neueApp({ envExtra: { STRIPE_SECRET_KEY: '' } });
  const q = await neuePerson(ohneSchluessel);
  const r = await q.anfrage('POST', '/api/abo/checkout', BESTELLUNG);
  assert.equal(r.statusCode, 503);
  assert.equal((await q.anfrage('GET', '/api/abo')).json().kaufMoeglich, false);

  const { app: ohnePreis } = await neueApp({ stripe: stripeStandard({ 'GET /v1/prices': { data: [] } }) });
  const x = await neuePerson(ohnePreis);
  assert.equal((await x.anfrage('POST', '/api/abo/checkout', BESTELLUNG)).statusCode, 503);

  const { app: stripeKaputt } = await neueApp({ stripe: stripeStandard({ 'POST /v1/checkout/sessions': { status: 500, body: { error: { type: 'api_error' } } } }) });
  const y = await neuePerson(stripeKaputt);
  assert.equal((await y.anfrage('POST', '/api/abo/checkout', BESTELLUNG)).statusCode, 502);
});

dbTest('Checkout per Überweisung: Jahresabo direkt mit send_invoice und customer_balance', async () => {
  const { app, stripe } = await neueApp();
  const ohneAdresse = await neuePerson(app);
  const r0 = await ohneAdresse.anfrage('POST', '/api/abo/checkout', { ...BESTELLUNG, intervall: 'jahr', ueberweisung: true });
  assert.equal(r0.statusCode, 400);
  assert.equal(r0.json().code, 'address_required');

  const p = await neuePerson(app, { settings: { company: { name: 'Muster GmbH', street: 'Hauptstr. 1', zip: '10115', city: 'Berlin', vatId: 'DE123456789' } } });
  const r = await p.anfrage('POST', '/api/abo/checkout', { ...BESTELLUNG, intervall: 'jahr', unternehmer: true, ueberweisung: true });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().url, 'https://invoice.stripe.test/i/1');
  assert.equal(r.json().art, 'ueberweisung');
  const kunde = stripe.aufrufe.find((a) => a.pfad === '/v1/customers').params;
  assert.equal(kunde.name, 'Muster GmbH');
  assert.equal(kunde['address[postal_code]'], '10115');
  assert.equal(kunde['address[country]'], 'DE');
  assert.equal(kunde['metadata[userId]'], p.userId);
  const sub = stripe.aufrufe.find((a) => a.method === 'POST' && a.pfad === '/v1/subscriptions').params;
  assert.equal(sub.customer, 'cus_neu_ueberweisung');
  assert.equal(sub.collection_method, 'send_invoice');
  assert.equal(sub.days_until_due, '14');
  assert.equal(sub['payment_settings[payment_method_types][0]'], 'customer_balance');
  assert.equal(sub['items[0][price]'], sub['metadata[gruender]'] === 'true' ? 'price_plus_jahr_gruender' : 'price_plus_jahr');
  assert.equal(sub['metadata[unternehmer]'], 'true');
  assert.equal(sub['expand[0]'], 'latest_invoice');
  assert.ok(stripe.aufrufe.some((a) => a.pfad === '/v1/invoices/in_u1/finalize'));
  const [[z]] = await pool.query('SELECT stripe_customer_id, business, billing FROM subscriptions WHERE user_id = ?', [p.userId]);
  assert.equal(z.stripe_customer_id, 'cus_neu_ueberweisung');
  assert.equal(z.business, 1);
  const billing = typeof z.billing === 'string' ? JSON.parse(z.billing) : z.billing;
  assert.equal(billing.ustId, 'DE123456789');
  await pool.query('UPDATE subscriptions SET stripe_customer_id = NULL WHERE user_id = ?', [p.userId]);
});

dbTest('Portal: nur mit Kunde, Rücksprung auf abo.html', async () => {
  const { app, stripe } = await neueApp();
  const p = await neuePerson(app, { locale: 'en' });
  const ohne = await p.anfrage('POST', '/api/abo/portal');
  assert.equal(ohne.statusCode, 409);
  assert.equal(ohne.json().code, 'no_subscription');
  await pool.query('INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status) VALUES (?, ?, ?, ?)',
    [p.userId, `cus_p_${p.userId}`, `sub_p_${p.userId}`, 'active']);
  const r = await p.anfrage('POST', '/api/abo/portal');
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json(), { url: 'https://billing.stripe.test/p/1' });
  const a = stripe.aufrufe.find((x) => x.pfad === '/v1/billing_portal/sessions').params;
  assert.equal(a.customer, `cus_p_${p.userId}`);
  assert.equal(a.return_url, `${ORIGIN}/konto/abo.html`);
  assert.equal(a.locale, 'en');
});

dbTest('aboBeenden: laufendes Abo sofort beenden, schon gelöschtes gilt als beendet', async () => {
  const { app, stripe } = await neueApp();
  const p = await neuePerson(app);
  assert.deepEqual(await aboBeenden(pool, p.userId, { env: TEST_ENV, fetch: stripe.fetch }), { beendet: false });
  await pool.query('INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status) VALUES (?, ?, ?, ?)',
    [p.userId, `cus_b_${p.userId}`, `sub_b_${p.userId}`, 'active']);
  assert.deepEqual(await aboBeenden(pool, p.userId, { env: TEST_ENV, fetch: stripe.fetch }), { beendet: true });
  assert.ok(stripe.aufrufe.some((a) => a.method === 'DELETE' && a.pfad === `/v1/subscriptions/sub_b_${p.userId}`));
  const [[z]] = await pool.query('SELECT status, canceled_at FROM subscriptions WHERE user_id = ?', [p.userId]);
  assert.equal(z.status, 'canceled');
  assert.ok(z.canceled_at);
  // schon beendet: kein weiterer Aufruf
  const vorher = stripe.aufrufe.length;
  assert.deepEqual(await aboBeenden(pool, p.userId, { env: TEST_ENV, fetch: stripe.fetch }), { beendet: false });
  assert.equal(stripe.aufrufe.length, vorher);
  // bei Stripe schon weg (404)
  await pool.query("UPDATE subscriptions SET status = 'active' WHERE user_id = ?", [p.userId]);
  const weg = fakeStripe({});
  assert.deepEqual(await aboBeenden(pool, p.userId, { env: TEST_ENV, fetch: weg.fetch }), { beendet: true });
  // Stripe kaputt: Fehler nach oben
  await pool.query("UPDATE subscriptions SET status = 'active' WHERE user_id = ?", [p.userId]);
  const kaputt = fakeStripe({ 'DELETE /v1/subscriptions/:id': { status: 500, body: { error: { type: 'api_error' } } } });
  await assert.rejects(aboBeenden(pool, p.userId, { env: TEST_ENV, fetch: kaputt.fetch }), (e) => e.statusCode === 502);
});

dbTest('Konto löschen beendet das laufende Abo bei Stripe, bei Stripe-Fehler bleibt das Konto', async () => {
  const kaputt = fakeStripe({ 'DELETE /v1/subscriptions/:id': { status: 500, body: { error: { type: 'api_error' } } } });
  const { app: app1, mailer: m1 } = await neueApp({ stripe: kaputt, datenschutz: true });
  const p1 = await neuePerson(app1);
  await pool.query('INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status) VALUES (?, ?, ?, ?)',
    [p1.userId, `cus_l_${p1.userId}`, `sub_l_${p1.userId}`, 'active']);
  const r1 = await kontoLoeschen(p1, m1);
  assert.equal(r1.statusCode, 502);
  const [[noch]] = await pool.query('SELECT id FROM users WHERE id = ?', [p1.userId]);
  assert.ok(noch, 'Konto bleibt, wenn Stripe nicht erreichbar ist');

  const { app: app2, stripe, mailer: m2 } = await neueApp({ datenschutz: true });
  const p2 = await mitSitzung(app2, { userId: p1.userId });
  const r2 = await kontoLoeschen(p2, m2);
  assert.equal(r2.statusCode, 200, r2.body);
  assert.ok(stripe.aufrufe.some((a) => a.method === 'DELETE' && a.pfad === `/v1/subscriptions/sub_l_${p1.userId}`));
  const [[weg]] = await pool.query('SELECT id FROM users WHERE id = ?', [p1.userId]);
  assert.equal(weg, undefined);
});

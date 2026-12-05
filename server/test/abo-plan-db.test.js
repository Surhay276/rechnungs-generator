// Planlogik gegen eine echte MySQL/MariaDB (Phase H, TP22): planAktualisieren über mehrere Firmen,
// testphaseStarten, Job testphaseLauf (Start, Hinweis genau einmal, Ablauf), Registrierung mit und ohne
// Schalter, neue Firma übernimmt den Tarif des Inhabers, DSGVO-Export mit Abo-Stand.
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { kontoPlugin, cookieName } from '../auth/index.js';
import { erstelleSitzung } from '../auth/sitzungen.js';
import { firmenPlugin, rollenPlugin } from '../firmen/index.js';
import { createMemoryMailer } from '../mail/index.js';
import { planLesen, planAktualisieren, testphaseStarten } from '../abo/plan.js';
import { testphaseLauf } from '../abo/testphase.js';
import { sammleDaten } from '../datenschutz/daten.js';
import { TESTPHASE_TAGE } from '../abo/preise.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

const ORIGIN = 'http://localhost:3101';
const AN = { TARIFE_DURCHSETZEN: '1' };
const AUS = {};
const TAG = 864e5;
const JETZT = new Date('2026-12-05T10:00:00.000Z');
const spaeter = (tage, basis = JETZT) => new Date(basis.getTime() + tage * TAG);
const stumm = { info() {}, warn() {}, error() {} };
let pool;
const nutzer = [];
const rechnungen = [];

before(() => { if (!SKIP) pool = createPool(env, { connectionLimit: 6 }); });

after(async () => {
  if (SKIP || !pool) return;
  if (rechnungen.length) await pool.query('DELETE FROM billing_invoices WHERE id IN (?)', [rechnungen]);
  if (nutzer.length) {
    const [z] = await pool.query('SELECT id FROM companies WHERE owner_user_id IN (?)', [nutzer]);
    const firmen = z.map((r) => r.id);
    if (firmen.length) {
      await pool.query('DELETE FROM audit_log WHERE company_id IN (?)', [firmen]);
      await pool.query('DELETE FROM company_members WHERE company_id IN (?)', [firmen]);
      await pool.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
    }
    await pool.query('DELETE FROM audit_log WHERE user_id IN (?)', [nutzer]);
    await pool.query('DELETE FROM users WHERE id IN (?)', [nutzer]); // subscriptions per CASCADE
  }
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

async function neuePerson({ firmen = 1, plan = 'free', locale = 'de', bestaetigt = true } = {}) {
  const userId = ulid();
  nutzer.push(userId);
  const email = `abo-${userId.toLowerCase()}@example.test`;
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash, locale) VALUES (?, ?, ?, ?, ?)',
    [userId, email, bestaetigt ? new Date() : null, 'x', locale]);
  const companyIds = [];
  for (let i = 0; i < firmen; i++) companyIds.push(await neueFirma(userId, plan, `Firma ${i + 1}`));
  return { userId, email, companyIds };
}

async function neueFirma(ownerId, plan = 'free', name = 'Firma') {
  const id = ulid();
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan) VALUES (?, ?, ?, ?)', [id, ownerId, name, plan]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [id, ownerId]);
  return id;
}

async function plaene(companyIds) {
  const [z] = await pool.query('SELECT id, plan FROM companies WHERE id IN (?)', [companyIds]);
  return companyIds.map((id) => z.find((r) => r.id === id).plan);
}

async function aboSetzen(userId, over = {}) {
  const a = { plan: 'pro', intervall: 'jahr', status: 'active', current_period_end: spaeter(300), cancel_at_period_end: 0, ...over };
  await pool.query(
    `INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, plan, intervall, status, current_period_end, cancel_at_period_end)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE plan = VALUES(plan), status = VALUES(status), current_period_end = VALUES(current_period_end),
       cancel_at_period_end = VALUES(cancel_at_period_end)`,
    [userId, `cus_${userId}`, `sub_${userId}`, a.plan, a.intervall, a.status, a.current_period_end, a.cancel_at_period_end]);
}

const nutzerZeile = async (userId) => (await pool.query(
  'SELECT trial_ends_at, trial_reminded_at, plan_manual FROM users WHERE id = ?', [userId]))[0][0];

// ---------- planAktualisieren ----------

dbTest('planAktualisieren: schreibt den Tarif in alle eigenen Firmen, nicht in fremde, idempotent', async () => {
  const p = await neuePerson({ firmen: 3, plan: 'free' });
  const fremd = await neuePerson({ firmen: 1, plan: 'free' });
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'member')", [fremd.companyIds[0], p.userId]);

  assert.equal(await planAktualisieren(pool, p.userId, JETZT), 'free');
  assert.deepEqual(await plaene(p.companyIds), ['free', 'free', 'free']);

  await aboSetzen(p.userId, { plan: 'pro' });
  assert.equal(await planAktualisieren(pool, p.userId, JETZT), 'pro');
  assert.deepEqual(await plaene(p.companyIds), ['pro', 'pro', 'pro']);
  assert.deepEqual(await plaene(fremd.companyIds), ['free'], 'fremde Firma bleibt');
  // Zweiter Lauf ändert nichts und protokolliert nichts
  assert.equal(await planAktualisieren(pool, p.userId, JETZT), 'pro');
  const [prot] = await pool.query("SELECT company_id, details FROM audit_log WHERE user_id = ? AND action = 'abo.tarif'", [p.userId]);
  assert.equal(prot.length, 3);
  const d = typeof prot[0].details === 'string' ? JSON.parse(prot[0].details) : prot[0].details;
  assert.deepEqual(d, { von: 'free', nach: 'pro', quelle: 'abo' });

  // past_due gilt noch, canceled nicht mehr, manuell geht vor
  await aboSetzen(p.userId, { status: 'past_due' });
  assert.equal(await planAktualisieren(pool, p.userId, JETZT), 'pro');
  await aboSetzen(p.userId, { status: 'canceled' });
  assert.equal(await planAktualisieren(pool, p.userId, JETZT), 'free');
  assert.deepEqual(await plaene(p.companyIds), ['free', 'free', 'free']);
  await pool.query("UPDATE users SET plan_manual = 'plus' WHERE id = ?", [p.userId]);
  assert.equal(await planAktualisieren(pool, p.userId, JETZT), 'plus');
  assert.deepEqual(await plaene(p.companyIds), ['plus', 'plus', 'plus']);

  const stand = await planLesen(pool, p.userId, JETZT);
  assert.equal(stand.quelle, 'manuell');
  assert.equal(stand.testEndetAm, null);
  assert.equal(stand.abo.status, 'canceled');
  // Unbekannte Person: free ohne Fehler
  assert.deepEqual(await planLesen(pool, ulid(), JETZT), { plan: 'free', quelle: 'free', testEndetAm: null, abo: null });
});

// ---------- testphaseStarten ----------

dbTest('testphaseStarten: nur mit Schalter, einmal, nicht mit Abo oder festem Tarif', async () => {
  const p = await neuePerson({ firmen: 2 });
  assert.deepEqual(await testphaseStarten(pool, p.userId, JETZT, AUS), { gestartet: false, testEndetAm: null, plan: null });
  assert.equal((await nutzerZeile(p.userId)).trial_ends_at, null);

  const r = await testphaseStarten(pool, p.userId, JETZT, AN);
  assert.equal(r.gestartet, true);
  assert.equal(r.plan, 'plus');
  assert.equal(r.testEndetAm.getTime(), spaeter(TESTPHASE_TAGE).getTime());
  assert.equal((await nutzerZeile(p.userId)).trial_ends_at.getTime(), spaeter(TESTPHASE_TAGE).getTime());
  assert.deepEqual(await plaene(p.companyIds), ['plus', 'plus']);
  // Zweiter Start: nichts (auch Wochen später nicht)
  assert.equal((await testphaseStarten(pool, p.userId, spaeter(40), AN)).gestartet, false);
  assert.equal((await nutzerZeile(p.userId)).trial_ends_at.getTime(), spaeter(TESTPHASE_TAGE).getTime());

  const mitAbo = await neuePerson();
  await aboSetzen(mitAbo.userId, { status: 'canceled' });
  assert.equal((await testphaseStarten(pool, mitAbo.userId, JETZT, AN)).gestartet, false, 'früheres Abo: keine Testphase');

  const manuell = await neuePerson();
  await pool.query("UPDATE users SET plan_manual = 'pro' WHERE id = ?", [manuell.userId]);
  assert.equal((await testphaseStarten(pool, manuell.userId, JETZT, AN)).gestartet, false);

  // Abo nur angefangen (Kunde angelegt, Checkout nicht abgeschlossen, status NULL): Testphase startet
  const angefangen = await neuePerson();
  await pool.query('INSERT INTO subscriptions (user_id, stripe_customer_id) VALUES (?, ?)', [angefangen.userId, `cus_${angefangen.userId}`]);
  assert.equal((await testphaseStarten(pool, angefangen.userId, JETZT, AN)).gestartet, true);
});

// ---------- testphaseLauf ----------

dbTest('testphaseLauf: Start für bestehende Inhaber, Hinweis genau einmal, Ablauf setzt zurück', async () => {
  const inhaber = await neuePerson({ firmen: 2, locale: 'en' });
  const nurMitglied = await neuePerson({ firmen: 0 });
  const mitAbo = await neuePerson();
  await aboSetzen(mitAbo.userId, { plan: 'plus' });
  await planAktualisieren(pool, mitAbo.userId, JETZT);
  const nur = [inhaber.userId, nurMitglied.userId, mitAbo.userId];
  const mailer = createMemoryMailer();
  const ctx = (jetzt, e = AN) => ({ jetzt, log: stumm, mailer, appOrigin: 'https://test.saldwell.com', env: e, nur });

  // Ohne Schalter: kein Start
  let r = await testphaseLauf(pool, ctx(JETZT, AUS));
  assert.deepEqual(r, { gestartet: 0, erinnert: 0, abgelaufen: 0, fehler: 0 });

  // Mit Schalter: nur der Inhaber ohne Abo
  r = await testphaseLauf(pool, ctx(JETZT));
  assert.equal(r.gestartet, 1);
  assert.equal(r.erinnert, 0);
  assert.equal((await nutzerZeile(nurMitglied.userId)).trial_ends_at, null);
  assert.equal((await nutzerZeile(mitAbo.userId)).trial_ends_at, null);
  assert.deepEqual(await plaene(inhaber.companyIds), ['plus', 'plus']);
  assert.equal((await testphaseLauf(pool, ctx(JETZT))).gestartet, 0, 'idempotent');

  // Tag 22: noch kein Hinweis
  assert.equal((await testphaseLauf(pool, ctx(spaeter(22)))).erinnert, 0);
  assert.equal(mailer.outbox.length, 0);
  // Tag 23 (7 Tage vor Ende): genau eine Mail in der Sprache der Person, auch bei mehreren Läufen
  r = await testphaseLauf(pool, ctx(spaeter(23.5)));
  assert.equal(r.erinnert, 1);
  await testphaseLauf(pool, ctx(spaeter(24)));
  await testphaseLauf(pool, ctx(spaeter(29)));
  assert.equal(mailer.outbox.length, 1);
  assert.equal(mailer.outbox[0].to, inhaber.email);
  assert.match(mailer.outbox[0].subject, /trial/);
  assert.match(mailer.outbox[0].text, /https:\/\/test\.saldwell\.com\/konto\/abo\.html/);
  assert.ok((await nutzerZeile(inhaber.userId)).trial_reminded_at instanceof Date);
  assert.deepEqual(await plaene(inhaber.companyIds), ['plus', 'plus'], 'vor dem Ende noch Plus');

  // Nach dem Ende: zurück auf Free (auch ohne Schalter), Abo bleibt unberührt
  r = await testphaseLauf(pool, ctx(spaeter(30.1), AUS));
  assert.equal(r.abgelaufen, 1);
  assert.deepEqual(await plaene(inhaber.companyIds), ['free', 'free']);
  r = await testphaseLauf(pool, ctx(spaeter(31)));
  assert.deepEqual(r, { gestartet: 0, erinnert: 0, abgelaufen: 0, fehler: 0 });
  const [[a]] = await pool.query('SELECT plan FROM companies WHERE owner_user_id = ?', [mitAbo.userId]);
  assert.equal(a.plan, 'plus');
  assert.equal(mailer.outbox.length, 1);
});

dbTest('testphaseLauf: Mail scheitert → kein Vermerk, nächster Lauf versucht es noch einmal; unbestätigte Adresse bekommt keine', async () => {
  const p = await neuePerson();
  const unbestaetigt = await neuePerson({ bestaetigt: false });
  const ende = spaeter(5);
  await pool.query('UPDATE users SET trial_ends_at = ? WHERE id IN (?)', [ende, [p.userId, unbestaetigt.userId]]);
  let kaputt = true;
  const gesendet = [];
  const mailer = { async send(m) { if (kaputt) throw new Error('SMTP weg'); gesendet.push(m); } };
  const ctx = { jetzt: JETZT, log: stumm, mailer, appOrigin: 'https://test.saldwell.com', env: AN, nur: [p.userId, unbestaetigt.userId] };
  let r = await testphaseLauf(pool, ctx);
  assert.equal(r.fehler, 1);
  assert.equal((await nutzerZeile(p.userId)).trial_reminded_at, null);
  kaputt = false;
  r = await testphaseLauf(pool, ctx);
  assert.equal(r.erinnert, 1);
  assert.equal(gesendet.length, 1);
  assert.equal(gesendet[0].to, p.email);
  assert.match(gesendet[0].subject, /Testphase/);
  assert.equal((await nutzerZeile(unbestaetigt.userId)).trial_reminded_at, null);
});

// ---------- Registrierung ----------

async function registrieren(t, schalter) {
  const vorher = process.env.TARIFE_DURCHSETZEN;
  if (schalter) process.env.TARIFE_DURCHSETZEN = '1'; else delete process.env.TARIFE_DURCHSETZEN;
  t.after(() => { if (vorher === undefined) delete process.env.TARIFE_DURCHSETZEN; else process.env.TARIFE_DURCHSETZEN = vorher; });
  const app = await buildApp({ logger: false, konto: false });
  const hoch = { limit: 1000, fensterMs: 60_000 };
  await app.register(kontoPlugin, {
    pool, mailer: createMemoryMailer(), appOrigin: ORIGIN, production: false, aufraeumen: false,
    drossel: { anmelden: hoch, registrieren: hoch, registrierenGesamt: hoch, passwortVergessen: hoch, bestaetigungErneut: hoch, bestaetigungAnfordern: hoch },
  });
  await app.ready();
  t.after(() => app.close());
  const email = `abo-reg-${randomBytes(6).toString('hex')}@example.test`;
  const r = await app.inject({
    method: 'POST', url: '/api/konto/registrieren', headers: { origin: ORIGIN },
    payload: { email, passwort: 'sehr-geheimes-passwort-1', zustimmung: true, datenschutz: true },
  });
  assert.equal(r.statusCode, 201, r.body);
  const [[u]] = await pool.query('SELECT id, trial_ends_at FROM users WHERE email = ?', [email]);
  nutzer.push(u.id);
  const [[c]] = await pool.query('SELECT plan FROM companies WHERE owner_user_id = ?', [u.id]);
  return { trialEndsAt: u.trial_ends_at, plan: c.plan };
}

dbTest('Registrierung ohne Schalter: keine Testphase, Free', async (t) => {
  const r = await registrieren(t, false);
  assert.equal(r.trialEndsAt, null);
  assert.equal(r.plan, 'free');
});

dbTest('Registrierung mit Schalter: 30 Tage Plus', async (t) => {
  const vorher = Date.now();
  const r = await registrieren(t, true);
  assert.equal(r.plan, 'plus');
  const tage = (r.trialEndsAt.getTime() - vorher) / TAG;
  assert.ok(tage > TESTPHASE_TAGE - 0.01 && tage < TESTPHASE_TAGE + 0.01, String(tage));
});

// ---------- Neue Firma ----------

dbTest('Neue Firma übernimmt den wirksamen Tarif des Inhabers (Abo), nicht den der aktiven Firma', async (t) => {
  const app = await buildApp({ logger: false, konto: false });
  await app.register(kontoPlugin, { pool, mailer: null, appOrigin: ORIGIN, production: false, aufraeumen: false });
  await app.register(rollenPlugin);
  await app.register(firmenPlugin, { pool });
  await app.ready();
  t.after(() => app.close());
  const p = await neuePerson({ firmen: 1, plan: 'free' });
  await aboSetzen(p.userId, { plan: 'pro' });
  const token = await erstelleSitzung(pool, p.userId);
  const r = await app.inject({
    method: 'POST', url: '/api/firmen', payload: { name: 'Zweite GmbH' },
    headers: { cookie: `${cookieName(false)}=${token}`, origin: ORIGIN },
  });
  assert.equal(r.statusCode, 201, r.body);
  assert.equal(r.json().firma.plan, 'pro');
  const [[c]] = await pool.query('SELECT plan FROM companies WHERE id = ?', [r.json().firma.id]);
  assert.equal(c.plan, 'pro');
});

// ---------- DSGVO-Export ----------

dbTest('Datenexport: Abo-Stand ohne Stripe-Kennungen und eigene Rechnungen ohne PDF/XML', async () => {
  const p = await neuePerson();
  await pool.query('UPDATE users SET trial_ends_at = ? WHERE id = ?', [spaeter(-3), p.userId]);
  await aboSetzen(p.userId, { plan: 'plus' });
  await pool.query("UPDATE subscriptions SET billing = ?, founder = 1, business = 1 WHERE user_id = ?",
    [JSON.stringify({ name: 'Erika Muster', ustId: 'DE123456789' }), p.userId]);
  const id = ulid();
  rechnungen.push(id);
  await pool.query(
    `INSERT INTO billing_invoices (id, user_id, number, kind, stripe_invoice_id, issue_date, period_start, period_end,
       net_cents, tax_cents, gross_cents, buyer, data, xml, pdf, xml_sha256, pdf_sha256)
     VALUES (?, ?, ?, 'rechnung', ?, '2026-12-05', '2026-12-05', '2027-12-04', 3024, 575, 3599, ?, '{}', ?, ?, ?, ?)`,
    [id, p.userId, `SW-T-${id.slice(-8)}`, `in_${id}`, JSON.stringify({ name: 'Erika Muster' }),
      Buffer.from('<xml/>'), Buffer.from('%PDF-1.7'), 'a'.repeat(64), 'b'.repeat(64)]);

  const daten = await sammleDaten(pool, p.userId, { jetzt: JETZT });
  const abo = daten.abo;
  assert.equal(abo.testphaseEndetAm, spaeter(-3).toISOString());
  assert.equal(abo.abo.tarif, 'plus');
  assert.equal(abo.abo.status, 'active');
  assert.equal(abo.abo.gruenderpreis, true);
  assert.equal(abo.abo.unternehmer, true);
  assert.deepEqual(abo.abo.rechnungsanschrift, { name: 'Erika Muster', ustId: 'DE123456789' });
  assert.equal(abo.rechnungen.length, 1);
  assert.deepEqual(
    { nummer: abo.rechnungen[0].nummer, datum: abo.rechnungen[0].datum, brutto: abo.rechnungen[0].bruttoCents, netto: abo.rechnungen[0].nettoCents },
    { nummer: `SW-T-${id.slice(-8)}`, datum: '2026-12-05', brutto: 3599, netto: 3024 });
  const text = JSON.stringify(daten);
  assert.doesNotMatch(text, /cus_|sub_|in_[0-9A-Z]{26}|%PDF|<xml/, 'keine Stripe-Kennungen und keine Binärdaten');

  // Ohne Abo: abo null, leere Liste
  const leer = await neuePerson();
  const d2 = await sammleDaten(pool, leer.userId, { jetzt: JETZT });
  assert.deepEqual(d2.abo, { testphaseEndetAm: null, testphaseHinweisAm: null, festerTarif: null, abo: null, rechnungen: [] });
});

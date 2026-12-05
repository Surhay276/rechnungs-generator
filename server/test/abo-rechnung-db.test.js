// Eigene Abo-Rechnungen (TP24) gegen eine echte MySQL/MariaDB: fortlaufende Nummern (auch parallel),
// Idempotenz, Jahreswechsel, Storno und Teilerstattungen, Versand, Download nur eigener Rechnungen.
// Laufen nur mit DB_HOST und einem DB_NAME mit "test" (oder DB_TEST_ALLOW=1), sonst übersprungen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { createMemoryMailer } from '../mail/index.js';
import {
  aboRechnungErstellen, aboStornoErstellen, aboRechnungSenden, aboRechnungRouten, aboRechnungenListe,
} from '../abo/rechnung.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : false;

let pool;
let app;
const nutzer = [];
const sitzungen = new Map();
const JETZT = new Date('2026-12-05T10:00:00Z');
const sek = (iso) => Math.floor(Date.parse(iso) / 1000);

async function nutzerAnlegen({ locale = 'de', billing = null } = {}) {
  const id = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash, locale) VALUES (?, ?, ?, ?, ?)',
    [id, `abo-${id.toLowerCase()}@example.test`, new Date(), 'x', locale]);
  await pool.query("INSERT INTO subscriptions (user_id, plan, intervall, founder, status, billing) VALUES (?, 'plus', 'monat', 0, 'active', ?)",
    [id, billing ? JSON.stringify(billing) : null]);
  nutzer.push(id);
  sitzungen.set(id, { user: { id, email: `abo-${id.toLowerCase()}@example.test`, locale, emailVerified: true }, company: null, firmen: [] });
  return id;
}

const stripeRechnung = (brutto = 899, lookup = 'saldwell_plus_monat') => ({
  id: `in_test_${randomUUID()}`,
  currency: 'eur',
  amount_paid: brutto,
  total: brutto,
  status_transitions: { paid_at: sek('2026-12-05T09:30:00Z') },
  customer_name: 'Erika Mustermann',
  customer_email: 'erika@example.com',
  customer_address: { line1: 'Heidestraße 17', postal_code: '51147', city: 'Köln', country: 'DE' },
  customer_tax_ids: [],
  lines: { data: [{ amount: brutto, period: { start: sek('2026-12-05T09:30:00Z'), end: sek('2027-01-05T09:30:00Z') }, price: { lookup_key: lookup } }] },
});
const laufend = (nummer) => Number(nummer.split('-')[2]);

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 8 });
  app = await buildApp({ logger: false, konto: false });
  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);
  app.addHook('onRequest', async (request) => { request.konto = sitzungen.get(request.headers['x-test-nutzer']) ?? null; });
  await aboRechnungRouten(app, { pool });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  if (nutzer.length) {
    await pool.query('DELETE FROM billing_invoices WHERE user_id IN (?)', [nutzer]);
    await pool.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
  }
  await pool.end();
});

test('Rechnung anlegen: Nummer, Beträge, Dateien; idempotent über stripe_invoice_id', { skip: SKIP }, async () => {
  const userId = await nutzerAnlegen();
  const inv = stripeRechnung(899);
  const r = await aboRechnungErstellen(pool, { userId, stripeInvoice: inv, jetzt: JETZT });
  assert.match(r.nummer, /^SW-2026-\d{5}$/);
  assert.equal(r.neu, true);
  const [[z]] = await pool.query('SELECT * FROM billing_invoices WHERE id = ?', [r.id]);
  assert.equal(z.user_id, userId);
  assert.equal(z.kind, 'rechnung');
  assert.equal(z.stripe_invoice_id, inv.id);
  assert.deepEqual([Number(z.net_cents), Number(z.tax_cents), Number(z.gross_cents)], [755, 143, 899]);
  assert.equal(z.pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.match(z.xml.toString('utf8'), new RegExp(`<ram:ID>${r.nummer}</ram:ID>`));
  assert.equal(z.xml_sha256.length, 64);

  const nochmal = await aboRechnungErstellen(pool, { userId, stripeInvoice: inv, jetzt: new Date('2026-12-06T10:00:00Z') });
  assert.deepEqual(nochmal, { id: r.id, nummer: r.nummer, neu: false });
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM billing_invoices WHERE stripe_invoice_id = ?', [inv.id]);
  assert.equal(Number(n), 1);

  // 0-€-Rechnung: keine Abo-Rechnung
  assert.equal(await aboRechnungErstellen(pool, { userId, stripeInvoice: stripeRechnung(0), jetzt: JETZT }), null);
});

test('Nummern fortlaufend ohne Lücken, auch parallel; doppelte Zustellung parallel ergibt eine Rechnung', { skip: SKIP }, async () => {
  const userId = await nutzerAnlegen();
  const rechnungen = Array.from({ length: 6 }, () => stripeRechnung(399, 'saldwell_plus_monat_gruender'));
  const doppelt = rechnungen[0];
  const ergebnisse = await Promise.all([
    ...rechnungen.map((inv) => aboRechnungErstellen(pool, { userId, stripeInvoice: inv, jetzt: JETZT })),
    aboRechnungErstellen(pool, { userId, stripeInvoice: doppelt, jetzt: JETZT }),
  ]);
  const neu = ergebnisse.filter((e) => e.neu);
  assert.equal(neu.length, 6);
  const nummern = neu.map((e) => laufend(e.nummer)).sort((a, b) => a - b);
  for (let i = 1; i < nummern.length; i++) assert.equal(nummern[i], nummern[i - 1] + 1, `lückenlos: ${nummern}`);
  assert.equal(ergebnisse[0].id, ergebnisse[6].id);
  const [[{ letzte }]] = await pool.query('SELECT last AS letzte FROM billing_counters WHERE year = 2026');
  assert.ok(Number(letzte) >= nummern.at(-1));
});

test('Jahreswechsel: Silvester 23:30 UTC ist in Berlin schon Neujahr, neue Nummernfolge', { skip: SKIP }, async () => {
  const userId = await nutzerAnlegen();
  const vorher = await aboRechnungErstellen(pool, { userId, stripeInvoice: stripeRechnung(), jetzt: new Date('2026-12-31T22:30:00Z') });
  const nachher = await aboRechnungErstellen(pool, { userId, stripeInvoice: stripeRechnung(), jetzt: new Date('2026-12-31T23:30:00Z') });
  assert.match(vorher.nummer, /^SW-2026-/);
  assert.match(nachher.nummer, /^SW-2027-/);
  const [[z]] = await pool.query('SELECT DATE_FORMAT(issue_date, "%Y-%m-%d") AS d FROM billing_invoices WHERE id = ?', [nachher.id]);
  assert.equal(z.d, '2027-01-01');
  const danach = await aboRechnungErstellen(pool, { userId, stripeInvoice: stripeRechnung(), jetzt: new Date('2027-01-02T10:00:00Z') });
  assert.equal(laufend(danach.nummer), laufend(nachher.nummer) + 1);
});

test('Storno: Bezug auf die Originalnummer, idempotent je Erstattung, Teilerstattungen bis zum Rechnungsbetrag', { skip: SKIP }, async () => {
  const userId = await nutzerAnlegen();
  const inv = stripeRechnung(1799, 'saldwell_pro_monat');
  const andererNutzer = await nutzerAnlegen();

  // Erstattung vor der Rechnung (Webhooks in anderer Reihenfolge): 409, Stripe stellt erneut zu
  await assert.rejects(aboStornoErstellen(pool, { userId, stripeInvoiceId: inv.id, refund: { id: `re_${randomUUID()}`, amount: 500, currency: 'eur' }, jetzt: JETZT }),
    (err) => err.statusCode === 409 && err.code === 'invoice_missing');

  const r = await aboRechnungErstellen(pool, { userId, stripeInvoice: inv, jetzt: JETZT });
  // fremde Rechnung: nicht gefunden
  await assert.rejects(aboStornoErstellen(pool, { userId: andererNutzer, stripeInvoiceId: inv.id, refund: { id: `re_${randomUUID()}`, amount: 100 }, jetzt: JETZT }),
    (err) => err.code === 'invoice_missing');

  const teil = { id: `re_${randomUUID()}`, amount: 500, currency: 'eur', created: sek('2026-12-07T10:00:00Z') };
  const s1 = await aboStornoErstellen(pool, { userId, stripeInvoiceId: inv.id, refund: teil, jetzt: new Date('2026-12-07T10:00:00Z') });
  assert.equal(s1.neu, true);
  assert.equal(laufend(s1.nummer), laufend(r.nummer) + 1);
  assert.deepEqual(await aboStornoErstellen(pool, { userId, stripeInvoiceId: inv.id, refund: teil, jetzt: JETZT }), { ...s1, neu: false });

  const [[z]] = await pool.query('SELECT kind, stripe_invoice_id, stripe_refund_id, gross_cents, data, xml FROM billing_invoices WHERE id = ?', [s1.id]);
  const data = typeof z.data === 'string' ? JSON.parse(z.data) : z.data;
  assert.equal(z.kind, 'storno');
  assert.equal(z.stripe_invoice_id, null);
  assert.equal(z.stripe_refund_id, teil.id);
  assert.equal(Number(z.gross_cents), 500);
  assert.equal(data.reference.number, r.nummer);
  assert.equal(data.abo.stripeInvoiceId, inv.id);
  assert.match(z.xml.toString('utf8'), new RegExp(`<ram:TypeCode>381</ram:TypeCode>[\\s\\S]*<ram:IssuerAssignedID>${r.nummer}</ram:IssuerAssignedID>`));

  // zu viel: 500 + 1300 > 1799
  await assert.rejects(aboStornoErstellen(pool, { userId, stripeInvoiceId: inv.id, refund: { id: `re_${randomUUID()}`, amount: 1300 }, jetzt: JETZT }),
    (err) => err.statusCode === 409 && err.code === 'refund_too_high');
  const s2 = await aboStornoErstellen(pool, { userId, stripeInvoiceId: inv.id, refund: { id: `re_${randomUUID()}`, amount: 1299 }, jetzt: JETZT });
  assert.equal(s2.neu, true);

  const liste = await aboRechnungenListe(pool, userId);
  assert.equal(liste.length, 3);
  assert.deepEqual(liste.map((x) => x.art).sort(), ['rechnung', 'storno', 'storno']);
  assert.equal(liste.find((x) => x.id === r.id).bruttoCents, 1799);
});

test('Versand: Mail in der Sprache des Kontos mit PDF und XML, sent_at gesetzt, kein Doppelversand', { skip: SKIP }, async () => {
  const userId = await nutzerAnlegen({ locale: 'en', billing: { name: 'Jane Doe', email: 'billing@example.com' } });
  const r = await aboRechnungErstellen(pool, { userId, stripeInvoice: stripeRechnung(14399, 'saldwell_pro_jahr'), jetzt: JETZT });
  const mailer = createMemoryMailer();
  const erg = await aboRechnungSenden(pool, mailer, r.id);
  assert.deepEqual(erg, { gesendet: true, an: 'billing@example.com' });
  assert.equal(mailer.outbox.length, 1);
  const m = mailer.outbox[0];
  assert.equal(m.to, 'billing@example.com');
  assert.match(m.subject, new RegExp(`^Your Saldwell invoice ${r.nummer}`));
  assert.deepEqual(m.attachments.map((a) => a.filename), [`${r.nummer}.pdf`, `${r.nummer}.xml`]);
  const [[z]] = await pool.query('SELECT sent_at FROM billing_invoices WHERE id = ?', [r.id]);
  assert.ok(z.sent_at);
  assert.deepEqual(await aboRechnungSenden(pool, mailer, r.id), { gesendet: false, an: null });
  assert.equal(mailer.outbox.length, 1);
  await aboRechnungSenden(pool, mailer, r.id, { erneut: true });
  assert.equal(mailer.outbox.length, 2);
  await assert.rejects(aboRechnungSenden(pool, mailer, ulid()), (err) => err.statusCode === 404);
});

test('Download: nur eigene Rechnungen, sonst 404; ohne Anmeldung 401', { skip: SKIP }, async () => {
  const eigen = await nutzerAnlegen();
  const fremd = await nutzerAnlegen();
  const r = await aboRechnungErstellen(pool, { userId: eigen, stripeInvoice: stripeRechnung(), jetzt: JETZT });

  const pdf = await app.inject({ method: 'GET', url: `/api/abo/rechnungen/${r.id}/pdf`, headers: { 'x-test-nutzer': eigen } });
  assert.equal(pdf.statusCode, 200);
  assert.equal(pdf.headers['content-type'], 'application/pdf');
  assert.match(pdf.headers['content-disposition'], new RegExp(`attachment; filename="${r.nummer}\\.pdf"`));
  assert.equal(pdf.rawPayload.subarray(0, 5).toString('latin1'), '%PDF-');
  const xml = await app.inject({ method: 'GET', url: `/api/abo/rechnungen/${r.id}/xml`, headers: { 'x-test-nutzer': eigen } });
  assert.equal(xml.statusCode, 200);
  assert.match(xml.headers['content-type'], /^application\/xml/);
  assert.match(xml.body, /urn:xeinkauf\.de:kosit:xrechnung_3\.0/);

  for (const url of [`/api/abo/rechnungen/${r.id}/pdf`, `/api/abo/rechnungen/${r.id}/xml`]) {
    const res = await app.inject({ method: 'GET', url, headers: { 'x-test-nutzer': fremd } });
    assert.equal(res.statusCode, 404, url);
  }
  assert.equal((await app.inject({ method: 'GET', url: '/api/abo/rechnungen/kaputt/pdf', headers: { 'x-test-nutzer': eigen } })).statusCode, 404);
  assert.equal((await app.inject({ method: 'GET', url: `/api/abo/rechnungen/${r.id}/pdf` })).statusCode, 401);
});

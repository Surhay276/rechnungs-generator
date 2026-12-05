// Ende-zu-Ende-Test der Phase F mit der echten App (buildApp mit Konto, CSRF und allen Plugins):
// Registrieren, Rechnung abschließen, Ampel, Versand, Zahlstatus, Erinnerung per Zeitplan,
// Angebot zur Rechnung, Serie erzeugt Monatsrechnung, Zeitplan-Route mit Token.
// Läuft nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildApp, plusVersenden } from '../app.js';
import { createPool } from '../db/pool.js';
import { createMemoryMailer } from '../mail/index.js';
import { erstelleZeitplan } from '../plus/zeitplan.js';
import { erinnerungenLauf } from '../zahlung/index.js';
import { serienLauf } from '../serien/index.js';
import { archivAufraeumen } from './archiv-aufraeumen.js';
import { sampleSettings, sampleInvoice } from '../../shared/samples.mjs';
import { finalizeInvoice } from '../../shared/lock.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

const ORIGIN = 'http://localhost';
const TOKEN = 'z'.repeat(40);
let pool;
let app;
let mailer;
let uhr = new Date('2026-12-10T10:00:00Z');
let companyId;
let userId;
let cookie;

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 6 });
  mailer = createMemoryMailer();
  const versenden = plusVersenden(pool, mailer);
  const zeitplan = erstelleZeitplan({
    pool,
    log: { info() {}, warn() {}, error() {} },
    uhr: () => uhr,
    jobs: [
      { name: 'serien', lauf: (p, ctx) => serienLauf(p, { ...ctx, versenden, nurFirmen: [companyId] }) },
      { name: 'erinnerungen', lauf: (p, ctx) => erinnerungenLauf(p, { ...ctx, mailer, nurFirmen: [companyId] }) },
    ],
  });
  app = await buildApp({ logger: false, db: { pool, ping: async () => {} }, mailer, appOrigin: ORIGIN, zeitplan, zeitplanToken: TOKEN });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  try {
  if (companyId) {
    for (const t of ['invoice_payments', 'recurring_invoices', 'offers', 'mail_sends']) await pool.query(`DELETE FROM ${t} WHERE company_id = ?`, [companyId]);
    await archivAufraeumen(pool, [companyId]);
    for (const t of ['mail_sends', 'offers', 'recurring_invoices', 'customers', 'audit_log', 'company_members', 'sessions']) {
      await pool.query(`DELETE FROM ${t} WHERE ${t === 'sessions' ? 'user_id' : 'company_id'} = ?`, [t === 'sessions' ? userId : companyId]).catch(() => {});
    }
    await pool.query('DELETE FROM companies WHERE id = ?', [companyId]);
  }
  if (userId) await pool.query('DELETE FROM users WHERE id = ?', [userId]).catch(() => {});
  } finally {
    await pool.end();
  }
});

const anfrage = (method, url, payload, headers = {}) => app.inject({
  method, url, payload, headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}), ...headers },
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

dbTest('Phase F von Anfang bis Ende', async () => {
  // Konto anlegen, bestätigen, anmelden
  const email = `plus-${randomUUID().slice(0, 8)}@example.test`;
  const reg = await anfrage('POST', '/api/konto/registrieren', { email, passwort: 'ein sehr gutes Passwort 123', firma: 'Plus GmbH', zustimmung: true, datenschutz: true });
  assert.equal(reg.statusCode, 201, reg.body);
  const [[u]] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  userId = u.id;
  await pool.query('UPDATE users SET email_verified_at = NOW(3) WHERE id = ?', [userId]);
  const [[m]] = await pool.query('SELECT company_id FROM company_members WHERE user_id = ?', [userId]);
  companyId = m.company_id;
  const an = await app.inject({ method: 'POST', url: '/api/konto/anmelden', payload: { email, passwort: 'ein sehr gutes Passwort 123' }, headers: { origin: ORIGIN } });
  assert.equal(an.statusCode, 200, an.body);
  cookie = String(an.headers['set-cookie']).split(';')[0];
  mailer.outbox.length = 0; // Bestätigungsmail der Registrierung

  // Firmeneinstellungen und abgeschlossene Rechnung (fällig am 2026-12-01)
  const settings = sampleSettings();
  settings.company.email = 'buchhaltung@plus.example';
  const fv = (await anfrage('GET', '/api/firma')).json().settingsVersion;
  const e = await anfrage('PUT', '/api/firma/einstellungen', { settings, version: fv });
  assert.equal(e.statusCode, 200, e.body);
  const inv = sampleInvoice();
  inv.id = randomUUID();
  inv.number = 'RE-2026-0001';
  inv.date = '2026-11-01';
  inv.paymentDays = 'custom';
  inv.dueDate = '2026-12-01';
  inv.customer = { ...inv.customer, email: 'kunde@example.com' };
  const fertig = finalizeInvoice(inv, settings, { now: Date.parse('2026-11-01T09:00:00Z') });
  const p = await anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: fertig });
  assert.equal(p.statusCode, 200, p.body);

  // Ampel
  const a = await anfrage('GET', `/api/ampel/rechnung/${inv.id}`);
  assert.equal(a.statusCode, 200, a.body);
  assert.notEqual(a.json().stufe, 'rot', a.body);

  // Versand mit PDF und XML
  const v = await anfrage('POST', `/api/versand/rechnung/${inv.id}`, { an: 'kunde@example.com', anhang: 'beide' });
  assert.equal(v.statusCode, 200, v.body);
  assert.equal(mailer.outbox.length, 1);
  assert.equal(mailer.outbox[0].attachments.length, 2);
  assert.equal(mailer.outbox[0].replyTo, 'buchhaltung@plus.example');

  // Zahlstatus: überfällig
  const z = (await anfrage('GET', '/api/zahlstatus')).json();
  const zeile = z.rechnungen.find((r) => r.clientId === inv.id);
  assert.equal(zeile.zahlstatus, 'ueberfaellig');

  // Erinnerungen einschalten, Zeitplan per Token anstoßen: genau eine Erinnerung
  const ein = await anfrage('PUT', '/api/erinnerungen/einstellungen', { erinnerungen: { aktiv: true } });
  assert.equal(ein.statusCode, 200, ein.body);
  const ohneToken = await app.inject({ method: 'POST', url: '/api/intern/zeitplan' });
  assert.equal(ohneToken.statusCode, 404);
  const lauf = await app.inject({ method: 'POST', url: '/api/intern/zeitplan', headers: { authorization: `Bearer ${TOKEN}` } });
  assert.equal(lauf.statusCode, 200, lauf.body);
  assert.equal(lauf.json().ergebnis?.erinnerungen?.gesendet, 1, lauf.body);
  assert.equal(mailer.outbox.length, 2);
  const nochmal = await app.inject({ method: 'POST', url: '/api/intern/zeitplan', headers: { authorization: `Bearer ${TOKEN}` } });
  assert.equal(nochmal.json().ergebnis?.erinnerungen?.gesendet, 0, nochmal.body);

  // Bezahlt: keine weiteren Erinnerungen
  const b = await anfrage('POST', `/api/zahlstatus/${inv.id}/bezahlt`, { datum: '2026-12-02' });
  assert.equal(b.statusCode, 200, b.body);

  // Angebot mit einem Klick zur Rechnung
  const ang = { ...sampleInvoice(), id: randomUUID(), number: 'AN-2026-001', date: '2026-12-10' };
  assert.equal((await anfrage('PUT', `/api/angebote/${ang.id}`, { data: ang })).statusCode, 200);
  const pdf = await anfrage('GET', `/api/angebote/${ang.id}/pdf`);
  assert.equal(pdf.statusCode, 200);
  assert.equal(pdf.rawPayload.subarray(0, 5).toString(), '%PDF-');
  const um = await anfrage('POST', `/api/angebote/${ang.id}/umwandeln`, {});
  assert.equal(um.statusCode, 200, um.body);
  const neu = await anfrage('GET', `/api/rechnungen/${um.json().invoiceClientId}`);
  assert.equal(neu.json().status, 'entwurf');

  // Serie: Monatsrechnung entsteht automatisch im Zeitplan
  const s = await anfrage('POST', '/api/serien', {
    vonRechnung: inv.id, name: 'Wartung', intervall: 'monat', naechstesDatum: '2026-12-10', modus: 'abschliessen',
  });
  assert.equal(s.statusCode, 200, s.body);
  uhr = new Date('2026-12-10T11:00:00Z');
  const sl = await app.inject({ method: 'POST', url: '/api/intern/zeitplan', headers: { authorization: `Bearer ${TOKEN}` } });
  assert.equal(sl.json().ergebnis?.serien?.erstellt, 1, sl.body);
  const serie = (await anfrage('GET', '/api/serien')).json().serien[0];
  assert.equal(serie.naechstesDatum, '2027-01-10');
  const erstellt = serie.laeufe[0];
  const r = await anfrage('GET', `/api/rechnungen/${erstellt.invoiceClientId}`);
  assert.equal(r.json().status, 'erstellt');
});

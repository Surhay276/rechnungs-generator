// Integrationstests der Ampel-API (server/ampel/index.js) gegen eine echte MySQL/MariaDB.
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
// Unabhängig vom Konto-Plugin: ein eigener onRequest-Hook setzt request.konto
// aus dem Test-Header x-test-firma (nur in diesen Tests).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { ampelPlugin, ampel } from '../ampel/index.js';
import { sampleSettings, sampleInvoice } from '../../shared/samples.mjs';
import { finalizeInvoice } from '../../shared/lock.js';
import { archivAufraeumen } from './archiv-aufraeumen.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

let pool;
let app;
const konten = new Map();
const firmen = [];
const nutzer = [];

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 4 });
  app = await buildApp({ logger: false, konto: false });
  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);
  app.addHook('onRequest', async (request) => {
    const id = request.headers['x-test-firma'];
    request.konto = (typeof id === 'string' && konten.get(id)) || null;
  });
  await app.register(ampelPlugin, { pool });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  if (firmen.length) {
    await archivAufraeumen(pool, firmen);
    await pool.query('DELETE FROM audit_log WHERE company_id IN (?)', [firmen]);
    await pool.query('DELETE FROM company_members WHERE company_id IN (?)', [firmen]);
    await pool.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
  }
  if (nutzer.length) await pool.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

async function neueFirma(settings = sampleSettings(), { locale = 'de' } = {}) {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `ampel-${userId.toLowerCase()}@example.test`, new Date(), 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan, settings) VALUES (?, ?, ?, ?, ?)',
    [companyId, userId, 'Ampelfirma', 'free', settings ? JSON.stringify(settings) : null]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  nutzer.push(userId);
  firmen.push(companyId);
  konten.set(companyId, {
    user: { id: userId, email: 'x@example.test', locale, emailVerified: true },
    company: { id: companyId, name: 'Ampelfirma', plan: 'free', role: 'owner' },
  });
  const anfrage = (method, url, payload) => app.inject({ method, url, payload, headers: { 'x-test-firma': companyId } });

  /** Rechnung per SQL (Entwurf; abgeschlossen ohne Festschreibung, reicht für die Ampel). */
  async function rechnung(data) {
    const clientId = data.id;
    await pool.query(
      `INSERT INTO invoices (id, company_id, client_id, number, status, issue_date, customer_name, data, created_by)
       VALUES (?, ?, ?, ?, 'entwurf', ?, ?, ?, ?)`,
      [ulid(), companyId, clientId, data.number, data.date, data.customer?.name ?? null, JSON.stringify(data), userId]);
    return clientId;
  }
  return { companyId, anfrage, rechnung };
}

let laufend = 100;
const neueRechnung = (over = {}) => ({ ...sampleInvoice(), id: randomUUID(), number: `RE-2026-${String(++laufend).padStart(4, '0')}`, ...over });

dbTest('ohne Anmeldung: 401', async () => {
  const r1 = await app.inject({ method: 'GET', url: '/api/ampel/rechnung/abc' });
  assert.equal(r1.statusCode, 401);
  const r2 = await app.inject({ method: 'POST', url: '/api/ampel', payload: { data: sampleInvoice() } });
  assert.equal(r2.statusCode, 401);
});

dbTest('GET: gespeicherte Rechnung prüfen, 404 für fremde und unbekannte', async () => {
  const f = await neueFirma();
  const id = await f.rechnung(neueRechnung());
  const r = await f.anfrage('GET', `/api/ampel/rechnung/${id}`);
  assert.equal(r.statusCode, 200);
  const body = r.json();
  assert.ok(['gruen', 'gelb'].includes(body.stufe), JSON.stringify(body));
  assert.ok(!body.punkte.some((p) => p.stufe === 'rot'));

  const kaputt = await f.rechnung(neueRechnung({ customer: { ...sampleInvoice().customer, street: '' } }));
  const r2 = await f.anfrage('GET', `/api/ampel/rechnung/${kaputt}?sprache=en`);
  assert.equal(r2.json().stufe, 'rot');
  assert.equal(r2.json().punkte[0].titel, 'Customer street');

  const andere = await neueFirma();
  assert.equal((await andere.anfrage('GET', `/api/ampel/rechnung/${id}`)).statusCode, 404);
  assert.equal((await f.anfrage('GET', '/api/ampel/rechnung/gibt-es-nicht')).statusCode, 404);
  assert.equal((await f.anfrage('GET', '/api/ampel/rechnung/%20x')).statusCode, 400);
});

dbTest('GET: doppelte Nummer in der Firma ist rot', async () => {
  const f = await neueFirma();
  const a = await f.rechnung(neueRechnung({ number: 'RE-2026-0042' }));
  await f.rechnung(neueRechnung({ number: 'RE-2026-0042' }));
  const r = (await f.anfrage('GET', `/api/ampel/rechnung/${a}`)).json();
  assert.equal(r.stufe, 'rot');
  assert.ok(r.punkte.some((p) => p.feld === 'number' && p.regel === 'BR-02'));
});

dbTest('GET: abgeschlossene Rechnung nutzt die eingefrorenen Einstellungen', async () => {
  const f = await neueFirma();
  const fest = { ...finalizeInvoice(neueRechnung(), sampleSettings()) };
  const id = await f.rechnung(fest);
  await pool.query("UPDATE invoices SET status = 'erstellt' WHERE company_id = ? AND client_id = ?", [f.companyId, id]);
  // Firmeneinstellungen danach kaputt machen
  const kaputt = sampleSettings();
  kaputt.company.street = '';
  await pool.query('UPDATE companies SET settings = ? WHERE id = ?', [JSON.stringify(kaputt), f.companyId]);
  const r = (await f.anfrage('GET', `/api/ampel/rechnung/${id}`)).json();
  assert.notEqual(r.stufe, 'rot', JSON.stringify(r));
});

dbTest('POST: ungespeicherter Stand, ohne settings gelten die Firmeneinstellungen', async () => {
  const s = sampleSettings();
  s.company.taxId = '';
  const f = await neueFirma(s, { locale: 'tr' });
  const data = neueRechnung();
  const r = await f.anfrage('POST', '/api/ampel', { data });
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().stufe, 'rot');
  assert.ok(r.json().punkte.some((p) => p.feld === 'company.taxId'));
  assert.equal(r.json().titel, ampel(data, s, { sprache: 'tr' }).titel, 'Sprache aus dem Konto');

  const mit = await f.anfrage('POST', '/api/ampel?sprache=de', { data, settings: sampleSettings() });
  assert.equal(mit.statusCode, 200);
  assert.notEqual(mit.json().stufe, 'rot');
});

dbTest('POST: ungültige Anfragen 400, zu groß 413', async () => {
  const f = await neueFirma();
  assert.equal((await f.anfrage('POST', '/api/ampel', { foo: 1 })).statusCode, 400);
  assert.equal((await f.anfrage('POST', '/api/ampel', { data: [] })).statusCode, 400);
  assert.equal((await f.anfrage('POST', '/api/ampel', { data: {}, settings: 'x' })).statusCode, 400);
  const gross = { data: { ...sampleInvoice(), note: 'x'.repeat(1024 * 1024 + 10) } };
  assert.equal((await f.anfrage('POST', '/api/ampel', gross)).statusCode, 413);
});

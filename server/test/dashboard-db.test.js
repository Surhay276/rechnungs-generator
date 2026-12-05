// Integrationstests Dashboard (GET /api/dashboard) gegen eine echte MySQL/MariaDB.
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
// request.konto setzt ein eigener onRequest-Hook aus dem Test-Header x-test-firma.
// Prüft auch, dass die Route nichts schreibt (due_date bleibt leer, updated_at unverändert).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { dashboardPlugin } from '../dashboard/index.js';
import { createMemoryMailer } from '../mail/index.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

let pool;
let app;
const uhrZeit = new Date('2026-12-05T10:00:00Z');
const konten = new Map();
const firmen = [];
const nutzer = [];

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 8 });
  app = await buildApp({ logger: false, konto: false });
  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);
  app.addHook('onRequest', async (request) => {
    const id = request.headers['x-test-firma'];
    request.konto = (typeof id === 'string' && konten.get(id)) || null;
  });
  await app.register(dashboardPlugin, { pool, uhr: () => uhrZeit });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  if (firmen.length) {
    const conn = await pool.getConnection();
    try {
      await conn.query('SET @saldwell_aufbewahrung_abgelaufen = 1');
      for (const t of ['invoice_payments', 'offers', 'archive_log', 'invoice_documents', 'invoices', 'audit_log', 'company_members']) {
        await conn.query(`DELETE FROM ${t} WHERE company_id IN (?)`, [firmen]);
      }
      await conn.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
      if (nutzer.length) await conn.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
    } finally {
      conn.destroy(); // nie mit gesetzter Variable zurück in den Pool
    }
  }
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

async function neueFirma({ plan = 'free', bestaetigt = true } = {}) {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `dashboard-${userId.toLowerCase()}@example.test`, bestaetigt ? new Date() : null, 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan, settings) VALUES (?, ?, ?, ?, ?)',
    [companyId, userId, 'Muster GmbH', plan, JSON.stringify({ company: { name: 'Muster GmbH' } })]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  nutzer.push(userId);
  firmen.push(companyId);
  konten.set(companyId, {
    user: { id: userId, email: 'x@example.test', locale: 'de', emailVerified: bestaetigt },
    company: { id: companyId, name: 'Muster GmbH', plan, role: 'owner' },
  });
  const abrufen = () => app.inject({ method: 'GET', url: '/api/dashboard', headers: { 'x-test-firma': companyId } });
  let nr = 0;

  async function rechnung({
    status = 'erstellt', kind = 'invoice', datum = '2026-11-01', paymentDays = 14, cents = 11900, waehrung = 'EUR',
    dueDate = null, gesendet = true, bezahlt = 0, zahlstatus = 'offen', paidAt = null, finalisiert = uhrZeit,
    geaendert = new Date('2026-11-01T09:00:00Z'), quelle = 'app',
  } = {}) {
    const id = ulid();
    const clientId = randomUUID();
    const nummer = `RE-${String(++nr).padStart(3, '0')}-${companyId.slice(-6)}`;
    const data = { id: clientId, number: nummer, kind, status, date: datum, currency: waehrung, paymentDays, customer: { name: 'Kunde AG' },
      items: [{ description: 'Beratung', quantity: '1', unitPrice: '100,00', taxType: 'S19' }] };
    await pool.query(
      `INSERT INTO invoices (id, company_id, client_id, number, final_number, status, kind, issue_date, due_date, customer_name, currency,
         total_gross_cents, paid_cents, payment_status, paid_at, data, source, finalized_at, created_by, sent_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Kunde AG', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, companyId, clientId, nummer, status === 'erstellt' ? nummer : null, status, kind, datum, dueDate, waehrung,
        cents, bezahlt, zahlstatus, paidAt, JSON.stringify(data), quelle, status === 'erstellt' ? finalisiert : null, userId,
        gesendet ? new Date('2026-11-01T09:00:00Z') : null, geaendert]);
    return { id, clientId, nummer };
  }
  async function zahlung(invoiceId, cents, tag, { geloescht = false } = {}) {
    await pool.query(
      `INSERT INTO invoice_payments (id, company_id, invoice_id, amount_cents, paid_on, created_by, created_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [ulid(), companyId, invoiceId, cents, tag, userId, new Date(), geloescht ? new Date() : null]);
  }
  async function angebot(status) {
    await pool.query('INSERT INTO offers (id, company_id, client_id, status, data) VALUES (?, ?, ?, ?, ?)',
      [ulid(), companyId, randomUUID(), status, '{}']);
  }
  return { companyId, abrufen, rechnung, zahlung, angebot };
}

dbTest('ohne Anmeldung 401, unbestätigte E-Mail 403 wie /api/nutzung', async () => {
  const r = await app.inject({ method: 'GET', url: '/api/dashboard' });
  assert.equal(r.statusCode, 401);
  assert.equal(r.json().code, 'auth_required');
  const f = await neueFirma({ bestaetigt: false });
  const u = await f.abrufen();
  assert.equal(u.statusCode, 403);
  assert.equal(u.json().code, 'email_unverified');
});

dbTest('leere Firma: alles 0, Free-Grenze aus grenze.js', async () => {
  const f = await neueFirma();
  const r = await f.abrufen();
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.json(), {
    monat: '2026-12',
    naechsterReset: '2027-01-01',
    kennzahlen: {
      offen: { anzahl: 0, summen: {} }, ueberfaellig: { anzahl: 0, summen: {} }, bezahltMonat: { anzahl: 0, summen: {} },
    },
    letzte: [],
    schritte: { entwuerfe: 0, ungesendet: 0, ueberfaellig: 0, angeboteOffen: 0, serienFehler: 0, erinnerungenAus: false },
    backup: { plan: 'free', erstellt: 0, grenze: 3, verbleibend: 3, gesichert: 0 },
    ansicht: { aus: [], einrichtung: true },
  });
});

dbTest('Kennzahlen, Schritte, letzte und Backup; schreibt nichts', async () => {
  const f = await neueFirma({ plan: 'plus' });
  // offen, Fälligkeit fehlt in der Spalte (wird nur berechnet: 01.12. + 14 = 15.12.)
  const offen = await f.rechnung({ datum: '2026-12-01', cents: 11900, gesendet: false, geaendert: new Date('2026-12-04T10:00:00Z') });
  // überfällig mit Teilzahlungen: 30 € im November, 20 € im Dezember, eine gelöschte zählt nicht
  const teil = await f.rechnung({ cents: 20000, dueDate: '2026-11-15', bezahlt: 5000, zahlstatus: 'teilweise' });
  await f.zahlung(teil.id, 3000, '2026-11-20');
  await f.zahlung(teil.id, 2000, '2026-12-01');
  await f.zahlung(teil.id, 999, '2026-12-02', { geloescht: true });
  // überfällig in USD
  await f.rechnung({ cents: 30000, waehrung: 'USD', dueDate: '2026-12-01' });
  // bezahlt im Dezember per Zahlung, und eine ohne Zahlungszeilen (paid_at im Dezember)
  const voll = await f.rechnung({ cents: 4000, dueDate: '2026-11-15', bezahlt: 4000, zahlstatus: 'bezahlt', paidAt: '2026-12-03' });
  await f.zahlung(voll.id, 4000, '2026-12-03');
  await f.rechnung({ cents: 6000, dueDate: '2026-11-15', bezahlt: 6000, zahlstatus: 'bezahlt', paidAt: '2026-12-04', gesendet: false });
  // bezahlt im November: zählt nicht
  const nov = await f.rechnung({ cents: 7000, dueDate: '2026-11-15', bezahlt: 7000, zahlstatus: 'bezahlt', paidAt: '2026-11-30' });
  await f.zahlung(nov.id, 7000, '2026-11-30');
  // Storno: nie offen, nicht ungesendet
  await f.rechnung({ kind: 'storno', cents: -11900, gesendet: false, finalisiert: new Date('2026-10-01T10:00:00Z') });
  // Entwürfe (einer neuester Stand) und ein gelöschter
  const entwurf = await f.rechnung({ status: 'entwurf', datum: '2026-12-05', geaendert: new Date('2026-12-05T09:00:00Z') });
  await f.rechnung({ status: 'entwurf' });
  const weg = await f.rechnung({ status: 'entwurf', geaendert: new Date('2026-12-05T09:30:00Z') });
  await pool.query('UPDATE invoices SET deleted_at = ? WHERE id = ?', [new Date(), weg.id]);
  // Angebote: drei offen, zwei abgeschlossen
  for (const s of ['entwurf', 'gesendet', 'angenommen', 'abgelehnt', 'umgewandelt']) await f.angebot(s);

  const [[vorher]] = await pool.query('SELECT due_date, updated_at FROM invoices WHERE id = ?', [offen.id]);
  const r = await f.abrufen();
  assert.equal(r.statusCode, 200);
  const d = r.json();
  assert.equal(d.monat, '2026-12');
  assert.deepEqual(d.kennzahlen.offen, { anzahl: 3, summen: { EUR: 26900, USD: 30000 } });
  assert.deepEqual(d.kennzahlen.ueberfaellig, { anzahl: 2, summen: { EUR: 15000, USD: 30000 } });
  assert.deepEqual(d.kennzahlen.bezahltMonat, { anzahl: 3, summen: { EUR: 12000 } });
  const { serienFehler, erinnerungenAus, ...schritte } = d.schritte;
  assert.deepEqual(schritte, { entwuerfe: 2, ungesendet: 1, ueberfaellig: 2, angeboteOffen: 3 });
  assert.equal(serienFehler, 0);
  assert.equal(typeof erinnerungenAus, 'boolean');
  // 7 abgeschlossen in der Cloud, alle im Dezember abgeschlossen außer dem Storno (Oktober)
  assert.deepEqual(d.backup, { plan: 'plus', erstellt: 6, grenze: 200, verbleibend: 194, gesichert: 7 });

  assert.equal(d.letzte.length, 5);
  assert.equal(d.letzte[0].clientId, entwurf.clientId);
  assert.equal(d.letzte[0].status, 'entwurf');
  assert.equal(d.letzte[0].zahlstatus, null);
  assert.equal(d.letzte[0].tageUeberfaellig, null);
  assert.equal(d.letzte[0].dueDate, '2026-12-19');
  assert.equal(d.letzte[1].clientId, offen.clientId);
  assert.equal(d.letzte[1].dueDate, '2026-12-15');
  assert.equal(d.letzte[1].zahlstatus, 'offen');
  assert.equal(d.letzte[1].tageUeberfaellig, 0);
  assert.equal(d.letzte[1].sentAt, null);
  assert.ok(d.letzte.every((e) => e.clientId !== weg.clientId));

  const [[nachher]] = await pool.query('SELECT due_date, updated_at FROM invoices WHERE id = ?', [offen.id]);
  assert.equal(nachher.due_date, null);
  assert.equal(nachher.updated_at.getTime(), vorher.updated_at.getTime());
});

dbTest('nur die aktive Firma', async () => {
  const a = await neueFirma();
  const b = await neueFirma();
  await a.rechnung({ cents: 5000, dueDate: '2026-12-20' });
  const r = await b.abrufen();
  assert.equal(r.json().kennzahlen.offen.anzahl, 0);
  assert.equal(r.json().backup.gesichert, 0);
  assert.equal(r.json().letzte.length, 0);
});

dbTest('in buildApp registriert (Route vorhanden)', async () => {
  const voll = await buildApp({ logger: false, db: { pool, ping: async () => {} }, mailer: createMemoryMailer() });
  await voll.ready();
  try {
    assert.ok(voll.hasRoute({ method: 'GET', url: '/api/dashboard' }));
    const r = await voll.inject({ method: 'GET', url: '/api/dashboard' });
    assert.equal(r.statusCode, 401);
  } finally {
    await voll.close();
  }
});

// Angebote-API gegen MySQL/MariaDB: speichern, lesen, PDF, Status, Versand, Umwandeln.
// Nur mit DB_HOST und DB_NAME mit "test". request.konto kommt aus dem Test-Header x-test-firma.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { createMemoryMailer } from '../mail/index.js';
import { datenPlugin } from '../daten/index.js';
import { angebotePlugin } from '../angebote/index.js';
import { heuteBerlin } from '../archiv/index.js';
import { archivAufraeumen } from './archiv-aufraeumen.js';
import { sampleSettings, sampleInvoice } from '../../shared/samples.mjs';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1') ? 'DB_NAME enthält nicht "test"' : null;

let pool;
let app;
const mailer = createMemoryMailer();
const firmen = [];
const nutzer = [];
const konten = new Map();

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 6 });
  app = await buildApp({ logger: false, konto: false });
  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);
  app.addHook('onRequest', async (request) => { request.konto = konten.get(request.headers['x-test-firma']) ?? null; });
  await app.register(datenPlugin, { pool });
  await app.register(angebotePlugin, { pool, mailer, versandDrossel: { limit: 3, fensterMs: 60_000 } });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  if (firmen.length) {
    await archivAufraeumen(pool, firmen);
    await pool.query('DELETE FROM audit_log WHERE company_id IN (?)', [firmen]);
    await pool.query('DELETE FROM company_assets WHERE company_id IN (?)', [firmen]);
    await pool.query('DELETE FROM company_members WHERE company_id IN (?)', [firmen]);
    await pool.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
  }
  if (nutzer.length) await pool.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => { if (SKIP) { t.skip(SKIP); return; } await fn(t); });
}

async function neueFirma(plan = 'plus') {
  const userId = ulid();
  const companyId = ulid();
  const email = `an-${userId.toLowerCase()}@example.test`;
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)', [userId, email, new Date(), 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan, settings) VALUES (?, ?, ?, ?, ?)',
    [companyId, userId, 'Testfirma', plan, JSON.stringify(sampleSettings())]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  nutzer.push(userId);
  firmen.push(companyId);
  konten.set(companyId, {
    user: { id: userId, email, locale: 'de', emailVerified: true },
    company: { id: companyId, name: 'Testfirma', plan, role: 'owner' },
  });
  const anfrage = (method, url, payload) => app.inject({ method, url, payload, headers: { 'x-test-firma': companyId } });
  return { userId, companyId, email, anfrage };
}

const angebot = (over = {}) => {
  const id = over.id ?? randomUUID();
  return { ...sampleInvoice('2026-12-01'), id, number: `AN-${id.slice(0, 4)}`, ...over };
};

dbTest('Angebot speichern, lesen, auflisten, ändern mit Version', async () => {
  const f = await neueFirma();
  const a = angebot();
  const r = await f.anfrage('PUT', `/api/angebote/${a.id}`, { data: a });
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json(), { clientId: a.id, version: 1, status: 'entwurf' });
  const g = (await f.anfrage('GET', `/api/angebote/${a.id}`)).json();
  assert.deepEqual(g.data, a);
  assert.equal(g.version, 1);
  assert.equal(g.validUntil, '2026-12-31');
  const l = (await f.anfrage('GET', '/api/angebote')).json().angebote;
  assert.equal(l.length, 1);
  assert.deepEqual(Object.keys(l[0]).sort(), ['clientId', 'currency', 'customerEmail', 'customerName', 'invoiceClientId', 'issueDate',
    'number', 'status', 'totalGrossCents', 'updatedAt', 'validUntil', 'version'].sort());
  assert.equal(l[0].customerName, 'Beispiel Bäckerei GmbH');
  assert.equal(l[0].customerEmail, 'buchhaltung@beispiel-baeckerei.de');
  assert.equal(l[0].totalGrossCents, 149599);
  assert.equal(l[0].issueDate, '2026-12-01');
  // ohne Version nochmal: Konflikt; falsche Version: Konflikt; richtige: ok
  assert.equal((await f.anfrage('PUT', `/api/angebote/${a.id}`, { data: a })).statusCode, 409);
  assert.equal((await f.anfrage('PUT', `/api/angebote/${a.id}`, { data: a, version: 5 })).json().aktuell.version, 1);
  const u = await f.anfrage('PUT', `/api/angebote/${a.id}`, { data: { ...a, offerValidUntil: '2027-01-20' }, version: 1 });
  assert.equal(u.json().version, 2);
  assert.equal((await f.anfrage('GET', `/api/angebote/${a.id}`)).json().validUntil, '2027-01-20');
  // falsche Eingaben
  assert.equal((await f.anfrage('PUT', `/api/angebote/${a.id}`, { data: { ...a, id: 'x' } })).statusCode, 400);
  assert.equal((await f.anfrage('PUT', `/api/angebote/${a.id}`, { data: { ...a, offerValidUntil: '2027-02-30' }, version: 2 })).statusCode, 400);
  // Status
  const s = await f.anfrage('POST', `/api/angebote/${a.id}/status`, { status: 'angenommen' });
  assert.equal(s.json().status, 'angenommen');
  assert.equal((await f.anfrage('POST', `/api/angebote/${a.id}/status`, { status: 'umgewandelt' })).statusCode, 400);
  // Löschen
  assert.equal((await f.anfrage('DELETE', `/api/angebote/${a.id}`)).statusCode, 200);
  assert.equal((await f.anfrage('GET', `/api/angebote/${a.id}`)).statusCode, 404);
  // andere Firma sieht nichts
  const g2 = await neueFirma();
  assert.equal((await g2.anfrage('GET', '/api/angebote')).json().angebote.length, 0);
});

dbTest('ohne Anmeldung 401, Tarif mit TARIFE_DURCHSETZEN', async () => {
  assert.equal((await app.inject({ method: 'GET', url: '/api/angebote' })).statusCode, 401);
  const f = await neueFirma('free');
  const vorher = process.env.TARIFE_DURCHSETZEN;
  process.env.TARIFE_DURCHSETZEN = '1';
  try {
    const r = await f.anfrage('GET', '/api/angebote');
    assert.equal(r.statusCode, 402);
    assert.equal(r.json().code, 'plan_required');
  } finally {
    if (vorher === undefined) delete process.env.TARIFE_DURCHSETZEN; else process.env.TARIFE_DURCHSETZEN = vorher;
  }
});

dbTest('PDF: Angebot, ohne E-Rechnung', async () => {
  const f = await neueFirma();
  const a = angebot({ number: 'AN-2026-007' });
  await f.anfrage('PUT', `/api/angebote/${a.id}`, { data: a });
  const r = await f.anfrage('GET', `/api/angebote/${a.id}/pdf`);
  assert.equal(r.statusCode, 200);
  assert.equal(r.headers['content-type'], 'application/pdf');
  assert.match(r.headers['content-disposition'], /filename="Angebot-AN-2026-007\.pdf"/);
  assert.equal(r.rawPayload.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(!r.rawPayload.includes('factur-x'));
});

dbTest('Versand mit PDF, Status gesendet, mail_sends, Adressprüfung und Drossel', async () => {
  const f = await neueFirma();
  const a = angebot({ number: 'AN-2026-010' });
  await f.anfrage('PUT', `/api/angebote/${a.id}`, { data: a });
  const vorher = mailer.outbox.length;
  const falsch = await f.anfrage('POST', `/api/angebote/${a.id}/versand`, { an: 'kunde@beispiel.de, boese@x.de' });
  assert.equal(falsch.statusCode, 400);
  assert.equal(falsch.json().code, 'invalid_email');
  const r = await f.anfrage('POST', `/api/angebote/${a.id}/versand`, { an: 'kunde@beispiel.de', kopieAnMich: true });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().angebotStatus, 'gesendet');
  assert.equal(mailer.outbox.length, vorher + 1);
  const m = mailer.outbox.at(-1);
  assert.equal(m.to, 'kunde@beispiel.de');
  assert.equal(m.cc, f.email);
  assert.equal(m.replyTo, 'kontakt@mustermann-web.de');
  assert.equal(m.fromName, 'Max Mustermann Webdesign über Saldwell');
  assert.equal(m.subject, 'Angebot AN-2026-010 von Max Mustermann Webdesign');
  assert.match(m.text, /Angebot AN-2026-010 vom 01\.12\.2026 über 1\.495,99\s€/);
  assert.equal(m.attachments.length, 1);
  assert.equal(m.attachments[0].filename, 'Angebot-AN-2026-010.pdf');
  assert.equal(m.attachments[0].content.subarray(0, 5).toString('latin1'), '%PDF-');
  const [zeilen] = await pool.query('SELECT kind, recipient, cc, status, automatic FROM mail_sends WHERE company_id = ?', [f.companyId]);
  assert.deepEqual(zeilen.map((z) => ({ ...z })), [{ kind: 'angebot', recipient: 'kunde@beispiel.de', cc: f.email, status: 'gesendet', automatic: 0 }]);
  assert.equal((await f.anfrage('GET', `/api/angebote/${a.id}`)).json().status, 'gesendet');
  // Drossel im Test: 3 je Minute (die abgelehnte Anfrage zählt mit)
  await f.anfrage('POST', `/api/angebote/${a.id}/versand`, { an: 'kunde@beispiel.de' });
  const zuViel = await f.anfrage('POST', `/api/angebote/${a.id}/versand`, { an: 'kunde@beispiel.de' });
  assert.equal(zuViel.statusCode, 429);
});

dbTest('Umwandeln: Rechnungsentwurf entsteht, zweiter Klick 409, Angebot schreibgeschützt', async () => {
  const f = await neueFirma();
  const a = angebot({ number: 'AN-2026-020', offerValidUntil: '2027-01-31', offerNote: 'Nur im Angebot' });
  await f.anfrage('PUT', `/api/angebote/${a.id}`, { data: a });
  const r = await f.anfrage('POST', `/api/angebote/${a.id}/umwandeln`);
  assert.equal(r.statusCode, 200, r.body);
  const { invoiceClientId } = r.json();
  assert.match(invoiceClientId, /^[0-9a-f-]{36}$/);
  const inv = (await f.anfrage('GET', `/api/rechnungen/${invoiceClientId}`)).json();
  assert.equal(inv.status, 'entwurf');
  assert.equal(inv.data.id, invoiceClientId);
  assert.equal(inv.data.status, 'entwurf');
  const heute = heuteBerlin();
  assert.equal(inv.data.date, heute);
  assert.equal(inv.data.number, `RE-${heute.slice(0, 4)}-0001`);
  assert.deepEqual(inv.data.items, a.items);
  assert.equal(inv.data.offerValidUntil, undefined);
  assert.equal(inv.data.offerNote, undefined);
  assert.ok(inv.data.intro.startsWith('Zu unserem Angebot AN-2026-020 vom 01.12.2026\n\n'));
  assert.deepEqual(inv.data.offerReference, { clientId: a.id, number: 'AN-2026-020', date: '2026-12-01' });
  const g = (await f.anfrage('GET', `/api/angebote/${a.id}`)).json();
  assert.equal(g.status, 'umgewandelt');
  assert.equal(g.invoiceClientId, invoiceClientId);
  const zweimal = await f.anfrage('POST', `/api/angebote/${a.id}/umwandeln`);
  assert.equal(zweimal.statusCode, 409);
  assert.equal(zweimal.json().code, 'already_converted');
  assert.equal(zweimal.json().invoiceClientId, invoiceClientId);
  const aendern = await f.anfrage('PUT', `/api/angebote/${a.id}`, { data: a, version: g.version });
  assert.equal(aendern.statusCode, 409);
  assert.equal(aendern.json().code, 'locked');
  assert.equal((await f.anfrage('POST', `/api/angebote/${a.id}/status`, { status: 'entwurf' })).json().code, 'locked');
  // Zweites Angebot: Nummer zählt am Entwurf vorbei weiter
  const b = angebot();
  await f.anfrage('PUT', `/api/angebote/${b.id}`, { data: b });
  const r2 = (await f.anfrage('POST', `/api/angebote/${b.id}/umwandeln`)).json();
  const inv2 = (await f.anfrage('GET', `/api/rechnungen/${r2.invoiceClientId}`)).json();
  assert.equal(inv2.data.number, `RE-${heute.slice(0, 4)}-0002`);
});

dbTest('Umgewandelt: nicht löschen, nicht wiederbeleben, kein zweites Umwandeln', async () => {
  const f = await neueFirma();
  const a = angebot();
  await f.anfrage('PUT', `/api/angebote/${a.id}`, { data: a });
  assert.equal((await f.anfrage('POST', `/api/angebote/${a.id}/umwandeln`)).statusCode, 200);
  const loeschen = await f.anfrage('DELETE', `/api/angebote/${a.id}`);
  assert.equal(loeschen.statusCode, 409);
  assert.equal(loeschen.json().code, 'locked');
  assert.equal((await f.anfrage('GET', `/api/angebote/${a.id}`)).json().status, 'umgewandelt');
  // Altbestand: schon gelöschtes umgewandeltes Angebot lässt sich nicht als neuer Entwurf wiederbeleben
  await pool.query('UPDATE offers SET deleted_at = ? WHERE company_id = ? AND client_id = ?', [new Date(), f.companyId, a.id]);
  const neu = await f.anfrage('PUT', `/api/angebote/${a.id}`, { data: a });
  assert.equal(neu.statusCode, 409);
  assert.equal(neu.json().code, 'locked');
  const [[z]] = await pool.query('SELECT status, invoice_client_id FROM offers WHERE company_id = ? AND client_id = ?', [f.companyId, a.id]);
  assert.equal(z.status, 'umgewandelt');
  assert.ok(z.invoice_client_id);
  assert.equal((await f.anfrage('POST', `/api/angebote/${a.id}/umwandeln`)).statusCode, 404);
  // gelöschte, nicht umgewandelte Angebote lassen sich weiter wiederbeleben
  const b = angebot();
  await f.anfrage('PUT', `/api/angebote/${b.id}`, { data: b });
  assert.equal((await f.anfrage('DELETE', `/api/angebote/${b.id}`)).statusCode, 200);
  assert.equal((await f.anfrage('DELETE', `/api/angebote/${b.id}`)).statusCode, 404);
  const wieder = await f.anfrage('PUT', `/api/angebote/${b.id}`, { data: b });
  assert.equal(wieder.statusCode, 200);
  assert.equal(wieder.json().status, 'entwurf');
});

dbTest('Abgelehnt: erst nach „angenommen“ umwandelbar (wie die Oberfläche)', async () => {
  const f = await neueFirma();
  const a = angebot();
  await f.anfrage('PUT', `/api/angebote/${a.id}`, { data: a });
  await f.anfrage('POST', `/api/angebote/${a.id}/status`, { status: 'abgelehnt' });
  const r = await f.anfrage('POST', `/api/angebote/${a.id}/umwandeln`);
  assert.equal(r.statusCode, 409);
  assert.equal(r.json().code, 'offer_declined');
  assert.match(r.json().error, /markiere es zuerst als angenommen/);
  const [[n]] = await pool.query("SELECT COUNT(*) AS n FROM invoices WHERE company_id = ?", [f.companyId]);
  assert.equal(Number(n.n), 0);
  await f.anfrage('POST', `/api/angebote/${a.id}/status`, { status: 'angenommen' });
  assert.equal((await f.anfrage('POST', `/api/angebote/${a.id}/umwandeln`)).statusCode, 200);
});

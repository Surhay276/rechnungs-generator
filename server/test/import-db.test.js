// Umzug (TP14) gegen eine echte Datenbank: Kunden-CSV (sevdesk, Lexware) und Sicherung der Gratis-App.
// Läuft nur mit DB_HOST und einem DB_NAME mit "test" (wie server/db/test/mysql.test.js).
// Beispiel: DB_HOST=127.0.0.1 DB_USER=saldwell_dev DB_PASSWORD=nur-lokal-dev DB_NAME=saldwell_test_a5 npm run test:server
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { buildApp } from '../app.js';
import { importPlugin } from '../import/index.js';
import { archivAufraeumen } from './archiv-aufraeumen.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'import');
const datei = (name) => readFileSync(join(FIX, name));

let pool;
let app;
const firmen = [];
const nutzer = [];

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 4 });
  app = await buildApp({ logger: false, production: false, konto: false });
  // Test-Haken: request.konto kommt hier aus einem Kopf (das echte Konto-Plugin baut Agent 1)
  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);
  app.addHook('onRequest', async (request) => {
    const h = request.headers['x-test-konto'];
    if (h) request.konto = JSON.parse(h);
  });
  await app.register(importPlugin, { pool });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app?.close();
  for (const id of firmen) {
    await archivAufraeumen(pool, [id]);
    await pool.query('DELETE FROM customers WHERE company_id = ?', [id]);
    await pool.query('DELETE FROM audit_log WHERE company_id = ?', [id]);
    await pool.query('DELETE FROM company_assets WHERE company_id = ?', [id]);
    await pool.query('DELETE FROM companies WHERE id = ?', [id]);
  }
  for (const id of nutzer) await pool.query('DELETE FROM users WHERE id = ?', [id]);
  await pool.end();
});

/** Nutzer + Firma per SQL anlegen; gibt den Kopf für request.konto zurück. */
async function neuesKonto({ settings = null, plan = 'free' } = {}) {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, NOW(3), ?)',
    [userId, `import-${randomBytes(6).toString('hex')}@example.test`, 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan, settings, settings_version) VALUES (?, ?, ?, ?, ?, ?)',
    [companyId, userId, 'Testfirma', plan, settings ? JSON.stringify(settings) : null, settings ? 3 : 0]);
  await pool.query('INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, ?)', [companyId, userId, 'owner']);
  nutzer.push(userId);
  firmen.unshift(companyId);
  const konto = { user: { id: userId, email: 'x', locale: 'de', emailVerified: true }, company: { id: companyId, name: 'Testfirma', plan, role: 'owner' } };
  return { companyId, userId, kopf: { 'x-test-konto': JSON.stringify(konto) } };
}

const csvSenden = (kopf, name, vorschau = false) => app.inject({
  method: 'POST',
  url: `/api/import/kunden${vorschau ? '?vorschau=1' : ''}`,
  headers: { ...kopf, 'content-type': 'text/csv' },
  payload: datei(name),
});

const anzahl = async (tabelle, companyId) => Number((await pool.query(`SELECT COUNT(*) AS n FROM ${tabelle} WHERE company_id = ?`, [companyId]))[0][0].n);

dbTest('sevdesk-CSV: Vorschau schreibt nichts, Import legt alle 6 Kunden an, zweiter Import = alles vorhanden', async () => {
  const { companyId, kopf } = await neuesKonto();
  const vorschau = await csvSenden(kopf, 'sevdesk-kontakte.csv', true);
  assert.equal(vorschau.statusCode, 200, vorschau.body);
  assert.deepEqual({ ...vorschau.json(), kunden: undefined }, {
    vorschau: true, format: 'sevdesk', zeilen: 6, neu: 6, vorhanden: 0, ausgelassen: 0, kunden: undefined, fehler: [],
    plan: 'free', teil: false, grenzeUeberschritten: false, grenze: 200, anzahl: 0, frei: 200, gewuenscht: 6,
  });
  assert.equal(vorschau.json().kunden.length, 6);
  assert.equal(await anzahl('customers', companyId), 0);
  assert.equal(await anzahl('audit_log', companyId), 0);

  const r = await csvSenden(kopf, 'sevdesk-kontakte.csv');
  assert.equal(r.statusCode, 200, r.body);
  const body = r.json();
  assert.equal(body.format, 'sevdesk');
  assert.equal(body.neu, 6);
  assert.equal(body.vorhanden, 0);
  const [rows] = await pool.query('SELECT client_id, name, email, data, source, version FROM customers WHERE company_id = ? ORDER BY client_id', [companyId]);
  assert.equal(rows.length, 6);
  const m = rows.find((x) => x.client_id === 'csv-sevdesk-1000');
  assert.equal(m.name, 'Müller & Söhne GmbH');
  assert.equal(m.source, 'import');
  const data = typeof m.data === 'string' ? JSON.parse(m.data) : m.data;
  assert.equal(data.id, 'csv-sevdesk-1000');
  assert.equal(data.city, 'Düsseldorf');
  assert.equal(data.isPublic, false);
  const wien = rows.find((x) => x.client_id === 'csv-sevdesk-1002');
  assert.equal((typeof wien.data === 'string' ? JSON.parse(wien.data) : wien.data).country, 'AT');

  const zweiter = await csvSenden(kopf, 'sevdesk-kontakte.csv');
  assert.equal(zweiter.json().neu, 0);
  assert.equal(zweiter.json().vorhanden, 6);
  assert.equal(await anzahl('customers', companyId), 6);

  const [log] = await pool.query("SELECT details FROM audit_log WHERE company_id = ? AND action = 'import.kunden' ORDER BY id", [companyId]);
  assert.equal(log.length, 2);
  const d = typeof log[0].details === 'string' ? JSON.parse(log[0].details) : log[0].details;
  assert.equal(d.neu, 6);
  assert.equal(d.format, 'sevdesk');
});

dbTest('Lexware-CSV (Windows-1252): alle 6 Kunden mit Umlauten importiert', async () => {
  const { companyId, kopf } = await neuesKonto();
  const r = await app.inject({
    method: 'POST', url: '/api/import/kunden',
    headers: { ...kopf, 'content-type': 'text/plain' },
    payload: datei('lexware-office-kontakte.csv'),
  });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().format, 'lexware');
  assert.equal(r.json().neu, 6);
  assert.deepEqual(r.json().fehler, []);
  const [rows] = await pool.query('SELECT name FROM customers WHERE company_id = ? ORDER BY name', [companyId]);
  assert.deepEqual(rows.map((x) => x.name).sort(), [
    'Büro Süd UG (haftungsbeschränkt)', 'François Lefèvre', 'Gärtnerei Grünfeld GmbH & Co. KG', 'Käthe Weiß',
    'Österreichische Möbelwerkstätte OG', 'Zürcher Treuhand AG',
  ].sort());
});

dbTest('Allgemeine CSV: Fehlerzeilen werden gemeldet, gültige Zeilen importiert', async () => {
  const { companyId, kopf } = await neuesKonto();
  const r = await csvSenden(kopf, 'allgemein-tab.csv');
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().neu, 2);
  assert.equal(r.json().zeilen, 4);
  assert.deepEqual(r.json().fehler.map((f) => f.zeile), [4, 5]);
  assert.equal(await anzahl('customers', companyId), 2);
});

dbTest('Sicherung: Entwurf + erstellte Rechnung + Kunden + Einstellungen; zweiter Import überschreibt nichts; fremde Firma unberührt', async () => {
  const fremd = await neuesKonto({ settings: { company: { name: 'Fremd' } } });
  const sicherung = JSON.parse(datei('sicherung-beispiel.json'));
  // Die fremde Firma hat schon eine Rechnung mit derselben client_id: darf weder blockieren noch verändert werden
  await pool.query("INSERT INTO invoices (id, company_id, client_id, status, data, source) VALUES (?, ?, ?, 'entwurf', ?, 'app')",
    [ulid(), fremd.companyId, sicherung.store.invoices[1].id, JSON.stringify({ fremd: true })]);

  const { companyId, userId, kopf } = await neuesKonto();
  const vorschau = await app.inject({ method: 'POST', url: '/api/import/sicherung?vorschau=1', headers: kopf, payload: sicherung });
  assert.equal(vorschau.statusCode, 200, vorschau.body);
  assert.deepEqual(vorschau.json(), {
    vorschau: true,
    rechnungen: { neu: 2, vorhanden: 0, entwuerfe: 1, erstellt: 1, ausgelassen: 0, doppelt: 0 },
    kunden: { neu: 2, vorhanden: 0, ausgelassen: 0 },
    einstellungen: 'uebernommen',
    originaleUebersprungen: 1,
    doppelteNummern: [],
    fehler: [],
    plan: 'free',
    teil: false,
    grenzeUeberschritten: false,
    grenze: {
      rechnungen: { anzahl: 0, grenze: 100, ueberschritten: false, frei: 100, gewuenscht: 2 },
      kunden: { anzahl: 0, grenze: 200, ueberschritten: false, frei: 200, gewuenscht: 2 },
    },
  });
  assert.equal(await anzahl('invoices', companyId), 0);
  assert.equal(await anzahl('customers', companyId), 0);

  const r = await app.inject({ method: 'POST', url: '/api/import/sicherung', headers: kopf, payload: sicherung });
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json().rechnungen, { neu: 2, vorhanden: 0, entwuerfe: 1, erstellt: 1, ausgelassen: 0, doppelt: 0 });
  assert.deepEqual(r.json().kunden, { neu: 2, vorhanden: 0, ausgelassen: 0 });
  assert.equal(r.json().einstellungen, 'uebernommen');

  const [rech] = await pool.query(
    'SELECT client_id, number, status, kind, issue_date, customer_name, currency, total_gross_cents, source, finalized_at, created_by, data '
    + 'FROM invoices WHERE company_id = ? ORDER BY number', [companyId]);
  assert.equal(rech.length, 2);
  const [erst, entw] = rech;
  assert.equal(erst.number, 'RE-2026-0001');
  assert.equal(erst.status, 'erstellt');
  assert.equal(erst.kind, 'invoice');
  assert.equal(erst.issue_date, '2026-10-15');
  assert.equal(erst.source, 'import');
  assert.equal(erst.currency, 'EUR');
  assert.equal(erst.created_by, userId);
  assert.equal(erst.finalized_at.toISOString(), '2026-10-15T10:30:00.000Z');
  assert.ok(erst.total_gross_cents === null || /^-?\d+$/.test(String(erst.total_gross_cents)));
  const erstData = typeof erst.data === 'string' ? JSON.parse(erst.data) : erst.data;
  assert.deepEqual(erstData, sicherung.store.invoices[0], 'data ist genau das Objekt der App');
  assert.equal(entw.status, 'entwurf');
  assert.equal(entw.finalized_at, null);
  assert.equal(entw.customer_name, sicherung.store.invoices[1].customer.name);

  const [[firma]] = await pool.query('SELECT settings, settings_version FROM companies WHERE id = ?', [companyId]);
  assert.equal(firma.settings_version, 1);
  const st = typeof firma.settings === 'string' ? JSON.parse(firma.settings) : firma.settings;
  assert.deepEqual(st, sicherung.store.settings);

  // Zweiter Import: alles vorhanden, Einstellungen behalten, nichts verändert
  await pool.query("UPDATE invoices SET data = JSON_SET(data, '$.note', 'lokal geändert') WHERE company_id = ? AND status = 'entwurf'", [companyId]);
  const zweiter = await app.inject({ method: 'POST', url: '/api/import/sicherung', headers: kopf, payload: sicherung });
  assert.equal(zweiter.statusCode, 200, zweiter.body);
  assert.deepEqual(zweiter.json().rechnungen, { neu: 0, vorhanden: 2, entwuerfe: 0, erstellt: 0, ausgelassen: 0, doppelt: 0 });
  assert.deepEqual(zweiter.json().kunden, { neu: 0, vorhanden: 2, ausgelassen: 0 });
  assert.equal(zweiter.json().einstellungen, 'behalten');
  const [[n]] = await pool.query("SELECT JSON_UNQUOTE(JSON_EXTRACT(data, '$.note')) AS note FROM invoices WHERE company_id = ? AND status = 'entwurf'", [companyId]);
  assert.equal(n.note, 'lokal geändert');
  const [[f2]] = await pool.query('SELECT settings_version FROM companies WHERE id = ?', [companyId]);
  assert.equal(f2.settings_version, 1);

  // Fremde Firma unberührt
  const [fremdeRech] = await pool.query('SELECT data, source FROM invoices WHERE company_id = ?', [fremd.companyId]);
  assert.equal(fremdeRech.length, 1);
  assert.deepEqual(typeof fremdeRech[0].data === 'string' ? JSON.parse(fremdeRech[0].data) : fremdeRech[0].data, { fremd: true });
  assert.equal(await anzahl('customers', fremd.companyId), 0);
  const [[ff]] = await pool.query('SELECT settings_version FROM companies WHERE id = ?', [fremd.companyId]);
  assert.equal(ff.settings_version, 3);

  const [log] = await pool.query("SELECT user_id, details FROM audit_log WHERE company_id = ? AND action = 'import.sicherung' ORDER BY id", [companyId]);
  assert.equal(log.length, 2);
  assert.equal(log[0].user_id, userId);
  const d = typeof log[0].details === 'string' ? JSON.parse(log[0].details) : log[0].details;
  assert.equal(d.rechnungen.neu, 2);
  assert.equal(d.originaleUebersprungen, 1);
});

dbTest('Sicherung: vorhandene Firmeneinstellungen bleiben, ungültige Kunden in fehler', async () => {
  const { companyId, kopf } = await neuesKonto({ settings: { company: { name: 'Schon da' } } });
  const sicherung = JSON.parse(datei('sicherung-beispiel.json'));
  const r = await app.inject({ method: 'POST', url: '/api/import/sicherung', headers: kopf, payload: sicherung });
  assert.equal(r.statusCode, 200, r.body); // bei einem Fehlschlag die Antwort zeigen (CI schlug einmal ohne Status fehl)
  assert.equal(r.json().einstellungen, 'behalten');
  const [[firma]] = await pool.query('SELECT settings, settings_version FROM companies WHERE id = ?', [companyId]);
  assert.equal(firma.settings_version, 3);
  assert.equal((typeof firma.settings === 'string' ? JSON.parse(firma.settings) : firma.settings).company.name, 'Schon da');

  // Ungültige Kunden landen in fehler, der Rest wird importiert
  const { companyId: c2, kopf: k2 } = await neuesKonto();
  const kaputt = structuredClone(sicherung);
  kaputt.store.customers.push({ name: '' });
  const r2 = await app.inject({ method: 'POST', url: '/api/import/sicherung', headers: k2, payload: kaputt });
  assert.equal(r2.statusCode, 200, r2.body);
  assert.equal(r2.json().fehler.length, 1);
  assert.equal(await anzahl('customers', c2), 2);
});

dbTest('Ohne bestätigte E-Mail: 403, nichts geschrieben', async () => {
  const { companyId, kopf } = await neuesKonto();
  const konto = JSON.parse(kopf['x-test-konto']);
  konto.user.emailVerified = false;
  const r = await app.inject({ method: 'POST', url: '/api/import/kunden', headers: { 'x-test-konto': JSON.stringify(konto), 'content-type': 'text/csv' }, payload: datei('sevdesk-kontakte.csv') });
  assert.equal(r.statusCode, 403);
  assert.equal(await anzahl('customers', companyId), 0);
});

// ---------- Grenzen je Tarif und Logos (Schutz gegen Überflutung) ----------

/** Logo als data:-URL, groß genug zum Auslagern (≥ 1 KB). */
const LOGO = `data:image/png;base64,${randomBytes(3000).toString('base64')}`;

/** Sicherung mit n erstellten Rechnungen (alle mit demselben Logo im Snapshot) und m Kunden. */
function grosseSicherung(n, m = 0) {
  const basis = JSON.parse(datei('sicherung-beispiel.json'));
  const vorlage = basis.store.invoices[0];
  const settings = { ...basis.store.settings, company: { ...basis.store.settings.company, logo: LOGO } };
  const invoices = Array.from({ length: n }, (_, i) => ({
    ...structuredClone(vorlage),
    id: `imp-rech-${i}`,
    number: `RE-2026-${String(i + 1).padStart(4, '0')}`,
    snapshot: { ...structuredClone(vorlage.snapshot ?? {}), company: { ...(vorlage.snapshot?.company ?? {}), logo: LOGO } },
  }));
  const customers = Array.from({ length: m }, (_, i) => ({ id: `imp-kunde-${i}`, name: `Kunde ${i}` }));
  return { ...basis, store: { ...basis.store, settings, invoices, customers }, originals: [] };
}

const sicherungSenden = (kopf, payload, vorschau = false) => app.inject({
  method: 'POST', url: `/api/import/sicherung${vorschau ? '?vorschau=1' : ''}`, headers: kopf, payload,
});

dbTest('Grenze: Free-Firma mit 101 Rechnungen in der Sicherung: Vorschau meldet es, Import 402, nichts gespeichert', async () => {
  const { companyId, kopf } = await neuesKonto();
  const sicherung = grosseSicherung(101, 3);

  const vorschau = await sicherungSenden(kopf, sicherung, true);
  assert.equal(vorschau.statusCode, 200, vorschau.body);
  assert.equal(vorschau.json().grenzeUeberschritten, true);
  assert.deepEqual(vorschau.json().grenze.rechnungen, { anzahl: 0, grenze: 100, ueberschritten: true, frei: 100, gewuenscht: 101 });
  assert.equal(vorschau.json().grenze.kunden.ueberschritten, false);

  const r = await sicherungSenden(kopf, sicherung);
  assert.equal(r.statusCode, 402, r.body);
  const b = r.json();
  assert.equal(b.code, 'import_limit');
  assert.equal(b.plan, 'free');
  assert.equal(b.grenze, 100);
  assert.equal(b.anzahl, 0);
  assert.equal(b.neu, 101);
  assert.equal(b.upgradeUrl, '/konto/abo.html?plan=plus');
  assert.match(b.error, /Saldwell Plus/);
  assert.doesNotMatch(b.error, /[–—]/);
  for (const t of ['invoices', 'customers', 'company_assets', 'audit_log']) assert.equal(await anzahl(t, companyId), 0, t);
  const [[f]] = await pool.query('SELECT settings FROM companies WHERE id = ?', [companyId]);
  assert.equal(f.settings, null);

  // Genau 100 gehen, danach ist die Grenze erreicht (auch über mehrere Importe)
  const r100 = await sicherungSenden(kopf, grosseSicherung(100));
  assert.equal(r100.statusCode, 200, r100.body);
  assert.equal(await anzahl('invoices', companyId), 100);
  const noch = grosseSicherung(101);
  const r2 = await sicherungSenden(kopf, noch);
  assert.equal(r2.statusCode, 402, r2.body);
  assert.equal(r2.json().anzahl, 100);
  assert.equal(r2.json().neu, 1);
  assert.equal(await anzahl('invoices', companyId), 100);
});

dbTest('Grenze: Plus-Firma darf 101 Rechnungen importieren', async () => {
  const { companyId, kopf } = await neuesKonto({ plan: 'plus' });
  const r = await sicherungSenden(kopf, grosseSicherung(101));
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().plan, 'plus');
  assert.equal(r.json().grenze.rechnungen.grenze, 10_000);
  assert.equal(await anzahl('invoices', companyId), 101);
});

dbTest('Grenze: Kunden aus der Sicherung über der Grenze: 402 customer_limit, nichts gespeichert', async () => {
  const { companyId, kopf } = await neuesKonto();
  await pool.query("INSERT INTO customers (id, company_id, client_id, name, data, source) VALUES (?, ?, 'schon-da', 'Schon da', '{}', 'app')",
    [ulid(), companyId]);
  const r = await sicherungSenden(kopf, grosseSicherung(2, 200));
  assert.equal(r.statusCode, 402, r.body);
  assert.equal(r.json().code, 'customer_limit');
  assert.equal(r.json().anzahl, 1);
  assert.equal(r.json().neu, 200);
  assert.equal(await anzahl('invoices', companyId), 0);
  assert.equal(await anzahl('customers', companyId), 1);
});

dbTest('Grenze: Kunden-CSV über der Grenze: Vorschau meldet es, Import 402 customer_limit, nichts gespeichert', async () => {
  const { companyId, kopf } = await neuesKonto();
  // 197 Kunden vorhanden, gelöschte zählen nicht mit
  const werte = Array.from({ length: 198 }, (_, i) => [ulid(), companyId, `vorh-${i}`, `Vorhanden ${i}`, '{}', 'app', i === 0 ? new Date() : null]);
  await pool.query('INSERT INTO customers (id, company_id, client_id, name, data, source, deleted_at) VALUES ?', [werte]);

  const vorschau = await csvSenden(kopf, 'sevdesk-kontakte.csv', true);
  assert.equal(vorschau.statusCode, 200, vorschau.body);
  assert.equal(vorschau.json().grenzeUeberschritten, true);
  assert.equal(vorschau.json().grenze, 200);
  assert.equal(vorschau.json().anzahl, 197);

  const r = await csvSenden(kopf, 'sevdesk-kontakte.csv');
  assert.equal(r.statusCode, 402, r.body);
  const b = r.json();
  assert.equal(b.code, 'customer_limit');
  assert.deepEqual({ plan: b.plan, grenze: b.grenze, anzahl: b.anzahl, neu: b.neu, upgradeUrl: b.upgradeUrl },
    { plan: 'free', grenze: 200, anzahl: 197, neu: 6, upgradeUrl: '/konto/abo.html?plan=plus' });
  assert.doesNotMatch(b.error, /[–—]/);
  assert.equal(await anzahl('customers', companyId), 198);
  assert.equal(await anzahl('audit_log', companyId), 0);
});

dbTest('Logos: dasselbe Logo in 50 importierten Rechnungen und den Einstellungen liegt nur einmal in company_assets', async () => {
  const { companyId, kopf } = await neuesKonto();
  const r = await sicherungSenden(kopf, grosseSicherung(50));
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().einstellungen, 'uebernommen');

  const [assets] = await pool.query('SELECT sha256, data, bytes FROM company_assets WHERE company_id = ?', [companyId]);
  assert.equal(assets.length, 1);
  assert.equal(assets[0].data, LOGO);
  assert.equal(assets[0].bytes, LOGO.length);
  const ref = `asset:sha256:${assets[0].sha256}`;

  const [rech] = await pool.query('SELECT data FROM invoices WHERE company_id = ?', [companyId]);
  assert.equal(rech.length, 50);
  for (const z of rech) {
    const roh = typeof z.data === 'string' ? z.data : JSON.stringify(z.data);
    assert.ok(roh.includes('asset:sha256:'));
    assert.ok(!roh.includes('data:image/'));
    assert.equal(JSON.parse(roh).snapshot.company.logo, ref);
  }
  const [[f]] = await pool.query('SELECT settings FROM companies WHERE id = ?', [companyId]);
  const st = typeof f.settings === 'string' ? JSON.parse(f.settings) : f.settings;
  assert.equal(st.company.logo, ref);
});

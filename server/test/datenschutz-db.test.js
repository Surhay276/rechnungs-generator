// Datenschutz im Konto (Art. 15, 17, 20 DSGVO) gegen eine echte MySQL/MariaDB.
// Läuft nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
// Ganzer Ablauf mit echtem Konto-Plugin (Cookies, CSRF) und den GoBD-Triggern.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { kontoPlugin } from '../auth/index.js';
import { rollenPlugin } from '../firmen/index.js';
import { hashPasswort } from '../auth/passwort.js';
import { ulid } from '../lib/ids.js';
import { createMemoryMailer } from '../mail/index.js';
import { schutzEinrichten } from '../archiv/schutz.js';
import { datenschutzPlugin } from '../datenschutz/index.js';
import { geschlosseneEmail } from '../datenschutz/daten.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)' : null);

const ORIGIN = 'http://localhost:3103';
const PW = 'sehr-geheimes-passwort';
let pool;
let app;
let pwHash;
const mailer = createMemoryMailer();
const nutzer = new Set();
const firmen = new Set();

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 6 });
  await schutzEinrichten(pool, {});
  pwHash = await hashPasswort(PW);
  app = await buildApp({ logger: false, konto: false });
  const hoch = { limit: 1000, fensterMs: 60_000 };
  await app.register(kontoPlugin, {
    pool, mailer, appOrigin: ORIGIN, aufraeumen: false,
    drossel: { anmelden: hoch, registrieren: hoch, passwortVergessen: hoch, bestaetigungErneut: hoch },
  });
  await app.register(rollenPlugin);
  await app.register(datenschutzPlugin, { pool, mailer, drossel: { export: hoch, loeschen: hoch, firmaLoeschen: hoch, loeschCode: hoch } });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  const f = [...firmen];
  const n = [...nutzer];
  const conn = await pool.getConnection();
  try {
    await conn.query('SET @saldwell_aufbewahrung_abgelaufen = 1');
    if (f.length) {
      for (const t of ['dunning_notices', 'invoice_payments', 'mail_sends', 'archive_log', 'invoice_documents', 'number_gap_notes',
        'number_series', 'invoices', 'customers', 'audit_log', 'company_members']) {
        await conn.query(`DELETE FROM ${t} WHERE company_id IN (?)`, [f]);
      }
      await conn.query('DELETE FROM companies WHERE id IN (?)', [f]);
    }
    if (n.length) {
      await conn.query('DELETE FROM audit_log WHERE user_id IN (?) OR entity_id IN (?)', [n, n]);
      await conn.query('DELETE FROM companies WHERE owner_user_id IN (?)', [n]);
      await conn.query('DELETE FROM users WHERE id IN (?)', [n]);
    }
  } finally {
    conn.destroy(); // nie mit gesetzter Variable zurück in den Pool
  }
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

const neueEmail = () => `ds-${randomBytes(6).toString('hex')}@test.example`;

function cookieAus(res) {
  const sc = res.headers['set-cookie'];
  const zeile = Array.isArray(sc) ? sc[0] : sc;
  return zeile ? zeile.split(';')[0] : null;
}

function anfragen(cookie, origin = ORIGIN) {
  const kopf = { ...(origin ? { origin } : {}), ...(cookie ? { cookie } : {}) };
  return {
    get: (url) => app.inject({ method: 'GET', url, headers: kopf }),
    post: (url, payload) => app.inject({ method: 'POST', url, payload, headers: kopf }),
  };
}

async function anmelden(email, passwort = PW) {
  return app.inject({ method: 'POST', url: '/api/konto/anmelden', payload: { email, passwort }, headers: { origin: ORIGIN } });
}

/** Person per SQL (bestätigt), mit eigener Firma, angemeldet. */
async function person({ firma = true } = {}) {
  const email = neueEmail();
  const userId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, email, new Date(), pwHash]);
  nutzer.add(userId);
  let companyId = null;
  if (firma) {
    companyId = ulid();
    await pool.query("INSERT INTO companies (id, owner_user_id, name, plan, settings) VALUES (?, ?, ?, 'free', ?)",
      [companyId, userId, 'Muster Studio', JSON.stringify({ company: { name: 'Muster Studio', city: 'Berlin' } })]);
    await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
    firmen.add(companyId);
  }
  const res = await anmelden(email);
  assert.equal(res.statusCode, 200, res.body);
  const cookie = cookieAus(res);
  return { userId, email, companyId, cookie, ...anfragen(cookie) };
}

async function kunde(companyId, name = 'Kundin GmbH') {
  await pool.query('INSERT INTO customers (id, company_id, client_id, name, email, data) VALUES (?, ?, ?, ?, ?, ?)',
    [ulid(), companyId, `k-${randomBytes(4).toString('hex')}`, name, 'kundin@test.example', JSON.stringify({ name })]);
}

async function rechnung(companyId, { status = 'entwurf', nummer = 'RE-1', datum = '2026-03-02' } = {}) {
  const id = ulid();
  await pool.query(
    `INSERT INTO invoices (id, company_id, client_id, number, final_number, status, issue_date, customer_name,
                           total_gross_cents, data, content_sha256, finalized_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, companyId, `r-${randomBytes(4).toString('hex')}`, nummer, status === 'erstellt' ? nummer : null, status, datum,
      'Kundin GmbH', 11900, JSON.stringify({ number: nummer }), status === 'erstellt' ? 'a'.repeat(64) : null,
      status === 'erstellt' ? new Date() : null],
  );
  return id;
}

/** Konto löschen in zwei Schritten: Code anfordern (Passwort), Code aus der Mail einlösen. */
async function loesche(p, { archivExportiert } = {}) {
  const extra = archivExportiert ? { archivExportiert: true } : {};
  const c = await p.post('/api/konto/loeschen/code', { passwort: PW, ...extra });
  if (c.statusCode !== 200) return c;
  const mail = mailer.outbox.findLast((m) => m.to === p.email);
  const code = /\b(\d{6})\b/.exec(mail.text)[1];
  return p.post('/api/konto/loeschen', { code, ...extra });
}

const zaehle = async (sql, werte) => Number((await pool.query(sql, werte))[0][0].n);

// ---------- Datenexport ----------

dbTest('Datenexport: liefert alle Daten als JSON-Datei, ohne Passwort-Hash', async () => {
  const p = await person();
  await kunde(p.companyId);
  await rechnung(p.companyId);
  const res = await p.get('/api/konto/datenexport');
  assert.equal(res.statusCode, 200, res.body);
  assert.match(res.headers['content-type'], /application\/json/);
  assert.match(res.headers['content-disposition'], /attachment; filename="saldwell-meine-daten-\d{4}-\d{2}-\d{2}\.json"/);
  assert.equal(res.headers['cache-control'], 'no-store');
  const d = res.json();
  assert.equal(d.format, 'saldwell-datenexport');
  assert.equal(d.konto.email, p.email);
  assert.equal(d.firmen.length, 1);
  assert.equal(d.firmen[0].rolle, 'owner');
  assert.equal(d.firmen[0].daten.kunden.length, 1);
  assert.equal(d.firmen[0].daten.rechnungen.length, 1);
  assert.equal(d.firmen[0].daten.rechnungen[0].bruttoCent, 11900);
  assert.equal(d.firmen[0].daten.einstellungen.company.city, 'Berlin');
  assert.ok(d.sitzungen.length >= 1);
  assert.ok(!res.body.includes('password'), 'kein Passwort-Hash im Export');
  assert.ok(!res.body.includes('scrypt'), 'kein Passwort-Hash im Export');
  assert.ok(d.protokoll.some((e) => e.aktion === 'konto.angemeldet'));
  assert.equal(await zaehle("SELECT COUNT(*) AS n FROM audit_log WHERE user_id = ? AND action = 'konto.datenexport'", [p.userId]), 1);
});

dbTest('Datenexport: Mitglied sieht nur die Mitgliedschaft, nicht die Firmendaten', async () => {
  const inhaber = await person();
  await kunde(inhaber.companyId);
  const m = await person({ firma: false });
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'member')", [inhaber.companyId, m.userId]);
  const d = (await m.get('/api/konto/datenexport')).json();
  assert.equal(d.firmen.length, 1);
  assert.equal(d.firmen[0].rolle, 'member');
  assert.equal(d.firmen[0].daten, undefined);
  assert.match(d.firmen[0].hinweis, /Inhaber/);
});

dbTest('Datenexport und Plan: ohne Anmeldung 401', async () => {
  const offen = anfragen(null);
  assert.equal((await offen.get('/api/konto/datenexport')).statusCode, 401);
  assert.equal((await offen.get('/api/konto/loeschen')).statusCode, 401);
  assert.equal((await offen.post('/api/konto/loeschen', { code: '123456' })).statusCode, 401);
  assert.equal((await offen.post('/api/konto/loeschen/code', { passwort: PW })).statusCode, 401);
});

// ---------- Löschen ----------

dbTest('Löschen ohne Archiv: alles weg, Cookie gelöscht, E-Mail wieder frei', async () => {
  const p = await person();
  await kunde(p.companyId);
  await rechnung(p.companyId); // Entwurf
  const plan = (await p.get('/api/konto/loeschen')).json();
  assert.deepEqual(plan.firmen.map((f) => f.modus), ['loeschen']);
  assert.equal(plan.blockiert, false);
  assert.equal(plan.archiv, false);

  const res = await loesche(p);
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().modus, 'geloescht');
  assert.match(String(res.headers['set-cookie']), /Max-Age=0/);
  // Abschlussmail an die bisherige Adresse
  await new Promise((r) => { setImmediate(r); });
  const abschluss = mailer.outbox.findLast((m) => m.to === p.email);
  assert.equal(abschluss.subject, 'Dein Saldwell-Konto wurde gelöscht');
  assert.match(abschluss.text, /dein Saldwell-Konto und alle Daten sind gelöscht\./);
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM users WHERE id = ?', [p.userId]), 0);
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM companies WHERE id = ?', [p.companyId]), 0);
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM customers WHERE company_id = ?', [p.companyId]), 0);
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM invoices WHERE company_id = ?', [p.companyId]), 0);
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM audit_log WHERE user_id = ?', [p.userId]), 0);
  // Nur ein anonymer Vermerk bleibt
  assert.equal(await zaehle("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'konto.geloescht' AND entity_id = ? AND user_id IS NULL", [p.userId]), 1);
  // Alte Sitzung gilt nicht mehr, Anmeldung scheitert
  assert.equal((await p.get('/api/konto/ich')).statusCode, 401);
  assert.equal((await anmelden(p.email)).statusCode, 401);
  // Dieselbe Adresse kann sich neu registrieren
  const neu = await app.inject({ method: 'POST', url: '/api/konto/registrieren', payload: { email: p.email, passwort: PW, zustimmung: true, datenschutz: true }, headers: { origin: ORIGIN } });
  assert.equal(neu.statusCode, 201);
  const [u] = await pool.query('SELECT id FROM users WHERE email = ?', [p.email]);
  assert.ok(u[0]);
  nutzer.add(u[0].id);
});

dbTest('Löschen: falsches Passwort 401, nichts gelöscht', async () => {
  const p = await person();
  const res = await p.post('/api/konto/loeschen/code', { passwort: 'falsches-passwort-123' });
  assert.equal(res.statusCode, 401);
  assert.equal(res.json().code, 'wrong_password');
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM users WHERE id = ? AND deleted_at IS NULL', [p.userId]), 1);
});

dbTest('Löschen: ohne Origin (CSRF) 403, unbekannte Felder 400', async () => {
  const p = await person();
  const ohne = anfragen(p.cookie, null);
  assert.equal((await ohne.post('/api/konto/loeschen/code', { passwort: PW })).statusCode, 403);
  assert.equal((await ohne.post('/api/konto/loeschen', { code: '123456' })).statusCode, 403);
  assert.equal((await p.post('/api/konto/loeschen/code', { passwort: PW, alles: true })).statusCode, 400);
  assert.equal((await p.post('/api/konto/loeschen', {})).statusCode, 400);
  // Passwort allein löscht nichts mehr
  assert.equal((await p.post('/api/konto/loeschen', { passwort: PW })).statusCode, 400);
});

dbTest('Löschen mit Team: 409 team_active, bis die Personen entfernt sind', async () => {
  const inhaber = await person();
  const m = await person({ firma: false });
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'member')", [inhaber.companyId, m.userId]);
  const plan = (await inhaber.get('/api/konto/loeschen')).json();
  assert.equal(plan.blockiert, true);
  const res = await loesche(inhaber);
  assert.equal(res.statusCode, 409);
  assert.equal(res.json().code, 'team_active');
  assert.equal(res.json().firmen[0].mitglieder, 1);
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM companies WHERE id = ?', [inhaber.companyId]), 1);
});

dbTest('Mitglied löscht sein Konto: verlässt die Firma, Daten des Inhabers bleiben', async () => {
  const inhaber = await person();
  await kunde(inhaber.companyId);
  const m = await person({ firma: false });
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'accountant')", [inhaber.companyId, m.userId]);
  const res = await loesche(m);
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().modus, 'geloescht');
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM users WHERE id = ?', [m.userId]), 0);
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM company_members WHERE company_id = ?', [inhaber.companyId]), 1);
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM customers WHERE company_id = ?', [inhaber.companyId]), 1);
});

dbTest('Löschen mit Archiv: erst Export bestätigen, dann Zugang weg und Archiv gesperrt aufbewahrt', async () => {
  const p = await person();
  await kunde(p.companyId);
  const fest = await rechnung(p.companyId, { status: 'erstellt', nummer: 'RE-2026-1', datum: '2026-03-02' });
  await rechnung(p.companyId, { status: 'entwurf', nummer: 'RE-2026-2' });

  const plan = (await p.get('/api/konto/loeschen')).json();
  assert.equal(plan.archiv, true);
  assert.equal(plan.firmen[0].modus, 'aufbewahren');
  assert.equal(plan.firmen[0].archiv.rechnungen, 1);
  assert.equal(plan.firmen[0].aufbewahrenBis, '2036-12-31');

  const ohne = await loesche(p);
  assert.equal(ohne.statusCode, 409);
  assert.equal(ohne.json().code, 'archive_export_required');
  assert.equal(ohne.json().firmen[0].aufbewahrenBis, '2036-12-31');

  const res = await loesche(p, { archivExportiert: true });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().modus, 'geschlossen');
  await new Promise((r) => { setImmediate(r); });
  const abschluss = mailer.outbox.findLast((m) => m.to === p.email);
  assert.equal(abschluss.subject, 'Dein Saldwell-Zugang wurde gelöscht');
  assert.match(abschluss.text, /solange das Steuerrecht ihre Aufbewahrung verlangt/);
  // Archiv bleibt unverändert
  assert.equal(await zaehle("SELECT COUNT(*) AS n FROM invoices WHERE id = ? AND status = 'erstellt'", [fest]), 1);
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM companies WHERE id = ?', [p.companyId]), 1);
  // Entwürfe, Kunden, Mitgliedschaft weg
  assert.equal(await zaehle("SELECT COUNT(*) AS n FROM invoices WHERE company_id = ? AND status = 'entwurf'", [p.companyId]), 0);
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM customers WHERE company_id = ?', [p.companyId]), 0);
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM company_members WHERE company_id = ?', [p.companyId]), 0);
  // Person geschlossen: keine E-Mail mehr, keine Anmeldung
  const [u] = await pool.query('SELECT email, deleted_at FROM users WHERE id = ?', [p.userId]);
  assert.equal(u[0].email, geschlosseneEmail(p.userId));
  assert.ok(u[0].deleted_at);
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', [p.userId]), 0);
  assert.equal((await anmelden(p.email)).statusCode, 401);
  assert.equal((await p.get('/api/konto/ich')).statusCode, 401);
});

dbTest('Lösch-Code: falscher, alter und abgelaufener Code löschen nichts; nur der neueste gilt', async () => {
  const p = await person();
  const codeAus = () => /\b(\d{6})\b/.exec(mailer.outbox.findLast((m) => m.to === p.email).text)[1];
  assert.equal((await p.post('/api/konto/loeschen/code', { passwort: PW })).statusCode, 200);
  const erster = codeAus();
  assert.match(mailer.outbox.findLast((m) => m.to === p.email).subject, /Code/);
  const falsch = erster === '000000' ? '111111' : '000000';
  const r1 = await p.post('/api/konto/loeschen', { code: falsch });
  assert.equal(r1.statusCode, 400);
  assert.equal(r1.json().code, 'invalid_code');
  // Neuer Code macht den alten ungültig
  assert.equal((await p.post('/api/konto/loeschen/code', { passwort: PW })).statusCode, 200);
  const zweiter = codeAus();
  if (zweiter !== erster) assert.equal((await p.post('/api/konto/loeschen', { code: erster })).json().code, 'invalid_code');
  // Abgelaufen
  await pool.query("UPDATE email_tokens SET expires_at = ? WHERE user_id = ? AND purpose = 'account_delete' AND used_at IS NULL",
    [new Date(Date.now() - 1000), p.userId]);
  assert.equal((await p.post('/api/konto/loeschen', { code: zweiter })).json().code, 'invalid_code');
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM users WHERE id = ? AND deleted_at IS NULL', [p.userId]), 1);
  // Gültiger Code mit Leerzeichen: löscht
  assert.equal((await p.post('/api/konto/loeschen/code', { passwort: PW })).statusCode, 200);
  const dritter = codeAus();
  const ok = await p.post('/api/konto/loeschen', { code: `${dritter.slice(0, 3)} ${dritter.slice(3)}` });
  assert.equal(ok.statusCode, 200, ok.body);
});

// ---------- Einzelne Firma löschen ----------

/** Zweite eigene Firma für eine Person. */
async function zweiteFirma(userId, name = 'Zweite GmbH') {
  const id = ulid();
  await pool.query("INSERT INTO companies (id, owner_user_id, name, plan) VALUES (?, ?, ?, 'pro')", [id, userId, name]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [id, userId]);
  firmen.add(id);
  return id;
}

dbTest('Firma löschen: einzige Firma bleibt (409 last_company)', async () => {
  const p = await person();
  const plan = (await p.get(`/api/firmen/${p.companyId}/loeschen`)).json();
  assert.equal(plan.modus, 'letzte');
  const res = await p.post(`/api/firmen/${p.companyId}/loeschen`, { passwort: PW });
  assert.equal(res.statusCode, 409);
  assert.equal(res.json().code, 'last_company');
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM companies WHERE id = ?', [p.companyId]), 1);
});

dbTest('Firma löschen ohne Archiv: Firma weg, Konto und andere Firma bleiben', async () => {
  const p = await person();
  const zweite = await zweiteFirma(p.userId);
  await kunde(zweite);
  await rechnung(zweite, { status: 'entwurf' });
  assert.equal((await p.post(`/api/firmen/${zweite}/loeschen`, { passwort: 'falsch-falsch' })).statusCode, 401);
  const plan = (await p.get(`/api/firmen/${zweite}/loeschen`)).json();
  assert.equal(plan.modus, 'loeschen');
  const res = await p.post(`/api/firmen/${zweite}/loeschen`, { passwort: PW });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().modus, 'geloescht');
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM companies WHERE id = ?', [zweite]), 0);
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM companies WHERE id = ?', [p.companyId]), 1);
  const ich = (await p.get('/api/konto/ich')).json();
  assert.equal(ich.company.id, p.companyId);
  assert.equal(ich.firmen.length, 1);
});

dbTest('Firma löschen mit Archiv: erst bestätigen, dann Archiv aufbewahrt und Firma aus der Liste', async () => {
  const p = await person();
  const zweite = await zweiteFirma(p.userId);
  const fest = await rechnung(zweite, { status: 'erstellt', nummer: 'RE-9', datum: '2026-03-02' });
  const ohne = await p.post(`/api/firmen/${zweite}/loeschen`, { passwort: PW });
  assert.equal(ohne.statusCode, 409);
  assert.equal(ohne.json().code, 'archive_export_required');
  const res = await p.post(`/api/firmen/${zweite}/loeschen`, { passwort: PW, archivExportiert: true });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().modus, 'aufbewahrt');
  assert.equal(res.json().aufbewahrenBis, '2036-12-31');
  assert.equal(await zaehle("SELECT COUNT(*) AS n FROM invoices WHERE id = ? AND status = 'erstellt'", [fest]), 1);
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM company_members WHERE company_id = ?', [zweite]), 0);
  const ich = (await p.get('/api/konto/ich')).json();
  assert.ok(!ich.firmen.some((f) => f.id === zweite));
});

dbTest('Firma löschen: fremde Firma 404, Mitglied darf nicht', async () => {
  const a = await person();
  const b = await person();
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'member')", [a.companyId, b.userId]);
  assert.equal((await b.get(`/api/firmen/${a.companyId}/loeschen`)).statusCode, 404);
  // Firma mit Mitglied: blockiert
  await zweiteFirma(a.userId);
  assert.equal((await a.get(`/api/firmen/${a.companyId}/loeschen`)).json().modus, 'blockiert');
  const res = await a.post(`/api/firmen/${a.companyId}/loeschen`, { passwort: PW });
  assert.equal(res.statusCode, 409);
  assert.equal(res.json().code, 'team_active');
  await pool.query('DELETE FROM company_members WHERE company_id = ? AND user_id = ?', [a.companyId, b.userId]);
});

dbTest('Firma verlassen: Mitarbeiter und Steuerberater ja, Inhaber nein, Daten bleiben', async () => {
  const inhaber = await person();
  await kunde(inhaber.companyId);
  for (const rolle of ['member', 'accountant']) {
    const m = await person({ firma: false });
    await pool.query('INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, ?)', [inhaber.companyId, m.userId, rolle]);
    const r = await m.post(`/api/konto/firmen/${inhaber.companyId}/verlassen`, {});
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(await zaehle('SELECT COUNT(*) AS n FROM company_members WHERE company_id = ? AND user_id = ?', [inhaber.companyId, m.userId]), 0);
    assert.equal(await zaehle("SELECT COUNT(*) AS n FROM audit_log WHERE user_id = ? AND action = 'firma.verlassen'", [m.userId]), 1);
    // zweites Mal: nicht mehr dabei
    assert.equal((await m.post(`/api/konto/firmen/${inhaber.companyId}/verlassen`, {})).statusCode, 404);
  }
  const selbst = await inhaber.post(`/api/konto/firmen/${inhaber.companyId}/verlassen`, {});
  assert.equal(selbst.statusCode, 409);
  assert.equal(selbst.json().code, 'owner_cannot_leave');
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM customers WHERE company_id = ?', [inhaber.companyId]), 1);
});

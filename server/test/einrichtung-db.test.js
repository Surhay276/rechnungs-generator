// Einrichtung (Konto-Onboarding) gegen eine echte MySQL/MariaDB: GET/PUT /api/konto/einrichtung
// und companies.name beim Speichern der Einstellungen. Braucht Migration 007_einrichtung.
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { kontoPlugin, cookieName } from '../auth/index.js';
import { erstelleSitzung } from '../auth/sitzungen.js';
import { datenPlugin } from '../daten/index.js';
import { rollenPlugin } from '../firmen/index.js';
import { einrichtungPlugin } from '../einrichtung/index.js';
import { einrichtungUmleitung, EINRICHTUNG } from '../einrichtung/umleitung.js';
import { archivAufraeumen } from './archiv-aufraeumen.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

const ORIGIN = 'http://localhost:3107';
const COOKIE = cookieName(false);
let pool;
let app;
const nutzer = [];
const firmen = [];

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 4 });
  app = await buildApp({ logger: false, konto: false });
  await app.register(kontoPlugin, { pool, mailer: null, appOrigin: ORIGIN, production: false, aufraeumen: false });
  await app.register(rollenPlugin);
  await app.register(datenPlugin, { pool });
  await app.register(einrichtungPlugin, { pool });
  // Wie server/konto-seiten.js: Umleitung vor dem Ausliefern der Übersicht (hier ein einfacher Ersatz)
  app.addHook('onRequest', einrichtungUmleitung(pool));
  app.get('/konto/', async () => 'uebersicht');
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  if (firmen.length) {
    await archivAufraeumen(pool, firmen);
    for (const t of ['customers', 'audit_log', 'company_assets', 'company_members']) {
      await pool.query(`DELETE FROM ${t} WHERE company_id IN (?)`, [firmen]);
    }
    await pool.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
  }
  if (nutzer.length) {
    await pool.query('DELETE FROM audit_log WHERE user_id IN (?)', [nutzer]);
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

/** Person mit eigener Firma (Name wie bei der Registrierung: Teil vor dem @) und Sitzung. */
async function neuePerson({ bestaetigt = true, role = 'owner', firmaVon = null } = {}) {
  const userId = ulid();
  nutzer.push(userId);
  const email = `ein-${userId.toLowerCase()}@example.test`;
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, email, bestaetigt ? new Date() : null, 'x']);
  let companyId = firmaVon;
  if (!companyId) {
    companyId = ulid();
    firmen.push(companyId);
    await pool.query("INSERT INTO companies (id, owner_user_id, name, plan) VALUES (?, ?, ?, 'free')",
      [companyId, userId, email.split('@')[0]]);
  }
  await pool.query('INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, ?)', [companyId, userId, role]);
  const token = await erstelleSitzung(pool, userId);
  const headers = { cookie: `${COOKIE}=${token}`, origin: ORIGIN };
  const anfrage = (method, url, payload, extra = {}) => app.inject({ method, url, payload, headers: { ...headers, ...extra } });
  return { userId, companyId, email, anfrage };
}

const FIRMA = {
  company: { name: 'Muster Design', street: 'Hauptstr. 1', zip: '10115', city: 'Berlin', country: 'DE', taxId: '12/345/67890', vatId: '', iban: '' },
  kleinunternehmer: true,
  defaults: { paymentDays: 14 },
};

async function firmaSpeichern(p, settings) {
  const f = (await p.anfrage('GET', '/api/firma')).json();
  const r = await p.anfrage('PUT', '/api/firma/einstellungen', { settings, version: f.settingsVersion });
  assert.equal(r.statusCode, 200, r.body);
  return r.json();
}

const stand = async (p) => {
  const r = await p.anfrage('GET', '/api/konto/einrichtung');
  assert.equal(r.statusCode, 200, r.body);
  return r.json();
};
const erledigt = (s) => Object.fromEntries(s.schritte.map((x) => [x.key, x.erledigt]));

function rechnung(over = {}) {
  const id = over.id ?? randomUUID();
  return {
    id, number: `RE-${id.slice(0, 6)}`, kind: 'invoice', status: 'entwurf', date: '2026-12-01', currency: 'EUR',
    customer: { name: 'Kunde GmbH', street: 'Weg 2', zip: '10115', city: 'Berlin', country: 'DE' },
    items: [{ description: 'Beratung', quantity: '1', unitPrice: '100,00', unit: 'HUR', taxType: 'S19' }],
    updatedAt: Date.now(),
    ...over,
  };
}

// ---------- Zugriff ----------

dbTest('ohne Anmeldung 401, unbestätigt 403, ohne Origin 403 (CSRF)', async () => {
  const ohne = await app.inject({ method: 'GET', url: '/api/konto/einrichtung' });
  assert.equal(ohne.statusCode, 401);
  const u = await neuePerson({ bestaetigt: false });
  assert.equal((await u.anfrage('GET', '/api/konto/einrichtung')).statusCode, 403);
  const p = await neuePerson();
  const csrf = await p.anfrage('PUT', '/api/konto/einrichtung', { ausgeblendet: true }, { origin: 'https://boese.example' });
  assert.equal(csrf.statusCode, 403);
  assert.equal(csrf.json().code, 'csrf');
});

dbTest('Übersicht führt neue Konten einmal in die Einrichtung, danach nicht mehr', async () => {
  const p = await neuePerson();
  let r = await p.anfrage('GET', '/konto/');
  assert.equal(r.statusCode, 302);
  assert.equal(r.headers.location, EINRICHTUNG);
  assert.equal(r.headers['cache-control'], 'no-store');
  // Unbestätigt und Steuerberater: keine Umleitung
  const u = await neuePerson({ bestaetigt: false });
  assert.equal((await u.anfrage('GET', '/konto/')).statusCode, 200);
  const stb = await neuePerson({ role: 'accountant', firmaVon: p.companyId });
  assert.equal((await stb.anfrage('GET', '/konto/')).statusCode, 200);
  // Nur einmal: schon die Umleitung merkt sich das, „Später einrichten“ führt nicht im Kreis
  assert.equal((await p.anfrage('GET', '/konto/')).statusCode, 200);
  r = await p.anfrage('PUT', '/api/konto/einrichtung', { gestartet: true });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().gestartet, true);
  assert.equal((await p.anfrage('GET', '/konto/')).statusCode, 200);
  assert.equal((await p.anfrage('PUT', '/api/konto/einrichtung', { gestartet: false })).statusCode, 400);
  // Vollständige Firma (z. B. aus der Gratis-App): keine Umleitung
  const voll = await neuePerson();
  await firmaSpeichern(voll, FIRMA);
  assert.equal((await voll.anfrage('GET', '/konto/')).statusCode, 200);
});

dbTest('PUT lehnt unbekannte Felder, falsche Werte und große Körper ab', async () => {
  const p = await neuePerson();
  for (const body of [{ x: 1 }, { uebernahme: 'vielleicht' }, { erledigt: ['firma', 'quatsch'] }, { ausgeblendet: 'ja' }, []]) {
    const r = await p.anfrage('PUT', '/api/konto/einrichtung', body);
    assert.equal(r.statusCode, 400, JSON.stringify(body));
  }
  const gross = await p.anfrage('PUT', '/api/konto/einrichtung', { erledigt: ['bezahlung'], pad: 'x'.repeat(4000) });
  assert.equal(gross.statusCode, 413);
});

// ---------- Ablauf ----------

dbTest('neues Konto: drei offene Schritte, nichts gespeichert', async () => {
  const p = await neuePerson();
  const s = await stand(p);
  assert.deepEqual(s.schritte.map((x) => x.key), ['firma', 'bezahlung', 'erste-rechnung']);
  assert.deepEqual(erledigt(s), { firma: false, bezahlung: false, 'erste-rechnung': false });
  assert.equal(s.fertig, false);
  assert.equal(s.ausgeblendet, false);
  const [[z]] = await pool.query('SELECT onboarding FROM users WHERE id = ?', [p.userId]);
  assert.equal(z.onboarding, null);
});

dbTest('Firmendaten und IBAN werden abgeleitet, erste Rechnung erst nach dem Abschluss', async () => {
  const p = await neuePerson();
  await firmaSpeichern(p, FIRMA);
  assert.deepEqual(erledigt(await stand(p)), { firma: true, bezahlung: false, 'erste-rechnung': false });

  await firmaSpeichern(p, { ...FIRMA, company: { ...FIRMA.company, iban: 'DE89370400440532013000' } });
  assert.equal(erledigt(await stand(p)).bezahlung, true);

  const entwurf = rechnung();
  assert.equal((await p.anfrage('PUT', `/api/rechnungen/${entwurf.id}`, { data: entwurf })).statusCode, 200);
  assert.equal(erledigt(await stand(p))['erste-rechnung'], false, 'ein Entwurf zählt nicht');

  const fertig = rechnung({ status: 'erstellt', lockedAt: Date.now(), snapshot: { company: FIRMA.company, kleinunternehmer: true, design: null } });
  const r = await p.anfrage('PUT', `/api/rechnungen/${fertig.id}`, { data: fertig });
  assert.equal(r.statusCode, 200, r.body);
  const s = await stand(p);
  assert.equal(erledigt(s)['erste-rechnung'], true);
  assert.equal(s.fertig, true);
});

dbTest('PUT: Übernahme, erledigt und Ausblenden werden je Person gespeichert', async () => {
  const p = await neuePerson();
  let r = await p.anfrage('PUT', '/api/konto/einrichtung', { uebernahme: 'nein' });
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json().schritte[0], { key: 'uebernahme', erledigt: true, optional: false });

  r = await p.anfrage('PUT', '/api/konto/einrichtung', { erledigt: ['bezahlung', 'firma'] });
  assert.equal(erledigt(r.json()).bezahlung, true);
  assert.equal(erledigt(r.json()).firma, false, 'firma nur aus den Daten');

  r = await p.anfrage('PUT', '/api/konto/einrichtung', { ausgeblendet: true });
  assert.equal(r.json().ausgeblendet, true);
  const [[z]] = await pool.query('SELECT onboarding FROM users WHERE id = ?', [p.userId]);
  const gespeichert = typeof z.onboarding === 'string' ? JSON.parse(z.onboarding) : z.onboarding;
  assert.deepEqual(gespeichert.erledigt, ['firma', 'bezahlung']);
  assert.equal(gespeichert.uebernahme, 'nein');
  assert.equal(gespeichert.ausgeblendet, true);

  // Eine zweite Person in derselben Firma hat ihren eigenen Stand, sieht aber dieselben Firmendaten
  const m = await neuePerson({ role: 'member', firmaVon: p.companyId });
  const sm = await stand(m);
  assert.equal(sm.ausgeblendet, false);
  assert.equal(sm.schritte.some((x) => x.key === 'uebernahme'), false);
});

dbTest('Steuerberater: lesen geht, Firmendaten bleiben gesperrt', async () => {
  const p = await neuePerson();
  const b = await neuePerson({ role: 'accountant', firmaVon: p.companyId });
  assert.equal((await b.anfrage('GET', '/api/konto/einrichtung')).statusCode, 200);
  const f = (await b.anfrage('GET', '/api/firma')).json();
  const r = await b.anfrage('PUT', '/api/firma/einstellungen', { settings: FIRMA, version: f.settingsVersion });
  assert.equal(r.statusCode, 403);
});

// ---------- companies.name ----------

dbTest('Einstellungen speichern zieht companies.name nach (statt Teil der E-Mail)', async () => {
  const p = await neuePerson();
  const [[vorher]] = await pool.query('SELECT name FROM companies WHERE id = ?', [p.companyId]);
  assert.equal(vorher.name, p.email.split('@')[0]);

  await firmaSpeichern(p, { ...FIRMA, company: { ...FIRMA.company, name: '  Muster   Design  ' } });
  const [[nachher]] = await pool.query('SELECT name FROM companies WHERE id = ?', [p.companyId]);
  assert.equal(nachher.name, 'Muster Design');
  const ich = (await p.anfrage('GET', '/api/firma')).json();
  assert.equal(ich.name, 'Muster Design');

  // Leerer Name überschreibt nichts
  await firmaSpeichern(p, { ...FIRMA, company: { ...FIRMA.company, name: '   ' } });
  const [[leer]] = await pool.query('SELECT name FROM companies WHERE id = ?', [p.companyId]);
  assert.equal(leer.name, 'Muster Design');

  // Konflikt (alte Version): nichts geändert, auch nicht der Name
  const alt = await p.anfrage('PUT', '/api/firma/einstellungen', { settings: { ...FIRMA, company: { ...FIRMA.company, name: 'Andere' } }, version: 0 });
  assert.equal(alt.statusCode, 409);
  const [[danach]] = await pool.query('SELECT name FROM companies WHERE id = ?', [p.companyId]);
  assert.equal(danach.name, 'Muster Design');
});

// ---------- Ansicht der Übersicht („Anpassen“) ----------

dbTest('Ansicht: ausblenden und wieder einblenden, Einrichtung teilt sich das Feld mit dem X', async () => {
  const p = await neuePerson();
  let r = await p.anfrage('GET', '/api/konto/ansicht');
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json(), { aus: [], einrichtung: true });

  // X auf der Karte: erscheint als ausgeblendet, und lässt sich über die Ansicht zurückholen
  await p.anfrage('PUT', '/api/konto/einrichtung', { ausgeblendet: true });
  assert.deepEqual((await p.anfrage('GET', '/api/konto/ansicht')).json().aus, ['einrichtung']);

  r = await p.anfrage('PUT', '/api/konto/ansicht', { aus: ['kacheln', 'rechnungen'] });
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json().aus, ['kacheln', 'rechnungen']);
  assert.equal((await stand(p)).ausgeblendet, false);

  // Andere Einrichtungs-Änderungen lassen die Ansicht stehen
  await p.anfrage('PUT', '/api/konto/einrichtung', { erledigt: ['bezahlung'] });
  assert.deepEqual((await p.anfrage('GET', '/api/konto/ansicht')).json().aus, ['kacheln', 'rechnungen']);

  r = await p.anfrage('PUT', '/api/konto/ansicht', { aus: [] });
  assert.deepEqual(r.json().aus, []);
});

dbTest('Ansicht: ungültige Bereiche 400; Steuerberater darf die eigene Ansicht ändern, ohne Einrichtung', async () => {
  const p = await neuePerson();
  assert.equal((await p.anfrage('PUT', '/api/konto/ansicht', { aus: ['quatsch'] })).statusCode, 400);
  // Tarif-Hinweis lässt sich nicht ausblenden
  assert.equal((await p.anfrage('PUT', '/api/konto/ansicht', { aus: ['upgrade'] })).statusCode, 400);
  // Cloud-Backup steht nur noch in der Seitenleiste: kein Bereich der Übersicht mehr
  assert.equal((await p.anfrage('PUT', '/api/konto/ansicht', { aus: ['backup'] })).statusCode, 400);
  assert.equal((await p.anfrage('PUT', '/api/konto/ansicht', {})).statusCode, 400);
  const stb = await neuePerson({ role: 'accountant', firmaVon: p.companyId });
  const r = await stb.anfrage('PUT', '/api/konto/ansicht', { aus: ['schritte'] });
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json(), { aus: ['schritte'], einrichtung: false });
});

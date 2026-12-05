// Nachrichtenvorlagen gegen MySQL/MariaDB: Routen, Grenze, Trennung der Firmen, Rollen.
// Nur mit DB_HOST und DB_NAME mit "test". request.konto kommt aus dem Test-Header x-test-konto.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { rollenPlugin } from '../firmen/index.js';
import { nachrichtenvorlagenPlugin, MAX_VORLAGEN } from '../versand/nachrichtenvorlagen.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1') ? 'DB_NAME enthält nicht "test"' : null;

let pool;
let app;
const firmen = [];
const nutzer = [];
const konten = new Map();

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 4 });
  app = await buildApp({ logger: false, konto: false });
  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);
  app.addHook('onRequest', async (request) => { request.konto = konten.get(request.headers['x-test-konto']) ?? null; });
  await app.register(rollenPlugin);
  await app.register(nachrichtenvorlagenPlugin, { pool, schreibDrossel: { limit: 1000, fensterMs: 60_000 } });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  if (firmen.length) {
    await pool.query('DELETE FROM message_templates WHERE company_id IN (?)', [firmen]);
    await pool.query('DELETE FROM company_members WHERE company_id IN (?)', [firmen]);
    await pool.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
  }
  if (nutzer.length) await pool.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => { if (SKIP) { t.skip(SKIP); return; } await fn(t); });
}

async function neuerNutzer() {
  const userId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `nv-${userId.toLowerCase()}@example.test`, new Date(), 'x']);
  nutzer.push(userId);
  return userId;
}

/** Zugang als Person mit Rolle in der Firma; liefert eine Anfrage-Funktion. */
function zugang(userId, companyId, role, plan = 'free') {
  const schluessel = `${userId}:${companyId}`;
  konten.set(schluessel, {
    user: { id: userId, email: 'x@example.test', locale: 'de', emailVerified: true },
    company: { id: companyId, name: 'Testfirma', plan, role },
  });
  return (method, url, payload) => app.inject({ method, url, payload, headers: { 'x-test-konto': schluessel } });
}

async function neueFirma() {
  const userId = await neuerNutzer();
  const companyId = ulid();
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan) VALUES (?, ?, ?, ?)', [companyId, userId, 'Testfirma', 'free']);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  firmen.push(companyId);
  return { userId, companyId, anfrage: zugang(userId, companyId, 'owner') };
}

const P = '/api/versand/vorlagen';

dbTest('Anlegen, Liste, Ändern, Löschen', async () => {
  const f = await neueFirma();
  let r = await f.anfrage('GET', P);
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json(), { vorlagen: [], max: MAX_VORLAGEN });

  r = await f.anfrage('POST', P, { name: '  Standard ', betreff: 'Rechnung {nummer}', nachricht: 'Hallo {kunde},\r\n\r\nanbei {nummer}.\r\n' });
  assert.equal(r.statusCode, 201, r.body);
  const v = r.json().vorlage;
  assert.deepEqual(Object.keys(v).sort(), ['aktualisiertAm', 'angelegtAm', 'betreff', 'id', 'nachricht', 'name']);
  assert.equal(v.name, 'Standard');
  assert.equal(v.nachricht, 'Hallo {kunde},\n\nanbei {nummer}.');

  await f.anfrage('POST', P, { name: 'Anfang', nachricht: 'x' });
  r = await f.anfrage('GET', P);
  assert.deepEqual(r.json().vorlagen.map((x) => x.name), ['Anfang', 'Standard']);

  r = await f.anfrage('PUT', `${P}/${v.id}`, { betreff: 'Neu {nummer}' });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().vorlage.betreff, 'Neu {nummer}');
  assert.equal(r.json().vorlage.name, 'Standard');
  assert.equal(r.json().vorlage.nachricht, v.nachricht);

  // Name doppelt (auch in anderer Schreibweise): 409
  r = await f.anfrage('POST', P, { name: 'standard', nachricht: 'y' });
  assert.equal(r.statusCode, 409);
  assert.equal(r.json().code, 'name_taken');
  r = await f.anfrage('PUT', `${P}/${v.id}`, { name: 'ANFANG' });
  assert.equal(r.statusCode, 409);

  r = await f.anfrage('DELETE', `${P}/${v.id}`);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.json(), { ok: true });
  r = await f.anfrage('DELETE', `${P}/${v.id}`);
  assert.equal(r.statusCode, 404);
  r = await f.anfrage('PUT', `${P}/${v.id}`, { name: 'x' });
  assert.equal(r.statusCode, 404);
});

dbTest('Eingaben werden geprüft', async () => {
  const f = await neueFirma();
  const fall = async (body, code) => {
    const r = await f.anfrage('POST', P, body);
    assert.equal(r.statusCode, 400, `${JSON.stringify(body).slice(0, 80)}: ${r.body}`);
    assert.equal(r.json().code, code);
  };
  await fall({ name: '', nachricht: 'x' }, 'invalid_name');
  await fall({ name: 'x'.repeat(61), nachricht: 'x' }, 'invalid_name');
  await fall({ name: 'a', betreff: 'a\nb' }, 'invalid_subject');
  await fall({ name: 'a', betreff: 'x'.repeat(201) }, 'invalid_subject');
  await fall({ name: 'a', nachricht: 'x'.repeat(5001) }, 'invalid_message');
  await fall({ name: 'a', nachricht: 'a\u0007' }, 'invalid_message');
  await fall({ name: 'a', betreff: ' ', nachricht: '' }, 'empty_template');
  await fall([1], 'invalid_data');
  const ok = await f.anfrage('POST', P, { name: 'ä'.repeat(60), betreff: 'ü'.repeat(200), nachricht: 'ö'.repeat(5000) });
  assert.equal(ok.statusCode, 201, ok.body);
  const r = await f.anfrage('PUT', `${P}/${ok.json().vorlage.id}`, { betreff: '', nachricht: '' });
  assert.equal(r.json().code, 'empty_template');
  assert.equal((await f.anfrage('PUT', `${P}/kaputt`, { name: 'x' })).json().code, 'invalid_id');
});

dbTest('Grenze: höchstens 20 Vorlagen je Firma', async () => {
  const f = await neueFirma();
  const alle = await Promise.all(Array.from({ length: MAX_VORLAGEN + 3 }, (_, i) =>
    f.anfrage('POST', P, { name: `Vorlage ${i}`, nachricht: 'x' })));
  assert.equal(alle.filter((r) => r.statusCode === 201).length, MAX_VORLAGEN);
  const zuviel = alle.filter((r) => r.statusCode === 409);
  assert.equal(zuviel.length, 3);
  assert.equal(zuviel[0].json().code, 'limit_reached');
  assert.equal(zuviel[0].json().grenze, MAX_VORLAGEN);
  const [[z]] = await pool.query('SELECT COUNT(*) AS n FROM message_templates WHERE company_id = ?', [f.companyId]);
  assert.equal(Number(z.n), MAX_VORLAGEN);
});

dbTest('Firmen getrennt, Steuerberater nur lesend, Mitarbeiter darf schreiben', async () => {
  const a = await neueFirma();
  const b = await neueFirma();
  const va = (await a.anfrage('POST', P, { name: 'Nur A', nachricht: 'x' })).json().vorlage;
  assert.deepEqual((await b.anfrage('GET', P)).json().vorlagen, []);
  assert.equal((await b.anfrage('PUT', `${P}/${va.id}`, { name: 'B' })).statusCode, 404);
  assert.equal((await b.anfrage('DELETE', `${P}/${va.id}`)).statusCode, 404);

  const stbId = await neuerNutzer();
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'accountant')", [a.companyId, stbId]);
  const stb = zugang(stbId, a.companyId, 'accountant');
  assert.equal((await stb('GET', P)).json().vorlagen.length, 1);
  for (const [m, url, body] of [['POST', P, { name: 'x', nachricht: 'x' }], ['PUT', `${P}/${va.id}`, { name: 'y' }], ['DELETE', `${P}/${va.id}`]]) {
    const r = await stb(m, url, body);
    assert.equal(r.statusCode, 403, `${m} ${r.body}`);
    assert.equal(r.json().code, 'read_only');
  }

  const maId = await neuerNutzer();
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'member')", [a.companyId, maId]);
  const ma = zugang(maId, a.companyId, 'member');
  assert.equal((await ma('POST', P, { name: 'Von Mitarbeiter', nachricht: 'x' })).statusCode, 201);
});

dbTest('Ohne Anmeldung 401, Tarif-Hook greift', async () => {
  const r = await app.inject({ method: 'GET', url: P });
  assert.equal(r.statusCode, 401);
  const f = await neueFirma();
  const alt = process.env.TARIFE_DURCHSETZEN;
  process.env.TARIFE_DURCHSETZEN = '1';
  try {
    // versand gilt ab Free: also auch mit durchgesetzten Tarifen erlaubt
    assert.equal((await f.anfrage('GET', P)).statusCode, 200);
  } finally {
    if (alt === undefined) delete process.env.TARIFE_DURCHSETZEN; else process.env.TARIFE_DURCHSETZEN = alt;
  }
});

// Integrationstests für den Schutz der Datenbank (Cloud-Daten): Grenzen für offene
// Entwürfe und Kunden, Drosselung der Schreibzugriffe, Logos nur einmal je Firma.
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
// Wie daten-api.test.js: request.konto kommt aus dem Test-Header x-test-firma.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { datenPlugin } from '../daten/index.js';
import { archivAufraeumen } from './archiv-aufraeumen.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

let pool;
let app; // Standard-Drosselung
let appGedrosselt; // kleine Drosselung: 3 Schreibzugriffe pro Minute
const konten = new Map(); // companyId → request.konto
const firmen = [];
const nutzer = [];

async function bauApp(opts) {
  const a = await buildApp({ logger: false, konto: false });
  if (!a.hasRequestDecorator('konto')) a.decorateRequest('konto', null);
  a.addHook('onRequest', async (request) => {
    const id = request.headers['x-test-firma'];
    request.konto = (typeof id === 'string' && konten.get(id)) || null;
  });
  await a.register(datenPlugin, { pool, ...opts });
  await a.ready();
  return a;
}

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 8 });
  app = await bauApp({});
  appGedrosselt = await bauApp({ schreibDrossel: { limit: 3, fensterMs: 60_000 } });
});

after(async () => {
  if (SKIP) return;
  await app.close();
  await appGedrosselt.close();
  if (firmen.length) {
    const f = firmen;
    await archivAufraeumen(pool, f);
    await pool.query('DELETE FROM customers WHERE company_id IN (?)', [f]);
    await pool.query('DELETE FROM company_assets WHERE company_id IN (?)', [f]);
    await pool.query('DELETE FROM audit_log WHERE company_id IN (?)', [f]);
    await pool.query('DELETE FROM company_members WHERE company_id IN (?)', [f]);
    await pool.query('DELETE FROM companies WHERE id IN (?)', [f]);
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

/** Legt Nutzer + Firma direkt per SQL an und gibt Anfrage-Hilfen zurück. */
async function neueFirma(plan = 'free') {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `schutz-${userId.toLowerCase()}@example.test`, new Date(), 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan) VALUES (?, ?, ?, ?)', [companyId, userId, 'Testfirma', plan]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  nutzer.push(userId);
  firmen.push(companyId);
  konten.set(companyId, {
    user: { id: userId, email: 'x@example.test', locale: 'de', emailVerified: true },
    company: { id: companyId, name: 'Testfirma', plan, role: 'owner' },
  });
  const headers = { 'x-test-firma': companyId };
  const anfrage = (method, url, payload) => app.inject({ method, url, payload, headers });
  const gedrosselt = (method, url, payload) => appGedrosselt.inject({ method, url, payload, headers });
  return { userId, companyId, anfrage, gedrosselt };
}

function rechnung(over = {}) {
  const id = over.id ?? randomUUID();
  return {
    id, number: `RE-${id.slice(0, 6)}`, kind: 'invoice', status: 'entwurf', date: '2026-12-01', currency: 'EUR',
    customer: { name: 'Muster GmbH', street: 'Hauptstr. 1', zip: '10115', city: 'Berlin', country: 'DE' },
    items: [{ description: 'Beratung', quantity: '2', unitPrice: '100,00', unit: 'HUR', taxType: 'S19' }],
    updatedAt: Date.now(),
    ...over,
  };
}

const abschliessen = (inv, logo) => ({
  ...inv, status: 'erstellt', lockedAt: Date.now(),
  snapshot: { company: { name: 'Testfirma', ...(logo ? { logo } : {}) }, kleinunternehmer: false, design: null },
});

/** Offene Entwürfe per SQL vorbelegen. */
async function entwuerfeVorbelegen(companyId, n) {
  const zeilen = Array.from({ length: n }, () => [ulid(), companyId, randomUUID(), 'entwurf', '{}']);
  await pool.query('INSERT INTO invoices (id, company_id, client_id, status, data) VALUES ?', [zeilen]);
}

/** Kunden per SQL vorbelegen. */
async function kundenVorbelegen(companyId, n) {
  const zeilen = Array.from({ length: n }, (_, i) => [ulid(), companyId, randomUUID(), `Kunde ${i}`, '{}']);
  await pool.query('INSERT INTO customers (id, company_id, client_id, name, data) VALUES ?', [zeilen]);
}

// Gültiges PNG-Base64 über 2 KB (Inhalt egal, nur das Muster zählt)
const LOGO = 'data:image/png;base64,' + Buffer.alloc(3000, 7).toString('base64');
const LOGO_HASH = createHash('sha256').update(LOGO, 'ascii').digest('hex');
/** JSON-Spalte als Text (der Treiber liefert sie je nach Typ als String oder Objekt). */
const alsText = (wert) => (typeof wert === 'string' ? wert : JSON.stringify(wert));

// ---------- Entwürfe ----------

dbTest('draft_limit: Free 20 offene Entwürfe, der 21. gibt 402; Ändern und Abschließen gehen weiter', async () => {
  const f = await neueFirma('free');
  await entwuerfeVorbelegen(f.companyId, 19);
  const zwanzig = rechnung();
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${zwanzig.id}`, { data: zwanzig })).statusCode, 200);

  const n = (await f.anfrage('GET', '/api/nutzung')).json();
  assert.deepEqual(n.entwuerfe, { anzahl: 20, grenze: 20 });

  // 21. neuer Entwurf: Grenze
  const neu = rechnung();
  const r = await f.anfrage('PUT', `/api/rechnungen/${neu.id}`, { data: neu });
  assert.equal(r.statusCode, 402);
  const body = r.json();
  assert.equal(body.code, 'draft_limit');
  assert.deepEqual([body.plan, body.grenze, body.anzahl], ['free', 20, 20]);
  assert.equal(body.upgradeUrl, 'https://saldwell.de/preise/');
  assert.match(body.error, /Mit Saldwell Plus geht mehr\.$/);
  assert.doesNotMatch(body.error, /[–—]/);
  assert.equal((await f.anfrage('GET', `/api/rechnungen/${neu.id}`)).statusCode, 404);

  // Vorhandenen Entwurf ändern: geht weiter
  const aendern = await f.anfrage('PUT', `/api/rechnungen/${zwanzig.id}`, { data: { ...zwanzig, number: 'RE-NEU' }, version: 1 });
  assert.equal(aendern.statusCode, 200, aendern.body);
  assert.equal(aendern.json().version, 2);

  // Neue Rechnung direkt abschließen: ist kein neuer Entwurf
  const direkt = abschliessen(rechnung());
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${direkt.id}`, { data: direkt })).statusCode, 200);

  // Vorhandenen Entwurf abschließen: geht, danach ist wieder Platz für einen Entwurf
  const fertig = await f.anfrage('PUT', `/api/rechnungen/${zwanzig.id}`, { data: abschliessen({ ...zwanzig, number: 'RE-NEU' }), version: 2 });
  assert.equal(fertig.statusCode, 200, fertig.body);
  assert.deepEqual((await f.anfrage('GET', '/api/nutzung')).json().entwuerfe, { anzahl: 19, grenze: 20 });
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${neu.id}`, { data: neu })).statusCode, 200);
  const nochEiner = rechnung();
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${nochEiner.id}`, { data: nochEiner })).json().code, 'draft_limit');

  // Gelöschter Entwurf gibt Platz frei
  assert.equal((await f.anfrage('DELETE', `/api/rechnungen/${neu.id}`)).statusCode, 200);
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${nochEiner.id}`, { data: nochEiner })).statusCode, 200);
});

dbTest('draft_limit: Plus hat 500, Hinweis auf Pro', async () => {
  const f = await neueFirma('plus');
  await entwuerfeVorbelegen(f.companyId, 500);
  assert.deepEqual((await f.anfrage('GET', '/api/nutzung')).json().entwuerfe, { anzahl: 500, grenze: 500 });
  const neu = rechnung();
  const r = await f.anfrage('PUT', `/api/rechnungen/${neu.id}`, { data: neu });
  assert.equal(r.statusCode, 402);
  assert.equal(r.json().code, 'draft_limit');
  assert.match(r.json().error, /Mit Saldwell Pro geht mehr\.$/);
});

dbTest('draft_limit: gleichzeitige neue Entwürfe überlaufen die Grenze nicht', async () => {
  const f = await neueFirma('free');
  await entwuerfeVorbelegen(f.companyId, 18);
  const neue = Array.from({ length: 5 }, () => rechnung());
  const ergebnisse = await Promise.all(neue.map((e) => f.anfrage('PUT', `/api/rechnungen/${e.id}`, { data: e })));
  assert.deepEqual(ergebnisse.map((r) => r.statusCode).sort(), [200, 200, 402, 402, 402]);
  assert.equal((await f.anfrage('GET', '/api/nutzung')).json().entwuerfe.anzahl, 20);
});

// ---------- Kunden ----------

dbTest('customer_limit: Free 200 Kunden, Ändern geht, Löschen gibt Platz frei', async () => {
  const f = await neueFirma('free');
  await kundenVorbelegen(f.companyId, 199);
  const k = { id: randomUUID(), name: 'Anna Beispiel', country: 'DE' };
  assert.equal((await f.anfrage('PUT', `/api/kunden/${k.id}`, { data: k })).statusCode, 200);
  assert.deepEqual((await f.anfrage('GET', '/api/nutzung')).json().kunden, { anzahl: 200, grenze: 200 });

  const zuViel = { id: randomUUID(), name: 'Bernd Beispiel', country: 'DE' };
  const r = await f.anfrage('PUT', `/api/kunden/${zuViel.id}`, { data: zuViel });
  assert.equal(r.statusCode, 402);
  const body = r.json();
  assert.equal(body.code, 'customer_limit');
  assert.deepEqual([body.plan, body.grenze, body.anzahl], ['free', 200, 200]);
  assert.match(body.error, /Mit Saldwell Plus geht mehr\.$/);
  assert.doesNotMatch(body.error, /[–—]/);

  // Ändern eines vorhandenen Kunden geht weiter
  const b = await f.anfrage('PUT', `/api/kunden/${k.id}`, { data: { ...k, city: 'Bremen' }, version: 1 });
  assert.equal(b.statusCode, 200, b.body);

  // Löschen gibt Platz frei; Wiederbeleben des gelöschten zählt als neuer Kunde
  assert.equal((await f.anfrage('DELETE', `/api/kunden/${k.id}`)).statusCode, 200);
  assert.equal((await f.anfrage('PUT', `/api/kunden/${zuViel.id}`, { data: zuViel })).statusCode, 200);
  const wieder = await f.anfrage('PUT', `/api/kunden/${k.id}`, { data: k });
  assert.equal(wieder.statusCode, 402);
  assert.equal(wieder.json().code, 'customer_limit');
});

// ---------- Drosselung ----------

dbTest('Drosselung: zu viele Schreibzugriffe je Firma geben 429 mit Retry-After', async () => {
  const f = await neueFirma('free');
  const andere = await neueFirma('free');
  const k = { id: randomUUID(), name: 'Anna', country: 'DE' };
  assert.equal((await f.gedrosselt('PUT', `/api/kunden/${k.id}`, { data: k })).statusCode, 200);
  const inv = rechnung();
  assert.equal((await f.gedrosselt('PUT', `/api/rechnungen/${inv.id}`, { data: inv })).statusCode, 200);
  assert.equal((await f.gedrosselt('PUT', '/api/firma/einstellungen', { settings: { a: 1 }, version: 0 })).statusCode, 200);

  // 4. Schreibzugriff im Fenster: gedrosselt, auch für DELETE
  const r = await f.gedrosselt('PUT', `/api/rechnungen/${inv.id}`, { data: inv, version: 1 });
  assert.equal(r.statusCode, 429);
  assert.equal(r.json().code, 'rate_limited');
  assert.doesNotMatch(r.json().error, /[–—]/);
  const warten = Number(r.headers['retry-after']);
  assert.ok(Number.isInteger(warten) && warten >= 1 && warten <= 60, `Retry-After ${r.headers['retry-after']}`);
  assert.equal((await f.gedrosselt('DELETE', `/api/kunden/${k.id}`)).statusCode, 429);
  // Nichts geändert
  assert.equal((await f.gedrosselt('GET', `/api/rechnungen/${inv.id}`)).json().version, 1);

  // Lesen bleibt erlaubt
  assert.equal((await f.gedrosselt('GET', '/api/rechnungen')).statusCode, 200);
  assert.equal((await f.gedrosselt('GET', '/api/nutzung')).statusCode, 200);
  // Andere Firma ist nicht betroffen
  const k2 = { id: randomUUID(), name: 'Bernd', country: 'DE' };
  assert.equal((await andere.gedrosselt('PUT', `/api/kunden/${k2.id}`, { data: k2 })).statusCode, 200);
  // Ohne Anmeldung: 401, nicht 429 (Drosselung erst nach der Anmeldung)
  const ohne = await appGedrosselt.inject({ method: 'PUT', url: `/api/kunden/${k2.id}`, payload: { data: k2 } });
  assert.equal(ohne.statusCode, 401);
});

// ---------- Logos nur einmal je Firma ----------

dbTest('Logo: einmal je Firma gespeichert, beim Lesen und im Konflikt wieder voll da', async () => {
  const f = await neueFirma('free');
  assert.ok(LOGO.length >= 2048);
  const settings = { company: { name: 'Meine Firma', logo: LOGO }, kleinunternehmer: false };
  const p = await f.anfrage('PUT', '/api/firma/einstellungen', { settings, version: 0 });
  assert.equal(p.statusCode, 200, p.body);

  // In der Datenbank nur der Verweis
  const [[firma]] = await pool.query('SELECT settings FROM companies WHERE id = ?', [f.companyId]);
  const roh = alsText(firma.settings);
  assert.ok(roh.includes(`asset:sha256:${LOGO_HASH}`));
  assert.ok(!roh.includes('base64'));

  // Zwei Rechnungen mit demselben Logo abschließen
  const a = abschliessen(rechnung(), LOGO);
  const b = abschliessen(rechnung(), LOGO);
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${a.id}`, { data: a })).statusCode, 200);
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${b.id}`, { data: b })).statusCode, 200);

  const [assets] = await pool.query('SELECT sha256, bytes FROM company_assets WHERE company_id = ?', [f.companyId]);
  assert.equal(assets.length, 1);
  assert.equal(assets[0].sha256, LOGO_HASH);
  assert.equal(assets[0].bytes, LOGO.length);
  const [zeilen] = await pool.query('SELECT data FROM invoices WHERE company_id = ?', [f.companyId]);
  assert.equal(zeilen.length, 2);
  for (const z of zeilen.map((x) => alsText(x.data))) {
    assert.ok(z.includes(`asset:sha256:${LOGO_HASH}`), 'Verweis in invoices.data');
    assert.ok(!z.includes('base64'), 'kein Bild in invoices.data');
    assert.ok(z.length < 2000);
  }

  // Lesen: volles Logo
  const ga = (await f.anfrage('GET', `/api/rechnungen/${a.id}`)).json();
  assert.equal(ga.data.snapshot.company.logo, LOGO);
  assert.deepEqual(ga.data, a);
  const gf = (await f.anfrage('GET', '/api/firma')).json();
  assert.equal(gf.settings.company.logo, LOGO);
  assert.deepEqual(gf.settings, settings);

  // Konflikt bei den Einstellungen: aktueller Stand mit vollem Logo
  const alt = await f.anfrage('PUT', '/api/firma/einstellungen', { settings: { x: 1 }, version: 0 });
  assert.equal(alt.statusCode, 409);
  assert.equal(alt.json().aktuell.settings.company.logo, LOGO);

  // Konflikt bei einer Rechnung (Entwurf mit Logo im snapshot): aktueller Stand mit vollem Logo
  const e = { ...rechnung(), snapshot: { company: { name: 'Testfirma', logo: LOGO } } };
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${e.id}`, { data: e })).statusCode, 200);
  const k1 = await f.anfrage('PUT', `/api/rechnungen/${e.id}`, { data: e });
  assert.equal(k1.statusCode, 409);
  assert.equal(k1.json().aktuell.data.snapshot.company.logo, LOGO);
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${e.id}`, { data: e, version: 1 })).statusCode, 200);
  const k2 = await f.anfrage('PUT', `/api/rechnungen/${e.id}`, { data: e, version: 1 });
  assert.equal(k2.statusCode, 409);
  assert.equal(k2.json().aktuell.data.snapshot.company.logo, LOGO);
  // Immer noch nur ein Eintrag
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM company_assets WHERE company_id = ?', [f.companyId]);
  assert.equal(Number(n), 1);
});

dbTest('Logo: je Firma getrennt, kleine Bilder bleiben im JSON', async () => {
  const a = await neueFirma('free');
  const b = await neueFirma('free');
  for (const f of [a, b]) {
    const p = await f.anfrage('PUT', '/api/firma/einstellungen', { settings: { company: { logo: LOGO } }, version: 0 });
    assert.equal(p.statusCode, 200, p.body);
  }
  const [zeilen] = await pool.query('SELECT company_id FROM company_assets WHERE company_id IN (?)', [[a.companyId, b.companyId]]);
  assert.equal(zeilen.length, 2);
  // Firma B sieht das Logo nur über ihren eigenen Eintrag: ohne Eintrag bleibt das Feld leer
  await pool.query('DELETE FROM company_assets WHERE company_id = ?', [b.companyId]);
  assert.equal((await b.anfrage('GET', '/api/firma')).json().settings.company.logo, '');
  assert.equal((await a.anfrage('GET', '/api/firma')).json().settings.company.logo, LOGO);

  // Kleines Logo (unter 1 KB): bleibt unverändert im JSON
  const klein = 'data:image/png;base64,' + Buffer.alloc(100, 1).toString('base64');
  const inv = abschliessen(rechnung(), klein);
  assert.equal((await a.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: inv })).statusCode, 200);
  const [[z]] = await pool.query('SELECT data FROM invoices WHERE company_id = ? AND client_id = ?', [a.companyId, inv.id]);
  assert.ok(alsText(z.data).includes(klein));
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM company_assets WHERE company_id = ?', [a.companyId]);
  assert.equal(Number(n), 1);
});

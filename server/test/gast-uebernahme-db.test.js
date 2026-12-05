// Übernahme der Gastdaten in der Einrichtung (konto/js/gast-uebernahme.js) gegen eine echte MySQL/MariaDB:
// keine doppelten Datensätze, auch wenn danach die Logik der Cloud-Brücke (sync-logik.js) läuft,
// und die Free-Grenze (3 abgeschlossene Rechnungen im Monat) gilt.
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
import { archivAufraeumen } from './archiv-aufraeumen.js';
import { uebernimmGastDaten } from '../../konto/js/gast-uebernahme.js';
import {
  STORE_KEY, CLOUD_KEY, ladeZustand, brauchtDetails, mischeCloud, ermittleAenderungen,
} from '../../konto/js/sync-logik.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

const ORIGIN = 'http://localhost:3108';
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

/** Neue Person mit Free-Firma und api() wie konto/js/api.js (Fehler mit status, code, daten). */
async function neuePerson() {
  const userId = ulid();
  nutzer.push(userId);
  const email = `gast-${userId.toLowerCase()}@example.test`;
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)', [userId, email, new Date(), 'x']);
  const companyId = ulid();
  firmen.push(companyId);
  await pool.query("INSERT INTO companies (id, owner_user_id, name, plan) VALUES (?, ?, ?, 'free')", [companyId, userId, email.split('@')[0]]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  const token = await erstelleSitzung(pool, userId);
  const api = async (method, url, payload) => {
    const r = await app.inject({ method, url, payload, headers: { cookie: `${COOKIE}=${token}`, origin: ORIGIN } });
    const daten = r.body ? JSON.parse(r.body) : null;
    if (r.statusCode >= 400) throw Object.assign(new Error(daten?.error ?? 'Fehler'), { status: r.statusCode, code: daten?.code, daten });
    return daten;
  };
  return { userId, companyId, api };
}

function speicher(start = {}) {
  const m = new Map(Object.entries(start));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}

const FIRMA = {
  company: { name: 'Gast Design', street: 'Hauptstr. 1', zip: '10115', city: 'Berlin', country: 'DE', taxId: '12/345/67890', vatId: '', iban: '' },
  kleinunternehmer: true,
  defaults: { paymentDays: 14 },
};

function rechnung(status = 'entwurf') {
  const id = randomUUID();
  return {
    id, number: `RE-${id.slice(0, 8)}`, kind: 'invoice', status, date: '2026-12-01', currency: 'EUR',
    customer: { name: 'Kunde GmbH', street: 'Weg 2', zip: '10115', city: 'Berlin', country: 'DE' },
    items: [{ description: 'Beratung', quantity: '1', unitPrice: '100,00', unit: 'HUR', taxType: 'S19' }],
    updatedAt: Date.now(),
  };
}

const gastStore = (invoices, customers) => JSON.stringify({ settings: FIRMA, customers, invoices, currentId: invoices[0]?.id ?? null });

async function zaehle(companyId) {
  const [[r]] = await pool.query('SELECT COUNT(*) AS n, COUNT(DISTINCT client_id) AS d FROM invoices WHERE company_id = ? AND deleted_at IS NULL', [companyId]);
  const [[k]] = await pool.query('SELECT COUNT(*) AS n, COUNT(DISTINCT client_id) AS d FROM customers WHERE company_id = ? AND deleted_at IS NULL', [companyId]);
  return { rechnungen: Number(r.n), rechnungenEindeutig: Number(r.d), kunden: Number(k.n), kundenEindeutig: Number(k.d) };
}

/** Ein Durchlauf der Cloud-Brücke wie cloud-bruecke.js (ladeAusCloud, dann abgleich), ohne DOM. */
async function brueckenLauf(api, storage, userId) {
  let gemerkt = ladeZustand(storage.getItem(CLOUD_KEY), userId);
  for (const g of Object.values(gemerkt.rechnungen)) if (g.limit) { g.h = null; delete g.limit; }
  const store = JSON.parse(storage.getItem(STORE_KEY));
  const [liste, kunden, firma] = await Promise.all([api('GET', '/api/rechnungen'), api('GET', '/api/kunden'), api('GET', '/api/firma')]);
  const ids = brauchtDetails(store, liste.rechnungen, gemerkt);
  const details = await Promise.all(ids.map((id) => api('GET', `/api/rechnungen/${id}`)));
  const m = mischeCloud(store, { rechnungen: details, liste: liste.rechnungen, kunden: kunden.kunden, firma }, gemerkt);
  gemerkt = m.gemerkt;
  storage.setItem(STORE_KEY, JSON.stringify(m.store));
  const a = ermittleAenderungen(m.store, gemerkt);
  const gesendet = [];
  for (const r of a.rechnungen) {
    gesendet.push(r.id);
    try { await api('PUT', `/api/rechnungen/${r.id}`, r.version != null ? { data: r.data, version: r.version } : { data: r.data }); } catch { /* wie die Brücke: Ablehnung bleibt im Browser */ }
  }
  for (const k of a.kunden) {
    gesendet.push(k.id);
    try { await api('PUT', `/api/kunden/${k.id}`, k.version != null ? { data: k.data, version: k.version } : { data: k.data }); } catch { /* s. o. */ }
  }
  return { aenderungen: a, gesendet, geaendert: m.geaendert };
}

dbTest('Übernahme und danach Brücke: keine doppelten Rechnungen oder Kunden, nichts mehr hochzuladen', async () => {
  const p = await neuePerson();
  const invoices = [rechnung('erstellt'), rechnung(), rechnung()];
  const customers = [{ id: randomUUID(), name: 'Kunde GmbH' }, { id: randomUUID(), name: 'Zweite AG' }];
  const s = speicher({ [STORE_KEY]: gastStore(invoices, customers) });
  const firma = await p.api('GET', '/api/firma');

  const e = await uebernimmGastDaten({ api: p.api, storage: s, nutzer: p.userId, cloudFirma: firma });
  assert.deepEqual([e.rechnungen, e.kunden, e.einstellungen, e.unterbrochen], [3, 2, true, false]);
  assert.deepEqual(await zaehle(p.companyId), { rechnungen: 3, rechnungenEindeutig: 3, kunden: 2, kundenEindeutig: 2 });

  // Brücke beim nächsten Öffnen des Editors: findet nichts zum Hochladen
  const b = await brueckenLauf(p.api, s, p.userId);
  assert.deepEqual(b.gesendet, []);
  assert.equal(b.aenderungen.einstellungen, null);
  assert.equal(JSON.parse(s.getItem(STORE_KEY)).invoices.length, 3);

  // Übernahme noch einmal (z. B. Seite neu geladen): keine neuen Datensätze
  const e2 = await uebernimmGastDaten({ api: p.api, storage: s, nutzer: p.userId, cloudFirma: await p.api('GET', '/api/firma') });
  assert.equal(e2.rechnungen + e2.kunden, 0);
  assert.deepEqual(await zaehle(p.companyId), { rechnungen: 3, rechnungenEindeutig: 3, kunden: 2, kundenEindeutig: 2 });
});

dbTest('auch ohne gemerkten Stand (Speicher geleert) legt die Brücke nichts doppelt an', async () => {
  const p = await neuePerson();
  const invoices = [rechnung('erstellt'), rechnung()];
  const customers = [{ id: randomUUID(), name: 'Kunde GmbH' }];
  const s = speicher({ [STORE_KEY]: gastStore(invoices, customers) });
  await uebernimmGastDaten({ api: p.api, storage: s, nutzer: p.userId, cloudFirma: await p.api('GET', '/api/firma') });
  s.removeItem(CLOUD_KEY);
  await brueckenLauf(p.api, s, p.userId);
  await brueckenLauf(p.api, s, p.userId);
  assert.deepEqual(await zaehle(p.companyId), { rechnungen: 2, rechnungenEindeutig: 2, kunden: 1, kundenEindeutig: 1 });
  assert.equal(JSON.parse(s.getItem(STORE_KEY)).invoices.length, 2);
  assert.equal(JSON.parse(s.getItem(STORE_KEY)).customers.length, 1);
});

dbTest('Free-Grenze: 3 abgeschlossene in die Cloud, der Rest bleibt im Browser; die Brücke legt nichts doppelt an', async () => {
  const p = await neuePerson();
  const invoices = Array.from({ length: 5 }, () => rechnung('erstellt'));
  const s = speicher({ [STORE_KEY]: gastStore(invoices, []) });
  const e = await uebernimmGastDaten({ api: p.api, storage: s, nutzer: p.userId, cloudFirma: await p.api('GET', '/api/firma') });
  assert.equal(e.rechnungen, 3);
  assert.deepEqual(e.imBrowser, { rechnungen: 2, kunden: 0 });
  assert.equal(e.grenze.code, 'free_limit');
  assert.equal(e.grenze.grenze, 3);
  assert.equal((await zaehle(p.companyId)).rechnungen, 3);
  // Nichts im Browser verloren
  assert.equal(JSON.parse(s.getItem(STORE_KEY)).invoices.length, 5);
  // Brücke versucht die zwei erneut (Grenze gilt weiter), legt aber nichts doppelt an
  const b = await brueckenLauf(p.api, s, p.userId);
  assert.equal(b.gesendet.length, 2);
  assert.deepEqual(await zaehle(p.companyId), { rechnungen: 3, rechnungenEindeutig: 3, kunden: 0, kundenEindeutig: 0 });
});

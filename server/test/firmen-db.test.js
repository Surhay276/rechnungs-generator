// Firmen, aktive Firma und Rollen (Phase G, Teil 1) gegen eine echte MySQL/MariaDB.
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
// Echte Sitzungen: kontoPlugin lädt request.konto aus dem Cookie, dazu rollenPlugin,
// datenPlugin, archivPlugin und firmenPlugin in derselben Reihenfolge wie in server/app.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { kontoPlugin, cookieName } from '../auth/index.js';
import { erstelleSitzung, entferneAktiveFirma } from '../auth/sitzungen.js';
import { datenPlugin } from '../daten/index.js';
import { archivPlugin } from '../archiv/index.js';
import { firmenPlugin, rollenPlugin } from '../firmen/index.js';
import { PRO_MAX_FIRMEN } from '../plus/tarif.js';
import { archivAufraeumen } from './archiv-aufraeumen.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

const ORIGIN = 'http://localhost:3101';
const COOKIE = cookieName(false);
let pool;
let app;
const nutzer = [];

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 8 });
  app = await buildApp({ logger: false, konto: false });
  await app.register(kontoPlugin, { pool, mailer: null, appOrigin: ORIGIN, production: false, aufraeumen: false });
  await app.register(rollenPlugin);
  await app.register(datenPlugin, { pool });
  await app.register(archivPlugin, { pool });
  await app.register(firmenPlugin, { pool });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  if (nutzer.length) {
    const [z] = await pool.query('SELECT id FROM companies WHERE owner_user_id IN (?)', [nutzer]);
    const firmen = z.map((r) => r.id);
    if (firmen.length) {
      await archivAufraeumen(pool, firmen);
      for (const t of ['customers', 'audit_log', 'company_members']) {
        await pool.query(`DELETE FROM ${t} WHERE company_id IN (?)`, [firmen]);
      }
      await pool.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
    }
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

/** Person mit bestätigter E-Mail, eigener Firma (owner) und angemeldeter Sitzung. */
async function neuePerson({ firmaName = 'Eigene GmbH', plan = 'pro', ohneFirma = false } = {}) {
  const userId = ulid();
  nutzer.push(userId);
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `firmen-${userId.toLowerCase()}@example.test`, new Date(), 'x']);
  let companyId = null;
  if (!ohneFirma) companyId = await neueFirma(userId, { name: firmaName, plan });
  const token = await erstelleSitzung(pool, userId);
  const headers = { cookie: `${COOKIE}=${token}`, origin: ORIGIN };
  const anfrage = (method, url, payload) => app.inject({ method, url, payload, headers });
  return { userId, companyId, anfrage, token };
}

async function neueFirma(ownerId, { name = 'Firma', plan = 'pro' } = {}) {
  const id = ulid();
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan) VALUES (?, ?, ?, ?)', [id, ownerId, name, plan]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [id, ownerId]);
  return id;
}

async function aufnehmen(companyId, userId, role) {
  // created_at etwas später als die eigene Firma, damit die Reihenfolge eindeutig ist
  await pool.query('INSERT INTO company_members (company_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
    [companyId, userId, role, new Date(Date.now() + 1000)]);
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
const abschliessen = (inv) => ({ ...inv, status: 'erstellt', lockedAt: Date.now(), snapshot: { company: { name: 'Testfirma' }, kleinunternehmer: false, design: null } });

/** Legt in der aktiven Firma der Person einen Kunden, einen Entwurf und eine abgeschlossene Rechnung an. */
async function datenAnlegen(p) {
  const kunde = { id: randomUUID(), name: `Kunde ${p.userId.slice(-4)}`, country: 'DE' };
  assert.equal((await p.anfrage('PUT', `/api/kunden/${kunde.id}`, { data: kunde })).statusCode, 200);
  const entwurf = rechnung();
  assert.equal((await p.anfrage('PUT', `/api/rechnungen/${entwurf.id}`, { data: entwurf })).statusCode, 200);
  const fertig = abschliessen(rechnung());
  const r = await p.anfrage('PUT', `/api/rechnungen/${fertig.id}`, { data: fertig });
  assert.equal(r.statusCode, 200, r.body);
  return { kunde: kunde.id, entwurf: entwurf.id, fertig: fertig.id };
}

/** Was sieht die Person gerade (Rechnungen, Kunden, Archiv)? */
async function sicht(p) {
  const [r, k, a] = await Promise.all([p.anfrage('GET', '/api/rechnungen'), p.anfrage('GET', '/api/kunden'), p.anfrage('GET', '/api/archiv')]);
  for (const x of [r, k, a]) assert.equal(x.statusCode, 200, x.body);
  return {
    rechnungen: r.json().rechnungen.map((z) => z.clientId).sort(),
    kunden: k.json().kunden.map((z) => z.clientId).sort(),
    archiv: a.json().rechnungen.map((z) => z.clientId ?? z.client_id).sort(),
  };
}

// ---------- Trennung ----------

dbTest('zweite Person sieht nur ihre Firma (Rechnungen, Kunden, Archiv)', async () => {
  const a = await neuePerson({ firmaName: 'A GmbH' });
  const b = await neuePerson({ firmaName: 'B GmbH' });
  const da = await datenAnlegen(a);
  const db = await datenAnlegen(b);

  const sa = await sicht(a);
  const sb = await sicht(b);
  assert.deepEqual(sa.rechnungen, [da.entwurf, da.fertig].sort());
  assert.deepEqual(sa.kunden, [da.kunde]);
  assert.deepEqual(sa.archiv, [da.fertig]);
  assert.deepEqual(sb.rechnungen, [db.entwurf, db.fertig].sort());
  assert.deepEqual(sb.kunden, [db.kunde]);
  assert.deepEqual(sb.archiv, [db.fertig]);

  // Fremde Rechnung und fremder Kunde direkt: nicht gefunden
  assert.equal((await b.anfrage('GET', `/api/rechnungen/${da.entwurf}`)).statusCode, 404);
  assert.equal((await b.anfrage('DELETE', `/api/kunden/${da.kunde}`)).statusCode, 404);
  assert.equal((await b.anfrage('GET', `/api/archiv/${da.fertig}/dateien/json`)).statusCode, 404);
});

dbTest('Person mit zwei Firmen wechselt und sieht nur die aktive', async () => {
  const a = await neuePerson({ firmaName: 'A GmbH' });
  const b = await neuePerson({ firmaName: 'B GmbH' });
  const db = await datenAnlegen(b);
  const da = await datenAnlegen(a);
  await aufnehmen(b.companyId, a.userId, 'member');

  // Ohne Wahl: eigene Firma zuerst
  let ich = (await a.anfrage('GET', '/api/konto/ich')).json();
  assert.equal(ich.company.id, a.companyId);
  assert.equal(ich.company.role, 'owner');
  assert.deepEqual(ich.firmen.map((f) => [f.id, f.role]), [[a.companyId, 'owner'], [b.companyId, 'member']]);
  assert.deepEqual(ich.rechte, { schreiben: true, teamVerwalten: true, exportieren: true });

  const r = await a.anfrage('PUT', '/api/firmen/aktiv', { companyId: b.companyId });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().konto.company.id, b.companyId);
  assert.deepEqual(r.json().konto.rechte, { schreiben: true, teamVerwalten: false, exportieren: true });

  ich = (await a.anfrage('GET', '/api/konto/ich')).json();
  assert.equal(ich.company.id, b.companyId);
  assert.equal(ich.company.role, 'member');
  const s = await sicht(a);
  assert.deepEqual(s.rechnungen, [db.entwurf, db.fertig].sort());
  assert.deepEqual(s.kunden, [db.kunde]);
  assert.deepEqual(s.archiv, [db.fertig]);
  assert.ok(!s.rechnungen.includes(da.entwurf));

  const liste = (await a.anfrage('GET', '/api/firmen')).json();
  assert.equal(liste.aktiv, b.companyId);
  assert.equal(liste.eigene, 1);
  assert.equal(liste.maxFirmen, PRO_MAX_FIRMEN);
  assert.equal(liste.firmen.length, 2);

  // Zurück zur eigenen Firma
  assert.equal((await a.anfrage('PUT', '/api/firmen/aktiv', { companyId: a.companyId })).statusCode, 200);
  assert.deepEqual((await sicht(a)).kunden, [da.kunde]);
});

dbTest('PUT /api/firmen/aktiv: fremde oder unbekannte Firma 404, ungültig 400', async () => {
  const a = await neuePerson();
  const b = await neuePerson();
  let r = await a.anfrage('PUT', '/api/firmen/aktiv', { companyId: b.companyId });
  assert.equal(r.statusCode, 404);
  assert.equal(r.json().code, 'not_found');
  r = await a.anfrage('PUT', '/api/firmen/aktiv', { companyId: ulid() });
  assert.equal(r.statusCode, 404);
  r = await a.anfrage('PUT', '/api/firmen/aktiv', { companyId: 5 });
  assert.equal(r.statusCode, 400);
  assert.equal((await a.anfrage('GET', '/api/konto/ich')).json().company.id, a.companyId);
  // ohne Anmeldung
  r = await app.inject({ method: 'GET', url: '/api/firmen' });
  assert.equal(r.statusCode, 401);
});

dbTest('Sitzungen sind getrennt: Wechsel gilt nur für die eigene Sitzung', async () => {
  const a = await neuePerson();
  const b = await neuePerson();
  await aufnehmen(b.companyId, a.userId, 'member');
  const zweite = await erstelleSitzung(pool, a.userId);
  await a.anfrage('PUT', '/api/firmen/aktiv', { companyId: b.companyId });
  const r = await app.inject({ method: 'GET', url: '/api/konto/ich', headers: { cookie: `${COOKIE}=${zweite}` } });
  assert.equal(r.json().company.id, a.companyId);
});

// ---------- Steuerberater ----------

dbTest('accountant: GET erlaubt, schreiben 403 read_only, Ausnahmen bleiben offen', async () => {
  const inhaber = await neuePerson({ firmaName: 'Mandant GmbH' });
  const d = await datenAnlegen(inhaber);
  const sb = await neuePerson({ ohneFirma: true });
  await aufnehmen(inhaber.companyId, sb.userId, 'accountant');

  const ich = (await sb.anfrage('GET', '/api/konto/ich')).json();
  assert.equal(ich.company.id, inhaber.companyId);
  assert.equal(ich.company.role, 'accountant');
  assert.deepEqual(ich.rechte, { schreiben: false, teamVerwalten: false, exportieren: true });

  // Lesen geht
  const s = await sicht(sb);
  assert.deepEqual(s.kunden, [d.kunde]);
  assert.equal((await sb.anfrage('GET', `/api/rechnungen/${d.entwurf}`)).statusCode, 200);
  assert.equal((await sb.anfrage('GET', '/api/archiv/rechnungen.csv')).statusCode, 200);

  // Schreiben nicht
  const inv = rechnung({ id: d.entwurf });
  let r = await sb.anfrage('PUT', `/api/rechnungen/${d.entwurf}`, { data: inv, version: 1 });
  assert.equal(r.statusCode, 403);
  assert.equal(r.json().code, 'read_only');
  assert.equal(r.json().error, 'Als Steuerberater kannst du hier nur lesen.');
  r = await sb.anfrage('PUT', `/api/rechnungen/${randomUUID()}`, { data: rechnung() });
  assert.equal(r.statusCode, 403);
  for (const [m, u] of [['DELETE', `/api/rechnungen/${d.entwurf}`], ['DELETE', `/api/kunden/${d.kunde}`], ['PUT', '/api/firma/einstellungen'], ['POST', '/api/archiv/luecken']]) {
    r = await sb.anfrage(m, u, {});
    assert.equal(r.statusCode, 403, `${m} ${u}`);
    assert.equal(r.json().code, 'read_only', `${m} ${u}`);
  }
  // Entwurf ist unverändert da
  assert.equal((await inhaber.anfrage('GET', `/api/rechnungen/${d.entwurf}`)).statusCode, 200);

  // Ausnahmen: Firma wechseln (hier fremde Firma, also 404 statt 403) und Abmelden
  r = await sb.anfrage('PUT', '/api/firmen/aktiv', { companyId: ulid() });
  assert.equal(r.statusCode, 404);
  r = await sb.anfrage('PUT', '/api/firmen/aktiv', { companyId: inhaber.companyId });
  assert.equal(r.statusCode, 200);
  r = await sb.anfrage('POST', '/api/konto/abmelden', {});
  assert.equal(r.statusCode, 200);
  assert.equal((await sb.anfrage('GET', '/api/konto/ich')).statusCode, 401);
});

dbTest('Rolle zählt je aktiver Firma: in der eigenen Firma darf der Steuerberater schreiben', async () => {
  const inhaber = await neuePerson();
  const sb = await neuePerson({ firmaName: 'Kanzlei' });
  await aufnehmen(inhaber.companyId, sb.userId, 'accountant');
  assert.equal((await sb.anfrage('GET', '/api/konto/ich')).json().company.id, sb.companyId); // Inhaber zuerst
  const k = { id: randomUUID(), name: 'Eigener Kunde', country: 'DE' };
  assert.equal((await sb.anfrage('PUT', `/api/kunden/${k.id}`, { data: k })).statusCode, 200);
  await sb.anfrage('PUT', '/api/firmen/aktiv', { companyId: inhaber.companyId });
  const r = await sb.anfrage('PUT', `/api/kunden/${randomUUID()}`, { data: { ...k, id: randomUUID() } });
  assert.equal(r.statusCode, 403);
});

dbTest('accountant ohne eigene Firma legt eine Firma an (Tarif free, nicht den des Mandanten)', async () => {
  const inhaber = await neuePerson({ firmaName: 'Mandant Pro GmbH' });
  await pool.query("UPDATE companies SET plan = 'pro' WHERE id = ?", [inhaber.companyId]);
  const sb = await neuePerson({ ohneFirma: true });
  await aufnehmen(inhaber.companyId, sb.userId, 'accountant');
  const r = await sb.anfrage('POST', '/api/firmen', { name: 'Kanzlei Beispiel' });
  assert.equal(r.statusCode, 201, r.body);
  assert.equal(r.json().firma.role, 'owner');
  assert.equal(r.json().firma.plan, 'free');
  assert.equal(r.json().konto.company.id, r.json().firma.id);
  const [[c]] = await pool.query('SELECT plan FROM companies WHERE id = ?', [r.json().firma.id]);
  assert.equal(c.plan, 'free');
});

dbTest('member legt Firma an: Tarif free, Inhaber erbt den Tarif der aktiven Firma', async () => {
  const inhaber = await neuePerson({ firmaName: 'Pro GmbH' });
  await pool.query("UPDATE companies SET plan = 'pro' WHERE id = ?", [inhaber.companyId]);
  const ma = await neuePerson({ ohneFirma: true });
  await aufnehmen(inhaber.companyId, ma.userId, 'member');
  let r = await ma.anfrage('POST', '/api/firmen', { name: 'Eigene Firma' });
  assert.equal(r.statusCode, 201, r.body);
  assert.equal(r.json().firma.plan, 'free');
  r = await inhaber.anfrage('POST', '/api/firmen', { name: 'Zweite Pro GmbH' });
  assert.equal(r.statusCode, 201, r.body);
  assert.equal(r.json().firma.plan, 'pro');
});

// ---------- Entfernen ----------

dbTest('entfernte Mitgliedschaft: kein Zugriff mehr, Rückfall auf andere Firma', async () => {
  const a = await neuePerson({ firmaName: 'A GmbH' });
  const b = await neuePerson({ firmaName: 'B GmbH' });
  const db = await datenAnlegen(b);
  await aufnehmen(b.companyId, a.userId, 'member');
  await a.anfrage('PUT', '/api/firmen/aktiv', { companyId: b.companyId });
  assert.deepEqual((await sicht(a)).kunden, [db.kunde]);

  await pool.query('DELETE FROM company_members WHERE company_id = ? AND user_id = ?', [b.companyId, a.userId]);

  const ich = (await a.anfrage('GET', '/api/konto/ich')).json();
  assert.equal(ich.company.id, a.companyId);
  assert.deepEqual(ich.firmen.map((f) => f.id), [a.companyId]);
  const s = await sicht(a);
  assert.ok(!s.kunden.includes(db.kunde));
  assert.ok(!s.rechnungen.includes(db.entwurf));
  assert.ok(!s.archiv.includes(db.fertig));
  assert.equal((await a.anfrage('GET', `/api/rechnungen/${db.entwurf}`)).statusCode, 404);
  // Die Wahl ist in der Sitzung vergessen
  const [[z]] = await pool.query('SELECT active_company_id FROM sessions WHERE user_id = ?', [a.userId]);
  assert.equal(z.active_company_id, null);
  // Zurückwechseln geht nicht mehr
  assert.equal((await a.anfrage('PUT', '/api/firmen/aktiv', { companyId: b.companyId })).statusCode, 404);
});

dbTest('entfernte Mitgliedschaft ohne andere Firma: 403 no_company', async () => {
  const b = await neuePerson();
  const d = await datenAnlegen(b);
  const m = await neuePerson({ ohneFirma: true });
  await aufnehmen(b.companyId, m.userId, 'member');
  assert.deepEqual((await sicht(m)).kunden, [d.kunde]);

  await pool.query('DELETE FROM company_members WHERE company_id = ? AND user_id = ?', [b.companyId, m.userId]);
  for (const url of ['/api/rechnungen', '/api/kunden', '/api/archiv', `/api/rechnungen/${d.entwurf}`]) {
    const r = await m.anfrage('GET', url);
    assert.equal(r.statusCode, 403, url);
    assert.equal(r.json().code, 'no_company', url);
  }
  const ich = (await m.anfrage('GET', '/api/konto/ich')).json();
  assert.equal(ich.company, null);
  assert.deepEqual(ich.firmen, []);
  assert.deepEqual(ich.rechte, { schreiben: false, teamVerwalten: false, exportieren: false });
  const liste = (await m.anfrage('GET', '/api/firmen')).json();
  assert.deepEqual(liste, { aktiv: null, firmen: [], eigene: 0, maxFirmen: PRO_MAX_FIRMEN });
});

dbTest('entferneAktiveFirma nimmt die Firma aus allen Sitzungen der Person', async () => {
  const a = await neuePerson();
  const b = await neuePerson();
  await aufnehmen(b.companyId, a.userId, 'member');
  await a.anfrage('PUT', '/api/firmen/aktiv', { companyId: b.companyId });
  assert.equal(await entferneAktiveFirma(pool, a.userId, b.companyId), 1);
  assert.equal((await a.anfrage('GET', '/api/konto/ich')).json().company.id, a.companyId);
});

// ---------- Firmen anlegen ----------

dbTest('POST /api/firmen: neue Firma wird aktiv, Grenze 3 eigene Firmen', async () => {
  const a = await neuePerson({ firmaName: 'Erste', plan: 'pro' });
  const b = await neuePerson();
  await aufnehmen(b.companyId, a.userId, 'member'); // fremde Firma zählt nicht mit

  let r = await a.anfrage('POST', '/api/firmen', { name: '  Zweite   GmbH ' });
  assert.equal(r.statusCode, 201, r.body);
  const zweite = r.json().firma;
  assert.equal(zweite.name, 'Zweite GmbH');
  assert.equal(zweite.plan, 'pro');
  assert.equal(zweite.role, 'owner');
  assert.equal(r.json().konto.company.id, zweite.id);
  let ich = (await a.anfrage('GET', '/api/konto/ich')).json();
  assert.equal(ich.company.id, zweite.id);
  // Neue Firma ist leer
  assert.deepEqual(await sicht(a), { rechnungen: [], kunden: [], archiv: [] });

  r = await a.anfrage('POST', '/api/firmen', { name: 'Dritte' });
  assert.equal(r.statusCode, 201);
  r = await a.anfrage('POST', '/api/firmen', { name: 'Vierte' });
  assert.equal(r.statusCode, 409);
  assert.equal(r.json().code, 'limit_reached');

  const liste = (await a.anfrage('GET', '/api/firmen')).json();
  assert.equal(liste.eigene, 3);
  assert.equal(liste.firmen.length, 4);
  const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM company_members WHERE user_id = ? AND role = 'owner'", [a.userId]);
  assert.equal(Number(n), 3);
  const [prot] = await pool.query("SELECT company_id FROM audit_log WHERE user_id = ? AND action = 'firma.angelegt'", [a.userId]);
  assert.equal(prot.length, 2);
  ich = (await a.anfrage('GET', '/api/konto/ich')).json();
  assert.equal(ich.firmen.length, 4);
});

dbTest('POST /api/firmen: ungültiger Name 400, Tarif wird geprüft ab der zweiten Firma', async () => {
  const a = await neuePerson({ plan: 'free' });
  for (const body of [{}, { name: '' }, { name: '   ' }, { name: 'x'.repeat(201) }, { name: 5 }]) {
    const r = await a.anfrage('POST', '/api/firmen', body);
    assert.equal(r.statusCode, 400, JSON.stringify(body));
    assert.equal(r.json().code, 'invalid_request');
  }
  const vorher = process.env.TARIFE_DURCHSETZEN;
  process.env.TARIFE_DURCHSETZEN = '1';
  try {
    const r = await a.anfrage('POST', '/api/firmen', { name: 'Zweite' });
    assert.equal(r.statusCode, 402);
    assert.equal(r.json().code, 'plan_required');
    // Ohne eigene Firma (z. B. nur Mitglied) ist die erste eigene Firma frei und startet die Testphase (Phase H)
    const m = await neuePerson({ ohneFirma: true });
    await aufnehmen(a.companyId, m.userId, 'member');
    const r2 = await m.anfrage('POST', '/api/firmen', { name: 'Meine erste' });
    assert.equal(r2.statusCode, 201, r2.body);
    assert.equal(r2.json().firma.plan, 'plus');
    const [[u]] = await pool.query('SELECT trial_ends_at FROM users WHERE id = ?', [m.userId]);
    assert.ok(u.trial_ends_at instanceof Date);
  } finally {
    if (vorher === undefined) delete process.env.TARIFE_DURCHSETZEN; else process.env.TARIFE_DURCHSETZEN = vorher;
  }
});

dbTest('POST /api/firmen gleichzeitig: Grenze hält', async () => {
  const a = await neuePerson();
  const antworten = await Promise.all(Array.from({ length: 5 }, (_, i) => a.anfrage('POST', '/api/firmen', { name: `Parallel ${i}` })));
  const codes = antworten.map((r) => r.statusCode).sort();
  assert.deepEqual(codes, [201, 201, 409, 409, 409]);
});

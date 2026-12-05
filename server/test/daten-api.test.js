// Integrationstests der Cloud-Daten-API gegen eine echte MySQL/MariaDB.
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
// Unabhängig vom Konto-Plugin: ein eigener onRequest-Hook setzt request.konto
// aus dem Test-Header x-test-firma (nur in diesen Tests).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
let app;
const konten = new Map(); // companyId → request.konto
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
  await app.register(datenPlugin, { pool });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  if (firmen.length) {
    const f = firmen;
    await archivAufraeumen(pool, f);
    await pool.query('DELETE FROM customers WHERE company_id IN (?)', [f]);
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

/** Legt Nutzer + Firma direkt per SQL an und gibt eine Anfrage-Hilfe zurück. */
async function neueFirma(plan = 'free', { verifiziert = true } = {}) {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `daten-${userId.toLowerCase()}@example.test`, verifiziert ? new Date() : null, 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan) VALUES (?, ?, ?, ?)', [companyId, userId, 'Testfirma', plan]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  nutzer.push(userId);
  firmen.push(companyId);
  konten.set(companyId, {
    user: { id: userId, email: 'x@example.test', locale: 'de', emailVerified: verifiziert },
    company: { id: companyId, name: 'Testfirma', plan, role: 'owner' },
  });
  const anfrage = (method, url, payload) => app.inject({ method, url, payload, headers: { 'x-test-firma': companyId } });
  return { userId, companyId, anfrage };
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

dbTest('ohne Anmeldung 401, unbestätigt 403', async () => {
  const r = await app.inject({ method: 'GET', url: '/api/rechnungen' });
  assert.equal(r.statusCode, 401);
  assert.equal(r.json().code, 'auth_required');
  const f = await neueFirma('free', { verifiziert: false });
  const u = await f.anfrage('GET', '/api/nutzung');
  assert.equal(u.statusCode, 403);
});

dbTest('Rechnung anlegen, lesen, auflisten mit Spalten', async () => {
  const f = await neueFirma();
  const inv = rechnung();
  const r = await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: inv });
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json(), { clientId: inv.id, version: 1, status: 'entwurf' });

  const g = await f.anfrage('GET', `/api/rechnungen/${inv.id}`);
  assert.equal(g.statusCode, 200);
  assert.deepEqual(g.json().data, inv);
  assert.equal(g.json().version, 1);

  const l = (await f.anfrage('GET', '/api/rechnungen')).json().rechnungen;
  assert.equal(l.length, 1);
  assert.equal(l[0].clientId, inv.id);
  assert.equal(l[0].totalGrossCents, 23800);
  assert.equal(l[0].issueDate, '2026-12-01');
  assert.equal(l[0].customerName, 'Muster GmbH');
  assert.equal(l[0].source, 'app');
  assert.equal(l[0].finalizedAt, null);

  // Nochmal ohne version anlegen: Konflikt
  const doppelt = await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: inv });
  assert.equal(doppelt.statusCode, 409);
  assert.equal(doppelt.json().code, 'conflict');
  assert.equal(doppelt.json().aktuell.version, 1);
});

dbTest('Eingaben werden geprüft', async () => {
  const f = await neueFirma();
  const inv = rechnung();
  const falscheId = await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: { ...inv, id: 'andere' } });
  assert.equal(falscheId.statusCode, 400);
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: [] })).statusCode, 400);
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: { ...inv, status: 'bezahlt' } })).statusCode, 400);
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: inv, version: 'x' })).statusCode, 400);
  assert.equal((await f.anfrage('PUT', '/api/rechnungen/b%C3%B6se', { data: inv })).json().code, 'invalid_id');
  // Zu groß (über 1 MB)
  const gross = await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: { ...inv, notiz: 'x'.repeat(1_100_000) } });
  assert.equal(gross.statusCode, 413);
  // Kaputte Positionen: speichern geht, Betrag bleibt leer
  const kaputt = rechnung({ items: [{ quantity: 'abc', unitPrice: '1', taxType: 'S19' }] });
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${kaputt.id}`, { data: kaputt })).statusCode, 200);
  const l = (await f.anfrage('GET', '/api/rechnungen')).json().rechnungen;
  assert.equal(l.find((x) => x.clientId === kaputt.id).totalGrossCents, null);
});

dbTest('Entwurf am Handy, weiter am PC: optimistische Sperre', async () => {
  const f = await neueFirma();
  const inv = rechnung();
  // Gerät A (Handy) legt an
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: inv })).json().version, 1);
  // Gerät B (PC) liest, ändert und speichert
  const b = (await f.anfrage('GET', `/api/rechnungen/${inv.id}`)).json();
  const geaendert = { ...b.data, items: [...b.data.items, { description: 'Fahrt', quantity: '1', unitPrice: '50,00', taxType: 'S19' }] };
  const rb = await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: geaendert, version: b.version });
  assert.equal(rb.statusCode, 200);
  assert.equal(rb.json().version, 2);
  // Gerät A speichert mit alter Version: Konflikt mit aktuellem Stand
  const ra = await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: { ...inv, number: 'RE-HANDY' }, version: 1 });
  assert.equal(ra.statusCode, 409);
  assert.equal(ra.json().code, 'conflict');
  assert.equal(ra.json().aktuell.version, 2);
  assert.equal(ra.json().aktuell.data.items.length, 2);
  // Mit aktueller Version klappt es
  const ra2 = await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: { ...ra.json().aktuell.data, number: 'RE-HANDY' }, version: 2 });
  assert.equal(ra2.json().version, 3);
  const liste = (await f.anfrage('GET', '/api/rechnungen')).json().rechnungen;
  assert.equal(liste[0].number, 'RE-HANDY');
  assert.equal(liste[0].totalGrossCents, 23800 + 5950);
});

dbTest('fremde Firmen sehen und ändern nichts', async () => {
  const a = await neueFirma();
  const b = await neueFirma();
  const inv = rechnung();
  await a.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: inv });
  const kunde = { id: randomUUID(), name: 'Geheim AG', country: 'DE' };
  await a.anfrage('PUT', `/api/kunden/${kunde.id}`, { data: kunde });

  assert.equal((await b.anfrage('GET', '/api/rechnungen')).json().rechnungen.length, 0);
  assert.equal((await b.anfrage('GET', '/api/kunden')).json().kunden.length, 0);
  assert.equal((await b.anfrage('GET', `/api/rechnungen/${inv.id}`)).statusCode, 404);
  assert.equal((await b.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: inv, version: 1 })).statusCode, 404);
  assert.equal((await b.anfrage('DELETE', `/api/rechnungen/${inv.id}`)).statusCode, 404);
  assert.equal((await b.anfrage('DELETE', `/api/kunden/${kunde.id}`)).statusCode, 404);
  // Dieselbe Client-ID darf es in Firma B getrennt geben
  assert.equal((await b.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: inv })).statusCode, 200);
  const ga = (await a.anfrage('GET', `/api/rechnungen/${inv.id}`)).json();
  assert.equal(ga.version, 1);
});

dbTest('abgeschlossene Rechnung ist gesperrt, Entwurf löschbar, Protokoll ohne Inhalte', async () => {
  const f = await neueFirma();
  const inv = rechnung();
  await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: inv });
  const fertig = await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: abschliessen(inv), version: 1 });
  assert.equal(fertig.statusCode, 200, fertig.body);
  assert.deepEqual(fertig.json(), { clientId: inv.id, version: 2, status: 'erstellt' });
  const l = (await f.anfrage('GET', '/api/rechnungen')).json().rechnungen;
  assert.ok(l[0].finalizedAt);

  const aendern = await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: abschliessen(inv), version: 2 });
  assert.equal(aendern.statusCode, 409);
  assert.equal(aendern.json().code, 'locked');
  assert.equal((await f.anfrage('DELETE', `/api/rechnungen/${inv.id}`)).json().code, 'locked');

  const entwurf = rechnung();
  await f.anfrage('PUT', `/api/rechnungen/${entwurf.id}`, { data: entwurf });
  const del = await f.anfrage('DELETE', `/api/rechnungen/${entwurf.id}`);
  assert.equal(del.statusCode, 200);
  assert.equal((await f.anfrage('GET', `/api/rechnungen/${entwurf.id}`)).statusCode, 404);
  assert.equal((await f.anfrage('DELETE', `/api/rechnungen/${entwurf.id}`)).statusCode, 404);
  const [[geloescht]] = await pool.query('SELECT deleted_at FROM invoices WHERE company_id = ? AND client_id = ?', [f.companyId, entwurf.id]);
  assert.ok(geloescht.deleted_at instanceof Date); // weich gelöscht

  const [prot] = await pool.query('SELECT action, details FROM audit_log WHERE company_id = ? ORDER BY id', [f.companyId]);
  assert.deepEqual(prot.map((p) => p.action), ['rechnung.erstellt', 'rechnung.geloescht']);
  const text = JSON.stringify(prot);
  assert.ok(!text.includes('Muster GmbH') && !text.includes('Beratung'));
});

/** Belegt den Monatszähler per SQL vor: n abgeschlossene App-Rechnungen, jetzt abgeschlossen. */
async function zaehlerVorbelegen(companyId, n) {
  const jetzt = new Date();
  const zeilen = Array.from({ length: n }, () => [ulid(), companyId, randomUUID(), 'erstellt', '{}', 'app', jetzt]);
  await pool.query('INSERT INTO invoices (id, company_id, client_id, status, data, source, finalized_at) VALUES ?', [zeilen]);
}

dbTest('Free-Grenze: 3 abschließen ok, 4. gibt 402; Import zählt nicht; Plus 200 mit plan_limit', async () => {
  const f = await neueFirma('free');
  // Importierte, abgeschlossene Rechnung in diesem Monat: zählt nicht
  await pool.query(
    `INSERT INTO invoices (id, company_id, client_id, status, data, source, finalized_at) VALUES (?, ?, ?, 'erstellt', '{}', 'import', ?)`,
    [ulid(), f.companyId, randomUUID(), new Date()]);
  for (let i = 0; i < 3; i++) {
    const inv = abschliessen(rechnung());
    const r = await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: inv }); // direkt als erstellt angelegt
    assert.equal(r.statusCode, 200, r.body);
  }
  const n = (await f.anfrage('GET', '/api/nutzung')).json();
  assert.equal(n.plan, 'free');
  assert.match(n.monat, /^\d{4}-\d{2}$/);
  assert.equal(n.erstellt, 3);
  assert.equal(n.grenze, 3);
  assert.equal(n.verbleibend, 0);

  // 4. als Entwurf: ok, weitere Entwürfe auch
  const vier = rechnung();
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${vier.id}`, { data: vier })).statusCode, 200);
  for (let i = 0; i < 3; i++) {
    const e = rechnung();
    assert.equal((await f.anfrage('PUT', `/api/rechnungen/${e.id}`, { data: e })).statusCode, 200);
  }
  // 4. abschließen: Upgrade-Hinweis auf Plus
  const r = await f.anfrage('PUT', `/api/rechnungen/${vier.id}`, { data: abschliessen(vier), version: 1 });
  assert.equal(r.statusCode, 402);
  const body = r.json();
  assert.equal(body.code, 'free_limit');
  assert.equal(body.plan, 'free');
  assert.equal(body.grenze, 3);
  assert.equal(body.erstellt, 3);
  assert.equal(body.upgradeUrl, '/konto/abo.html?plan=plus');
  assert.match(body.error, /Mit Saldwell Plus geht mehr\.$/);
  assert.doesNotMatch(body.error, /[–—]/);
  // Entwurf bleibt unverändert
  const g = (await f.anfrage('GET', `/api/rechnungen/${vier.id}`)).json();
  assert.equal(g.status, 'entwurf');
  assert.equal(g.version, 1);

  // Plus: Grenze 200
  await pool.query("UPDATE companies SET plan = 'plus' WHERE id = ?", [f.companyId]);
  const plus = await f.anfrage('PUT', `/api/rechnungen/${vier.id}`, { data: abschliessen(vier), version: 1 });
  assert.equal(plus.statusCode, 200, plus.body);
  const np = (await f.anfrage('GET', '/api/nutzung')).json();
  assert.deepEqual([np.plan, np.erstellt, np.grenze, np.verbleibend], ['plus', 4, 200, 196]);

  // Zähler auf 200 vorbelegen: nächster Abschluss gibt plan_limit mit Hinweis auf Pro
  await zaehlerVorbelegen(f.companyId, 196);
  const fuenf = abschliessen(rechnung());
  const rp = await f.anfrage('PUT', `/api/rechnungen/${fuenf.id}`, { data: fuenf });
  assert.equal(rp.statusCode, 402);
  const bp = rp.json();
  assert.equal(bp.code, 'plan_limit');
  assert.deepEqual([bp.plan, bp.grenze, bp.erstellt], ['plus', 200, 200]);
  assert.match(bp.error, /Mit Saldwell Pro geht mehr\.$/);
  assert.doesNotMatch(bp.error, /[–—]/);
  assert.equal((await f.anfrage('GET', `/api/rechnungen/${fuenf.id}`)).statusCode, 404); // nichts angelegt
  const np2 = (await f.anfrage('GET', '/api/nutzung')).json();
  assert.deepEqual([np2.erstellt, np2.grenze, np2.verbleibend], [200, 200, 0]);

  // Pro: Grenze 800, Hinweis auf Kontakt statt Upgrade
  await pool.query("UPDATE companies SET plan = 'pro' WHERE id = ?", [f.companyId]);
  const npro = (await f.anfrage('GET', '/api/nutzung')).json();
  assert.deepEqual([npro.plan, npro.grenze, npro.verbleibend], ['pro', 800, 600]);
  await zaehlerVorbelegen(f.companyId, 600);
  const sechs = abschliessen(rechnung());
  const rpro = await f.anfrage('PUT', `/api/rechnungen/${sechs.id}`, { data: sechs });
  assert.equal(rpro.statusCode, 402);
  assert.equal(rpro.json().code, 'plan_limit');
  assert.equal(rpro.json().grenze, 800);
  assert.match(rpro.json().error, /kontakt@saldwell\.com/);
});

dbTest('Free-Grenze: abgeschlossene Rechnung aus dem Vormonat zählt nicht', async () => {
  const f = await neueFirma('free');
  for (let i = 0; i < 3; i++) {
    await pool.query(
      `INSERT INTO invoices (id, company_id, client_id, status, data, source, finalized_at) VALUES (?, ?, ?, 'erstellt', '{}', 'app', ?)`,
      [ulid(), f.companyId, randomUUID(), new Date(Date.now() - 40 * 86_400_000)]);
  }
  assert.equal((await f.anfrage('GET', '/api/nutzung')).json().erstellt, 0);
  const inv = abschliessen(rechnung());
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: inv })).statusCode, 200);
});

dbTest('Free-Grenze: drei gleichzeitige Abschlüsse bei Stand 2 ergeben genau einen Erfolg', async () => {
  const f = await neueFirma('free');
  for (let i = 0; i < 2; i++) {
    const inv = abschliessen(rechnung());
    assert.equal((await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: inv })).statusCode, 200);
  }
  const entwuerfe = [rechnung(), rechnung(), rechnung()];
  for (const e of entwuerfe) await f.anfrage('PUT', `/api/rechnungen/${e.id}`, { data: e });
  const ergebnisse = await Promise.all(entwuerfe.map((e) =>
    f.anfrage('PUT', `/api/rechnungen/${e.id}`, { data: abschliessen(e), version: 1 })));
  const codes = ergebnisse.map((r) => r.statusCode).sort();
  assert.deepEqual(codes, [200, 402, 402]);
  assert.equal((await f.anfrage('GET', '/api/nutzung')).json().erstellt, 3);
});

dbTest('Plus-Grenze: gleichzeitige neue Abschlüsse bei Stand 198 überlaufen die Grenze nicht', async () => {
  const f = await neueFirma('plus');
  await zaehlerVorbelegen(f.companyId, 198);
  const neue = Array.from({ length: 5 }, () => abschliessen(rechnung()));
  const ergebnisse = await Promise.all(neue.map((inv) => f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: inv })));
  const codes = ergebnisse.map((r) => r.statusCode).sort();
  assert.deepEqual(codes, [200, 200, 402, 402, 402]);
  for (const r of ergebnisse.filter((x) => x.statusCode === 402)) assert.equal(r.json().code, 'plan_limit');
  assert.equal((await f.anfrage('GET', '/api/nutzung')).json().erstellt, 200);
});

dbTest('Einstellungen: lesen, speichern mit Version, Konflikt', async () => {
  const f = await neueFirma();
  const g = (await f.anfrage('GET', '/api/firma')).json();
  assert.deepEqual(g, { name: 'Testfirma', plan: 'free', settings: null, settingsVersion: 0 });
  const settings = { company: { name: 'Meine Firma', iban: 'DE02120300000000202051' }, kleinunternehmer: true, logo: 'data:image/png;base64,' + 'A'.repeat(1_500_000) };
  const p = await f.anfrage('PUT', '/api/firma/einstellungen', { settings, version: 0 });
  assert.equal(p.statusCode, 200, p.body);
  assert.deepEqual(p.json(), { settingsVersion: 1 });
  const alt = await f.anfrage('PUT', '/api/firma/einstellungen', { settings: { x: 1 }, version: 0 });
  assert.equal(alt.statusCode, 409);
  assert.equal(alt.json().code, 'conflict');
  assert.equal(alt.json().aktuell.version, 1);
  assert.equal(alt.json().aktuell.settings.company.name, 'Meine Firma');
  assert.equal((await f.anfrage('PUT', '/api/firma/einstellungen', { settings: [], version: 1 })).statusCode, 400);
  assert.equal((await f.anfrage('PUT', '/api/firma/einstellungen', { settings })).statusCode, 400);
  const g2 = (await f.anfrage('GET', '/api/firma')).json();
  assert.equal(g2.settingsVersion, 1);
  assert.equal(g2.settings.logo.length, settings.logo.length);
  // Kleinunternehmer aus den Firmen-Einstellungen wirkt auf den Entwurfsbetrag
  const inv = rechnung();
  await f.anfrage('PUT', `/api/rechnungen/${inv.id}`, { data: inv });
  const l = (await f.anfrage('GET', '/api/rechnungen')).json().rechnungen;
  assert.equal(l[0].totalGrossCents, 20000);
  const [prot] = await pool.query("SELECT details FROM audit_log WHERE company_id = ? AND action = 'firma.einstellungen'", [f.companyId]);
  assert.equal(prot.length, 1);
  assert.ok(!JSON.stringify(prot).includes('DE02'));
});

dbTest('Kunden: anlegen, ändern mit Version, Konflikt, löschen', async () => {
  const f = await neueFirma();
  const k = { id: randomUUID(), name: 'Anna Beispiel', street: 'Weg 2', zip: '20095', city: 'Hamburg', country: 'DE', email: 'anna@example.test', vatId: '', reference: '', isPublic: false };
  const a = await f.anfrage('PUT', `/api/kunden/${k.id}`, { data: k });
  assert.equal(a.statusCode, 200, a.body);
  assert.deepEqual(a.json(), { clientId: k.id, version: 1 });
  assert.equal((await f.anfrage('PUT', `/api/kunden/${k.id}`, { data: k })).statusCode, 409);
  const b = await f.anfrage('PUT', `/api/kunden/${k.id}`, { data: { ...k, city: 'Bremen' }, version: 1 });
  assert.equal(b.json().version, 2);
  const c = await f.anfrage('PUT', `/api/kunden/${k.id}`, { data: { ...k, city: 'Kiel' }, version: 1 });
  assert.equal(c.statusCode, 409);
  assert.equal(c.json().aktuell.data.city, 'Bremen');
  assert.equal((await f.anfrage('PUT', `/api/kunden/${k.id}`, { data: { ...k, id: 'x' } })).statusCode, 400);
  const liste = (await f.anfrage('GET', '/api/kunden')).json().kunden;
  assert.equal(liste.length, 1);
  assert.equal(liste[0].data.city, 'Bremen');
  assert.equal(liste[0].version, 2);
  const [[zeile]] = await pool.query('SELECT name, email FROM customers WHERE company_id = ?', [f.companyId]);
  assert.deepEqual({ ...zeile }, { name: 'Anna Beispiel', email: 'anna@example.test' });
  assert.equal((await f.anfrage('DELETE', `/api/kunden/${k.id}`)).statusCode, 200);
  assert.equal((await f.anfrage('GET', '/api/kunden')).json().kunden.length, 0);
  assert.equal((await f.anfrage('DELETE', `/api/kunden/${k.id}`)).statusCode, 404);
});

dbTest('Vorprüfung vor dem Abschluss: Nummer frei oder belegt, Grenze, ungültige ID', async () => {
  const f = await neueFirma('free');
  const erste = rechnung();
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${erste.id}`, { data: abschliessen(erste) })).statusCode, 200);
  const zweite = rechnung();
  const frei = await f.anfrage('POST', '/api/rechnungen/vorpruefung', { id: zweite.id, nummer: zweite.number });
  assert.equal(frei.statusCode, 200, frei.body);
  assert.equal(frei.json().nummerFrei, true);
  assert.equal(frei.json().grenzeOk, true);
  assert.equal(frei.json().erstellt, 1);
  const belegt = await f.anfrage('POST', '/api/rechnungen/vorpruefung', { id: zweite.id, nummer: erste.number });
  assert.equal(belegt.json().nummerFrei, false);
  assert.equal(typeof belegt.json().vorschlag, 'string');
  // Die eigene, schon abgeschlossene Nummer gilt für dieselbe Rechnung als frei
  const selbst = await f.anfrage('POST', '/api/rechnungen/vorpruefung', { id: erste.id, nummer: erste.number });
  assert.equal(selbst.json().nummerFrei, true);
  assert.equal((await f.anfrage('POST', '/api/rechnungen/vorpruefung', { id: 'b öse', nummer: 'x' })).json().code, 'invalid_id');
});

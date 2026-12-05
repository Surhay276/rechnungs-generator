// rechnungSpeichern (server/daten/rechnung-speichern.js) direkt gegen MySQL/MariaDB:
// gleiche Regeln wie PUT /api/rechnungen. Nur mit DB_HOST und DB_NAME mit "test".
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { inTransaktion } from '../daten/repo.js';
import { rechnungSpeichern, nummerVorschlag } from '../daten/rechnung-speichern.js';
import { buildApp } from '../app.js';
import { datenPlugin } from '../daten/index.js';
import { archivAufraeumen } from './archiv-aufraeumen.js';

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
  app.addHook('onRequest', async (request) => { request.konto = konten.get(request.headers['x-test-firma']) ?? null; });
  await app.register(datenPlugin, { pool });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  if (firmen.length) {
    await archivAufraeumen(pool, firmen);
    await pool.query('DELETE FROM audit_log WHERE company_id IN (?)', [firmen]);
    await pool.query('DELETE FROM company_members WHERE company_id IN (?)', [firmen]);
    await pool.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
  }
  if (nutzer.length) await pool.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => { if (SKIP) { t.skip(SKIP); return; } await fn(t); });
}

async function neueFirma(plan = 'free') {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `rs-${userId.toLowerCase()}@example.test`, new Date(), 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan, settings) VALUES (?, ?, ?, ?, ?)',
    [companyId, userId, 'Testfirma', plan, JSON.stringify({ numberFormat: { pattern: 'RE-{JJJJ}-{NR}', digits: 4 } })]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  nutzer.push(userId);
  firmen.push(companyId);
  konten.set(companyId, {
    user: { id: userId, email: 'x@example.test', locale: 'de', emailVerified: true },
    company: { id: companyId, name: 'Testfirma', plan, role: 'owner' },
  });
  return { userId, companyId };
}

const rechnung = (over = {}) => {
  const id = over.id ?? randomUUID();
  return {
    id, number: `RE-${id.slice(0, 6)}`, kind: 'invoice', status: 'entwurf', date: '2026-12-01', currency: 'EUR',
    customer: { name: 'Muster GmbH', city: 'Berlin', country: 'DE' },
    items: [{ description: 'Beratung', quantity: '2', unitPrice: '100,00', unit: 'HUR', taxType: 'S19' }],
    ...over,
  };
};
const abschliessen = (inv) => ({ ...inv, status: 'erstellt', lockedAt: 1, snapshot: { company: { name: 'Testfirma' }, kleinunternehmer: false, design: null } });
const speichern = (p) => inTransaktion(pool, (conn) => rechnungSpeichern(conn, p));
const fehlerCode = async (versprechen) => { try { await versprechen; } catch (err) { return { status: err.statusCode, code: err.code, message: err.message }; } return null; };

dbTest('anlegen, ändern, Konflikt, abschließen, gesperrt', async () => {
  const { companyId, userId } = await neueFirma();
  const inv = rechnung();
  const a = await speichern({ companyId, userId, clientId: inv.id, data: inv });
  assert.equal(a.clientId, inv.id);
  assert.equal(a.version, 1);
  assert.equal(a.status, 'entwurf');
  assert.match(a.id, /^[0-9A-Z]{26}$/);
  assert.deepEqual(await fehlerCode(speichern({ companyId, clientId: inv.id, data: inv })), {
    status: 409, code: 'conflict', message: 'Diese Daten wurden inzwischen auf einem anderen Gerät geändert. Lade den aktuellen Stand und versuche es noch einmal.',
  });
  assert.equal((await fehlerCode(speichern({ companyId, clientId: inv.id, data: inv, version: 7 }))).code, 'conflict');
  assert.equal((await fehlerCode(speichern({ companyId, clientId: 'gibtsnicht', data: { ...inv, id: 'gibtsnicht' }, version: 1 }))).status, 404);
  const b = await speichern({ companyId, userId, clientId: inv.id, data: abschliessen(inv), version: 1 });
  assert.deepEqual({ ...b, id: undefined }, { clientId: inv.id, version: 2, status: 'erstellt', id: undefined });
  assert.equal(b.id, a.id);
  const [[z]] = await pool.query('SELECT final_number, content_sha256, source FROM invoices WHERE id = ?', [a.id]);
  assert.equal(z.final_number, inv.number);
  assert.match(z.content_sha256, /^[0-9a-f]{64}$/);
  assert.equal((await fehlerCode(speichern({ companyId, clientId: inv.id, data: inv, version: 2 }))).code, 'locked');
  // Eingaben
  assert.equal((await fehlerCode(speichern({ companyId, clientId: 'x', data: inv }))).code, 'invalid_data');
  assert.equal((await fehlerCode(speichern({ companyId, clientId: inv.id, data: { ...inv, status: 'bezahlt' } }))).code, 'invalid_data');
});

dbTest('Free-Grenze: gleiche Antwort wie die Route', async () => {
  const { companyId } = await neueFirma('free');
  for (let i = 0; i < 3; i++) {
    const inv = rechnung();
    await speichern({ companyId, clientId: inv.id, data: abschliessen(inv) });
  }
  const viert = rechnung();
  const f = await fehlerCode(speichern({ companyId, clientId: viert.id, data: abschliessen(viert) }));
  assert.equal(f.status, 402);
  assert.equal(f.code, 'free_limit');
  const route = await app.inject({ method: 'PUT', url: `/api/rechnungen/${viert.id}`, payload: { data: abschliessen(viert) }, headers: { 'x-test-firma': companyId } });
  assert.equal(route.statusCode, 402);
  assert.equal(route.json().code, 'free_limit');
  assert.equal(route.json().error, f.message);
  assert.equal(route.json().grenze, 3);
  // Route antwortet weiterhin ohne id
  const e = rechnung();
  const r = await app.inject({ method: 'PUT', url: `/api/rechnungen/${e.id}`, payload: { data: e }, headers: { 'x-test-firma': companyId } });
  assert.deepEqual(r.json(), { clientId: e.id, version: 1, status: 'entwurf' });
});

dbTest('Nummernvorschlag: an Entwürfen und festgeschriebenen Nummern vorbei', async () => {
  const { companyId } = await neueFirma('plus');
  const format = { pattern: 'RE-{JJJJ}-{NR}', digits: 4 };
  const vorschlag = () => nummerVorschlag(pool, { companyId, numberFormat: format, isoDatum: '2026-12-04' });
  assert.equal(await vorschlag(), 'RE-2026-0001');
  const a = rechnung({ number: 'RE-2026-0001' });
  await speichern({ companyId, clientId: a.id, data: abschliessen(a) });
  assert.equal(await vorschlag(), 'RE-2026-0002');
  const b = rechnung({ number: 're-2026-0005' });
  await speichern({ companyId, clientId: b.id, data: b });
  assert.equal(await vorschlag(), 'RE-2026-0006');
  assert.equal(await nummerVorschlag(pool, { companyId, numberFormat: format, isoDatum: '2027-01-02' }), 'RE-2027-0001');
});

const stornoZu = (ziel, over = {}) => rechnung({
  number: `ST-${ziel.number}`, kind: 'storno', reference: { number: ziel.number, date: ziel.date }, ...over,
});

dbTest('Storno: zählt nicht zur Monatsgrenze, Free kann an der Grenze noch stornieren', async () => {
  const { companyId } = await neueFirma('free');
  const fertig = [];
  for (let i = 0; i < 3; i++) {
    const inv = rechnung();
    await speichern({ companyId, clientId: inv.id, data: abschliessen(inv) });
    fertig.push(inv);
  }
  const st = stornoZu(fertig[0]);
  const r = await speichern({ companyId, clientId: st.id, data: abschliessen(st) });
  assert.equal(r.status, 'erstellt');
  // Grenze gilt weiter für normale Rechnungen
  const viert = rechnung();
  assert.equal((await fehlerCode(speichern({ companyId, clientId: viert.id, data: abschliessen(viert) }))).code, 'free_limit');
});

dbTest('Storno: Bezug muss abgeschlossene Rechnung derselben Firma sein, nur einmal', async () => {
  const { companyId } = await neueFirma('plus');
  const andere = await neueFirma('plus');
  const fertig = rechnung();
  await speichern({ companyId, clientId: fertig.id, data: abschliessen(fertig) });
  const entwurf = rechnung();
  await speichern({ companyId, clientId: entwurf.id, data: entwurf });
  const fremd = rechnung();
  await speichern({ companyId: andere.companyId, clientId: fremd.id, data: abschliessen(fremd) });

  const ohne = rechnung({ kind: 'storno' });
  const f0 = await fehlerCode(speichern({ companyId, clientId: ohne.id, data: abschliessen(ohne) }));
  assert.deepEqual([f0.status, f0.code], [409, 'storno_reference_missing']);
  for (const ziel of [entwurf, fremd, rechnung({ number: 'RE-GIBTSNICHT' })]) {
    const st = stornoZu(ziel);
    const f = await fehlerCode(speichern({ companyId, clientId: st.id, data: abschliessen(st) }));
    assert.deepEqual([f.status, f.code], [409, 'storno_reference_missing'], ziel.number);
    assert.match(f.message, /nur abgeschlossene Rechnungen stornieren/);
  }
  // Storno-Entwurf ist erlaubt, Abschluss auch
  const st = stornoZu(fertig);
  await speichern({ companyId, clientId: st.id, data: st });
  await speichern({ companyId, clientId: st.id, data: abschliessen(st), version: 1 });
  // Zweites Storno derselben Rechnung: als Entwurf ok, Abschluss 409
  const nochmal = stornoZu(fertig, { number: `ST2-${fertig.number}` });
  await speichern({ companyId, clientId: nochmal.id, data: nochmal });
  const f2 = await fehlerCode(speichern({ companyId, clientId: nochmal.id, data: abschliessen(nochmal), version: 1 }));
  assert.deepEqual([f2.status, f2.code], [409, 'already_cancelled']);
  assert.match(f2.message, /schon storniert/);
  // Storno eines Stornos geht nicht
  const stSt = stornoZu(st);
  assert.equal((await fehlerCode(speichern({ companyId, clientId: stSt.id, data: abschliessen(stSt) }))).code, 'storno_reference_missing');
  // Route: gleiche Antwort
  const route = await app.inject({ method: 'PUT', url: `/api/rechnungen/${nochmal.id}`, payload: { data: abschliessen(nochmal), version: 1 }, headers: { 'x-test-firma': companyId } });
  assert.equal(route.statusCode, 409);
  assert.equal(route.json().code, 'already_cancelled');
});

dbTest('Meldungen: verständlich in Du-Form, Codes unverändert', async () => {
  const { companyId } = await neueFirma();
  const inv = rechnung();
  const weg = await fehlerCode(speichern({ companyId, clientId: inv.id, data: inv, version: 1 }));
  assert.equal(weg.code, 'not_found');
  assert.match(weg.message, /^Diese Rechnung gibt es nicht mehr\./);
  const status = await fehlerCode(speichern({ companyId, clientId: inv.id, data: { ...inv, status: 'bezahlt' } }));
  assert.equal(status.code, 'invalid_data');
  assert.doesNotMatch(status.message, /"entwurf"|"erstellt"/);
  assert.match(status.message, /Speichere sie als Entwurf oder schließe sie ab/);
  const keineFirma = await fehlerCode(speichern({ companyId: ulid(), clientId: inv.id, data: inv }));
  assert.equal(keineFirma.code, 'not_found');
  assert.match(keineFirma.message, /Deine Firma/);
});

// DATEV-Export über die Routen gegen eine echte MySQL/MariaDB (Teil 3 von Phase G).
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
// Rechnungen werden wie im Editor über rechnungSpeichern angelegt und abgeschlossen (mit Festschreibung).
// request.konto setzt ein eigener onRequest-Hook aus dem Test-Header x-test-firma (und x-test-rolle).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { inTransaktion } from '../daten/repo.js';
import { rechnungSpeichern } from '../daten/rechnung-speichern.js';
import { archivAufraeumen } from './archiv-aufraeumen.js';
import { datevPlugin } from '../datev/index.js';
import { cp1252Lesen } from '../datev/format.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;
const PYTHON = spawnSync('python3', ['-c', 'import zipfile'], { stdio: 'ignore' }).status === 0;

let pool;
let app;
const JETZT = new Date('2026-12-04T10:00:00Z');
const konten = new Map();
const firmen = [];
const nutzer = [];

// Zahlungen über inTransaktion eintragen: andere DB-Testdateien laufen parallel und räumen
// invoice_payments auf. Ein direktes INSERT kann dabei in einen Deadlock laufen (Lückensperren);
// inTransaktion nutzt READ COMMITTED und versucht es bei Deadlock erneut, wie der App-Code.
const zahlungEintragen = (sql, werte) => inTransaktion(pool, (conn) => conn.query(sql, werte));

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 6 });
  app = await buildApp({ logger: false, konto: false });
  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);
  app.addHook('onRequest', async (request) => {
    const k = konten.get(request.headers['x-test-firma']);
    const rolle = request.headers['x-test-rolle'];
    request.konto = k ? { ...k, company: { ...k.company, role: rolle ?? k.company.role } } : null;
  });
  await app.register(datevPlugin, { pool, uhr: () => JETZT });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  if (firmen.length) {
    await pool.query('DELETE FROM invoice_payments WHERE company_id IN (?)', [firmen]);
    await pool.query('DELETE FROM datev_exports WHERE company_id IN (?)', [firmen]);
    await archivAufraeumen(pool, firmen);
    for (const t of ['customers', 'audit_log', 'company_members']) await pool.query(`DELETE FROM ${t} WHERE company_id IN (?)`, [firmen]);
    await pool.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
  }
  if (nutzer.length) await pool.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => { if (SKIP) { t.skip(SKIP); return; } await fn(t); });
}

async function neueFirma({ plan = 'pro', proSettings = null } = {}) {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `datev-${userId.toLowerCase()}@example.test`, new Date(), 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan, settings, pro_settings) VALUES (?, ?, ?, ?, ?, ?)',
    [companyId, userId, 'Bäckerei Groß GmbH', plan, JSON.stringify({ company: { name: 'Bäckerei Groß GmbH' } }),
      proSettings ? JSON.stringify(proSettings) : null]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  nutzer.push(userId);
  firmen.push(companyId);
  konten.set(companyId, {
    user: { id: userId, email: `datev-${userId.toLowerCase()}@example.test`, locale: 'de', emailVerified: true },
    company: { id: companyId, name: 'Bäckerei Groß GmbH', plan, role: 'owner' },
  });
  const anfrage = (method, url, payload, rolle) => app.inject({
    method, url, payload, headers: { 'x-test-firma': companyId, ...(rolle ? { 'x-test-rolle': rolle } : {}) },
  });

  /** Rechnung wie im Editor: als Entwurf speichern, dann abschließen (Festschreibung). */
  async function rechnung(over = {}) {
    const id = randomUUID();
    const inv = {
      id, number: `RE-${id.slice(0, 8)}`, kind: 'invoice', status: 'entwurf', date: '2026-11-06', currency: 'EUR', paymentDays: 14,
      customer: { name: 'Müller & Söhne', street: 'Lindenstraße 5', zip: '50667', city: 'Köln', country: 'DE' },
      items: [{ description: 'Beratung', quantity: '1', unitPrice: '100,00', unit: 'HUR', taxType: 'S19' }],
      ...over,
    };
    await inTransaktion(pool, (conn) => rechnungSpeichern(conn, { companyId, userId, clientId: id, data: inv }));
    const fertig = { ...inv, status: 'erstellt', lockedAt: 1, snapshot: { company: { name: 'Bäckerei Groß GmbH' }, kleinunternehmer: false, design: null } };
    const r = await inTransaktion(pool, (conn) => rechnungSpeichern(conn, { companyId, userId, clientId: id, data: fertig, version: 1 }));
    return { ...r, nummer: inv.number, data: fertig };
  }
  return { userId, companyId, anfrage, rechnung };
}

const EINSTELLUNGEN = { beraternummer: 1234567, mandantennummer: 4711, kontenrahmen: 'SKR03' };

/** CSV-Zeile (DATEV) in Felder zerlegen. */
function felder(zeile) {
  const out = [];
  const re = /("(?:[^"]|"")*"|[^;]*)(;|$)/g;
  let m;
  while ((m = re.exec(zeile)) !== null) {
    const f = m[1];
    out.push(f.startsWith('"') ? f.slice(1, -1).replace(/""/g, '"') : f);
    if (m[2] === '') break;
  }
  return out;
}

/** ZIP mit python3 entpacken (unabhängige Implementierung) und Dateien als Buffer liefern. */
function entpacken(zip) {
  const ordner = mkdtempSync(join(tmpdir(), 'saldwell-datev-'));
  try {
    writeFileSync(join(ordner, 'a.zip'), zip);
    const json = execFileSync('python3', ['-I', '-c',
      'import sys, zipfile, json, base64\nz = zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\n'
      + 'print(json.dumps({n: base64.b64encode(z.read(n)).decode() for n in z.namelist()}))', join(ordner, 'a.zip')]);
    return Object.fromEntries(Object.entries(JSON.parse(json)).map(([n, b]) => [n, Buffer.from(b, 'base64')]));
  } finally {
    rmSync(ordner, { recursive: true, force: true });
  }
}

// ---------- Zugriff ----------

dbTest('ohne Anmeldung 401, Tarif Free mit Durchsetzung 402', async () => {
  const r = await app.inject({ method: 'GET', url: '/api/datev/einstellungen' });
  assert.equal(r.statusCode, 401);
  const f = await neueFirma({ plan: 'free' });
  const vorher = process.env.TARIFE_DURCHSETZEN;
  process.env.TARIFE_DURCHSETZEN = '1';
  try {
    const a = await f.anfrage('GET', '/api/datev/exporte');
    assert.equal(a.statusCode, 402);
    assert.equal(a.json().code, 'plan_required');
  } finally {
    if (vorher === undefined) delete process.env.TARIFE_DURCHSETZEN; else process.env.TARIFE_DURCHSETZEN = vorher;
  }
});

// ---------- Einstellungen ----------

dbTest('Einstellungen: Vorgaben, speichern nur unter $.datev, Steuerberater nur lesen', async () => {
  const f = await neueFirma({ proSettings: { mahnungen: { aktiv: true, stufen: [1, 2, 3] } } });
  const leer = await f.anfrage('GET', '/api/datev/einstellungen');
  assert.equal(leer.statusCode, 200);
  const l = leer.json();
  assert.equal(l.vollstaendig, false);
  assert.equal(l.einstellungen.kontenrahmen, 'SKR03');
  assert.equal(l.einstellungen.erloeskonten.s19, 8400);
  assert.equal(l.einstellungen.debitoren, 'sammel');
  assert.equal(l.vorgaben.SKR04.erloeskonten.s19, 4400);
  assert.equal(l.steuerfaelle.length, 11);
  assert.equal('debitorZuordnung' in l.einstellungen, false);

  const ab = await f.anfrage('PUT', '/api/datev/einstellungen', { ...EINSTELLUNGEN, erloeskonten: { s7: 8301 } }, 'accountant');
  assert.equal(ab.statusCode, 403);
  assert.equal(ab.json().code, 'read_only');

  const falsch = await f.anfrage('PUT', '/api/datev/einstellungen', { beraternummer: 12 }, 'member');
  assert.equal(falsch.statusCode, 400);
  assert.equal(falsch.json().code, 'invalid_data');

  const ok = await f.anfrage('PUT', '/api/datev/einstellungen', { ...EINSTELLUNGEN, erloeskonten: { s7: 8301 } }, 'member');
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json().vollstaendig, true);
  assert.equal(ok.json().einstellungen.erloeskonten.s7, 8301);
  const [[z]] = await pool.query('SELECT pro_settings FROM companies WHERE id = ?', [f.companyId]);
  const pro = typeof z.pro_settings === 'string' ? JSON.parse(z.pro_settings) : z.pro_settings;
  assert.deepEqual(pro.mahnungen, { aktiv: true, stufen: [1, 2, 3] }); // anderer Schlüssel unberührt
  assert.equal(pro.datev.beraternummer, 1234567);
  const [log] = await pool.query("SELECT action FROM audit_log WHERE company_id = ? AND action = 'datev.einstellungen'", [f.companyId]);
  assert.equal(log.length, 1);
});

dbTest('Export ohne Berater- und Mandantennummer: 422 datev_settings_missing', async () => {
  const f = await neueFirma();
  await f.rechnung();
  const r = await f.anfrage('GET', '/api/datev/export?von=2026-11-01&bis=2026-11-30');
  assert.equal(r.statusCode, 422);
  assert.equal(r.json().code, 'datev_settings_missing');
  const v = await f.anfrage('GET', '/api/datev/vorschau?von=2026-11-01&bis=2026-11-30');
  assert.equal(v.statusCode, 200);
  assert.equal(v.json().warnungen[0].code, 'einstellungen_fehlen');
  assert.equal(v.json().anzahl, 1);
});

// ---------- Export ----------

dbTest('Export als ZIP: echte abgeschlossene Rechnungen, Sammeldebitor, Protokoll', async () => {
  const f = await neueFirma({ proSettings: { datev: EINSTELLUNGEN } });
  const a = await f.rechnung({ items: [
    { description: 'Brot', quantity: '10', unitPrice: '3,50', unit: 'H87', taxType: 'S7' },
    { description: 'Beratung', quantity: '2', unitPrice: '100,00', unit: 'HUR', taxType: 'S19' },
  ] });
  const b = await f.rechnung({ date: '2026-11-20', customer: { name: 'Société Générale', country: 'FR', vatId: 'FR12345678901' },
    items: [{ description: 'Leistung', quantity: '1', unitPrice: '500,00', unit: 'C62', taxType: 'AE' }] });
  const storno = await f.rechnung({ date: '2026-11-25', kind: 'storno', reference: { number: a.nummer, date: '2026-11-06' }, paymentDays: 0,
    items: [{ description: 'Beratung', quantity: '2', unitPrice: '100,00', unit: 'HUR', taxType: 'S19' }] });
  await f.rechnung({ date: '2026-10-31' }); // außerhalb
  // Entwurf zählt nicht
  const entwurf = randomUUID();
  await inTransaktion(pool, (conn) => rechnungSpeichern(conn, { companyId: f.companyId, clientId: entwurf, data: { id: entwurf, number: 'E-1', status: 'entwurf', date: '2026-11-10', customer: { name: 'X' }, items: [] } }));

  const v = await f.anfrage('GET', '/api/datev/vorschau?von=2026-11-01&bis=2026-11-30', undefined, 'accountant');
  assert.equal(v.statusCode, 200);
  assert.deepEqual(v.json().summen, { netto: 3500 + 20000 + 50000 - 20000, steuer: 245 + 3800 - 3800, brutto: 3745 + 23800 + 50000 - 23800 });
  assert.equal(v.json().anzahl, 3);

  const r = await f.anfrage('GET', '/api/datev/export?von=2026-11-01&bis=2026-11-30', undefined, 'accountant');
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.headers['content-type'], 'application/zip');
  assert.match(r.headers['content-disposition'], /DATEV_Export_20261101_20261130\.zip/);
  assert.equal(r.headers['x-datev-anzahl'], '3');
  const zip = r.rawPayload;
  if (PYTHON) {
    const dateien = entpacken(zip);
    assert.deepEqual(Object.keys(dateien).sort(), ['EXTF_Buchungsstapel_20261101_20261130.csv', 'EXTF_Debitoren_Kreditoren_20261101_20261130.csv']);
    const zeilen = cp1252Lesen(dateien['EXTF_Buchungsstapel_20261101_20261130.csv']).split('\r\n').filter(Boolean);
    const kopf = felder(zeilen[0]);
    assert.equal(kopf.length, 31);
    assert.deepEqual(kopf.slice(0, 5), ['EXTF', '700', '21', 'Buchungsstapel', '13']);
    assert.deepEqual([kopf[10], kopf[11], kopf[12], kopf[13], kopf[14], kopf[15]], ['1234567', '4711', '20260101', '4', '20261101', '20261130']);
    const daten = zeilen.slice(2).map(felder);
    for (const d of daten) assert.equal(d.length, 125);
    const kurz = daten.map((d) => [d[0], d[1], d[6], d[7], d[9], d[10]]);
    assert.deepEqual(kurz, [
      ['238,00', 'S', '10000', '8400', '0611', a.nummer],
      ['37,45', 'S', '10000', '8300', '0611', a.nummer],
      ['500,00', 'S', '10000', '8336', '2011', b.nummer],
      ['238,00', 'H', '10000', '8400', '2511', storno.nummer],
    ]);
    assert.equal(daten[0][13], `${a.nummer} Müller & Söhne`);
    assert.equal(daten[2][39], 'FR12345678901');
    const deb = cp1252Lesen(dateien['EXTF_Debitoren_Kreditoren_20261101_20261130.csv']).split('\r\n').filter(Boolean).map(felder);
    assert.deepEqual(deb[0].slice(0, 5), ['EXTF', '700', '16', 'Debitoren/Kreditoren', '5']);
    assert.equal(deb.length, 3);
    assert.equal(deb[2].length, 254);
    assert.equal(deb[2][0], '10000');
  }

  const [exporte] = await pool.query('SELECT * FROM datev_exports WHERE company_id = ?', [f.companyId]);
  assert.equal(exporte.length, 1);
  assert.equal(exporte[0].invoice_count, 3);
  assert.equal(exporte[0].file_sha256, createHash('sha256').update(zip).digest('hex'));
  assert.equal(exporte[0].created_by, f.userId);
  const [log] = await pool.query("SELECT details FROM audit_log WHERE company_id = ? AND action = 'datev.export'", [f.companyId]);
  assert.equal(log.length, 1);

  const liste = await f.anfrage('GET', '/api/datev/exporte', undefined, 'accountant');
  assert.equal(liste.statusCode, 200);
  const e = liste.json().exporte;
  assert.equal(e.length, 1);
  assert.deepEqual({ ...e[0], id: undefined, erstelltVon: undefined }, {
    id: undefined, von: '2026-11-01', bis: '2026-11-30', anzahl: 3, sha256: exporte[0].file_sha256, erstelltAm: '2026-12-04T10:00:00.000Z', erstelltVon: undefined,
  });
  assert.equal(e[0].erstelltVon.id, f.userId);
});

dbTest('Debitor je Kunde: fortlaufend ab 10000, stabil über mehrere Exporte, Zahlungen Bank an Debitor', async () => {
  const f = await neueFirma({ proSettings: { datev: { ...EINSTELLUNGEN, kontenrahmen: 'SKR04', debitoren: 'kunde', zahlungen: true } } });
  const kundeA = { id: 'kunde-a', name: 'Anna Ärger', street: 'Weg 1', zip: '12345', city: 'Ort', country: 'DE', email: 'anna@example.test' };
  const kundeB = { name: 'Bernd Bauer', country: 'DE' };
  const r1 = await f.rechnung({ date: '2026-11-02', customer: kundeA });
  await f.rechnung({ date: '2026-11-03', customer: kundeB });
  await zahlungEintragen('INSERT INTO invoice_payments (id, company_id, invoice_id, amount_cents, paid_on, created_by) VALUES (?, ?, ?, ?, ?, ?)',
    [ulid(), f.companyId, r1.id, 11900, '2026-11-15', f.userId]);

  const erst = await f.anfrage('GET', '/api/datev/export?von=2026-11-01&bis=2026-11-30&art=buchungen');
  assert.equal(erst.statusCode, 200, erst.body);
  assert.equal(erst.headers['content-type'], 'text/csv; charset=windows-1252');
  assert.match(erst.headers['content-disposition'], /EXTF_Buchungsstapel_20261101_20261130\.csv/);
  const z1 = cp1252Lesen(erst.rawPayload).split('\r\n').filter(Boolean).slice(2).map(felder);
  assert.deepEqual(z1.map((d) => [d[0], d[1], d[6], d[7]]), [
    ['119,00', 'S', '10000', '4400'],
    ['119,00', 'S', '10001', '4400'],
    ['119,00', 'S', '1800', '10000'], // Zahlung: Bank an Debitor
  ]);

  // neuer Kunde vorne im Dezember: alte Nummern bleiben
  await f.rechnung({ date: '2026-12-01', customer: { name: 'Carla Christ', country: 'DE' } });
  await f.rechnung({ date: '2026-12-02', customer: { ...kundeA, name: 'Anna Ärger (neu)' } });
  await f.rechnung({ date: '2026-12-03', customer: { name: ' bernd  bauer ', country: 'DE' } });
  const zweit = await f.anfrage('GET', '/api/datev/export?von=2026-12-01&bis=2026-12-31&art=debitoren');
  assert.equal(zweit.statusCode, 200, zweit.body);
  const deb = cp1252Lesen(zweit.rawPayload).split('\r\n').filter(Boolean).slice(2).map(felder);
  assert.deepEqual(deb.map((d) => [d[0], d[5]]), [['10000', 'Anna Ärger (neu)'], ['10001', 'bernd bauer'], ['10002', 'Carla Christ']]);
  assert.equal(deb[0][32], 'anna@example.test');

  const einst = await f.anfrage('GET', '/api/datev/einstellungen');
  assert.equal(einst.json().debitorenVergeben, 3);
  const sperre = await f.anfrage('PUT', '/api/datev/einstellungen', { debitorStart: 20000 });
  assert.equal(sperre.statusCode, 409);
});

dbTest('Zeitraum: ungültig 400, über das Wirtschaftsjahr 422, leer 422, falsche Art 400', async () => {
  const f = await neueFirma({ proSettings: { datev: EINSTELLUNGEN } });
  const code = async (url) => { const r = await f.anfrage('GET', url); return [r.statusCode, r.json().code]; };
  assert.deepEqual(await code('/api/datev/export?von=2026-13-01&bis=2026-12-31'), [400, 'invalid_period']);
  assert.deepEqual(await code('/api/datev/export?von=2026-12-01&bis=2027-01-31'), [422, 'datev_period_fiscal_year']);
  assert.deepEqual(await code('/api/datev/export?von=2026-01-01&bis=2026-01-31'), [422, 'datev_empty']);
  assert.deepEqual(await code('/api/datev/export?von=2026-01-01&bis=2026-01-31&art=pdf'), [400, 'invalid_type']);
  assert.deepEqual(await code('/api/datev/vorschau?von=x&bis=y'), [400, 'invalid_period']);
});

dbTest('Fremdwährung ohne Kurs: Warnung in der Vorschau, Rechnung fehlt im Export', async () => {
  const f = await neueFirma({ proSettings: { datev: EINSTELLUNGEN } });
  await f.rechnung({ currency: 'USD', fxRate: '' });
  const mit = await f.rechnung({ currency: 'USD', fxRate: '0,9' });
  const v = (await f.anfrage('GET', '/api/datev/vorschau?von=2026-11-01&bis=2026-11-30')).json();
  assert.equal(v.anzahl, 1);
  assert.deepEqual(v.summen, { netto: 9000, steuer: 1710, brutto: 10710 });
  assert.ok(v.warnungen.some((w) => w.code === 'fremdwaehrung_ohne_kurs'));
  const r = await f.anfrage('GET', '/api/datev/export?von=2026-11-01&bis=2026-11-30&art=buchungen');
  const daten = cp1252Lesen(r.rawPayload).split('\r\n').filter(Boolean).slice(2).map(felder);
  assert.deepEqual(daten.map((d) => [d[0], d[10]]), [['107,10', mit.nummer]]);
});

// Beispieldatei für die Doku: SALDWELL_DATEV_BEISPIEL=<Pfad> schreibt das ZIP dorthin
dbTest('Beispiel-Export (optional als Datei)', async () => {
  const ziel = env.SALDWELL_DATEV_BEISPIEL;
  const f = await neueFirma({ proSettings: { datev: { ...EINSTELLUNGEN, debitoren: 'kunde', zahlungen: true } } });
  const a = await f.rechnung({ date: '2026-11-03', number: 'RE-2026-0101', customer: { name: 'Café Süß & Söhne', street: 'Königsallee 7', zip: '40212', city: 'Düsseldorf', country: 'DE', email: 'kontakt@cafe-suess.example' },
    items: [{ description: 'Torten', quantity: '4', unitPrice: '25,00', unit: 'H87', taxType: 'S7' }, { description: 'Lieferung', quantity: '1', unitPrice: '30,00', unit: 'LS', taxType: 'S19' }] });
  await f.rechnung({ date: '2026-11-12', number: 'RE-2026-0102', customer: { name: 'Österreich Handels GmbH', street: 'Ringstraße 1', zip: '1010', city: 'Wien', country: 'AT', vatId: 'ATU12345678' },
    items: [{ description: 'Beratung', quantity: '8', unitPrice: '95,00', unit: 'HUR', taxType: 'AE' }] });
  await f.rechnung({ date: '2026-11-20', number: 'ST-2026-0001', kind: 'storno', paymentDays: 0, reference: { number: 'RE-2026-0101', date: '2026-11-03' },
    customer: { name: 'Café Süß & Söhne', street: 'Königsallee 7', zip: '40212', city: 'Düsseldorf', country: 'DE' },
    items: [{ description: 'Lieferung', quantity: '1', unitPrice: '30,00', unit: 'LS', taxType: 'S19' }] });
  await zahlungEintragen('INSERT INTO invoice_payments (id, company_id, invoice_id, amount_cents, paid_on, created_by) VALUES (?, ?, ?, ?, ?, ?)',
    [ulid(), f.companyId, a.id, 10700, '2026-11-25', f.userId]);
  const r = await f.anfrage('GET', '/api/datev/export?von=2026-11-01&bis=2026-11-30');
  assert.equal(r.statusCode, 200, r.body);
  if (ziel) writeFileSync(ziel, r.rawPayload);
  if (ziel) assert.deepEqual(readFileSync(ziel), r.rawPayload);
});

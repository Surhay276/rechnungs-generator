// Integrationstests der Archiv-API (server/archiv/index.js) gegen eine echte MySQL/MariaDB.
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
// Unabhängig vom Konto-Plugin: ein eigener onRequest-Hook setzt request.konto
// aus dem Test-Header x-test-firma (nur in diesen Tests).
// Aufräumen mit @saldwell_aufbewahrung_abgelaufen = 1 (Schutz-Trigger, siehe schutz.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { inTransaktion } from '../daten/repo.js';
import { archivPlugin, anhangKopf } from '../archiv/index.js';
import { festschreiben } from '../archiv/festschreiben.js';
import { schutzEinrichten } from '../archiv/schutz.js';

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
const sha = (b) => createHash('sha256').update(b).digest('hex');

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 6 });
  const schutz = await schutzEinrichten(pool, {});
  app = await buildApp({ logger: false, konto: false });
  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);
  app.addHook('onRequest', async (request) => {
    const id = request.headers['x-test-firma'];
    request.konto = (typeof id === 'string' && konten.get(id)) || null;
  });
  await app.register(archivPlugin, { pool, schutz });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  if (firmen.length) {
    const conn = await pool.getConnection();
    try {
      await conn.query('SET @saldwell_aufbewahrung_abgelaufen = 1');
      for (const tabelle of ['invoice_documents', 'archive_log', 'number_gap_notes', 'number_series', 'invoices', 'audit_log', 'company_members']) {
        await conn.query(`DELETE FROM ${tabelle} WHERE company_id IN (?)`, [firmen]);
      }
      await conn.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
      await conn.query('SET @saldwell_aufbewahrung_abgelaufen = NULL');
    } finally {
      conn.destroy(); // nie mit gesetzter Variable zurück in den Pool
    }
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

/** Legt Nutzer + Firma per SQL an und gibt Hilfen für Anfragen und Testdaten zurück. */
async function neueFirma(settings = null) {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `archiv-${userId.toLowerCase()}@example.test`, new Date(), 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan, settings) VALUES (?, ?, ?, ?, ?)',
    [companyId, userId, 'Archivfirma', 'plus', settings ? JSON.stringify(settings) : null]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  nutzer.push(userId);
  firmen.push(companyId);
  konten.set(companyId, {
    user: { id: userId, email: 'x@example.test', locale: 'de', emailVerified: true },
    company: { id: companyId, name: 'Archivfirma', plan: 'plus', role: 'owner' },
  });
  const anfrage = (method, url, { payload, headers = {} } = {}) =>
    app.inject({ method, url, payload, headers: { 'x-test-firma': companyId, ...headers } });

  /** Rechnung per SQL; status 'erstellt' mit fest = true wird über festschreiben() festgeschrieben. */
  async function rechnung({ nummer, datum = '2026-12-01', status = 'erstellt', fest = true } = {}) {
    const id = ulid();
    const clientId = randomUUID();
    const data = {
      id: clientId, number: nummer, kind: 'invoice', status, date: datum, currency: 'EUR',
      customer: { name: 'Müller & Söhne GmbH', country: 'DE' }, items: [{ description: 'Beratung', quantity: '1', unitPrice: '100,00', taxType: 'S19' }],
    };
    await pool.query(
      `INSERT INTO invoices (id, company_id, client_id, number, status, issue_date, customer_name, total_gross_cents, data, finalized_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 11900, ?, ?, ?)`,
      [id, companyId, clientId, nummer, status, datum, data.customer.name, JSON.stringify(data), status === 'erstellt' ? new Date() : null, userId]);
    if (status === 'erstellt' && fest) {
      await inTransaktion(pool, (conn) => festschreiben(conn, { companyId, userId, invoiceId: id, data, settings, jetzt: new Date() }));
    }
    return { id, clientId, data };
  }
  return { userId, companyId, anfrage, rechnung };
}

const pdfBytes = (n = 0) => {
  const alle = Buffer.alloc(256);
  for (let i = 0; i < 256; i++) alle[i] = i; // jedes Byte einmal: Binärdaten bleiben unverändert
  return Buffer.concat([Buffer.from('%PDF-1.7\n%âãÏÓ\n'), alle, Buffer.from(`\n${n}\n%%EOF\n`)]);
};
const xmlBytes = (n = 0) => Buffer.from(`﻿<?xml version="1.0" encoding="UTF-8"?>\n<rsm:CrossIndustryInvoice nr="${n}">Grüße</rsm:CrossIndustryInvoice>\n`, 'utf8');

function hochladen(f, clientId, art, bytes, { pruefsumme = sha(bytes), dateiname, typ } = {}) {
  const headers = { 'content-type': typ ?? (art === 'pdf' ? 'application/pdf' : 'application/xml'), 'x-sha256': pruefsumme };
  if (dateiname) headers['x-dateiname'] = encodeURIComponent(dateiname);
  return f.anfrage('PUT', `/api/archiv/${clientId}/dateien/${art}`, { payload: bytes, headers });
}

test('anhangKopf: ASCII-Ersatz und RFC 5987', () => {
  assert.equal(anhangKopf('Rechnung Müller (1).pdf'),
    "attachment; filename=\"Rechnung Muller (1).pdf\"; filename*=UTF-8''Rechnung%20M%C3%BCller%20%281%29.pdf");
  assert.equal(anhangKopf('a"b\\c.xml'), "attachment; filename=\"a_b_c.xml\"; filename*=UTF-8''a%22b%5Cc.xml");
  assert.match(anhangKopf('€'), /^attachment; filename="_"; filename\*=UTF-8''%E2%82%AC$/);
});

dbTest('ohne Anmeldung 401', async () => {
  for (const url of ['/api/archiv', '/api/archiv/protokoll', '/api/archiv/luecken', '/api/nummern/naechste', '/api/archiv/export.zip', `/api/archiv/${randomUUID()}/dateien/pdf`]) {
    const r = await app.inject({ method: 'GET', url });
    assert.equal(r.statusCode, 401, url);
    assert.equal(r.json().code, 'auth_required');
  }
  const p = await app.inject({ method: 'PUT', url: `/api/archiv/${randomUUID()}/dateien/pdf`, payload: pdfBytes(), headers: { 'content-type': 'application/pdf' } });
  assert.equal(p.statusCode, 401);
});

dbTest('Upload PDF und XML: Prüfsumme, idempotent, kein Ersetzen, nur abgeschlossene', async () => {
  const f = await neueFirma();
  const r = await f.rechnung({ nummer: 'RE-2026-0001' });
  const pdf = pdfBytes(1);

  const falsch = await hochladen(f, r.clientId, 'pdf', pdf, { pruefsumme: sha(Buffer.from('anders')) });
  assert.equal(falsch.statusCode, 400);
  assert.equal(falsch.json().code, 'checksum_mismatch');
  const ohne = await f.anfrage('PUT', `/api/archiv/${r.clientId}/dateien/pdf`, { payload: pdf, headers: { 'content-type': 'application/pdf' } });
  assert.equal(ohne.json().code, 'checksum_missing');

  const ok = await hochladen(f, r.clientId, 'pdf', pdf);
  assert.equal(ok.statusCode, 200, ok.body);
  assert.deepEqual(ok.json(), { ok: true, neu: true, art: 'pdf', sha256: sha(pdf), size: pdf.length, dateiname: 'RE-2026-0001.pdf' });

  const nochmal = await hochladen(f, r.clientId, 'pdf', pdf, { typ: 'application/octet-stream' });
  assert.equal(nochmal.statusCode, 200);
  assert.equal(nochmal.json().neu, false);

  const anders = await hochladen(f, r.clientId, 'pdf', pdfBytes(2));
  assert.equal(anders.statusCode, 409);
  assert.equal(anders.json().code, 'already_archived');
  assert.equal(anders.json().sha256, sha(pdf));
  assert.doesNotMatch(anders.json().error, /[–—]/);

  const xml = xmlBytes(1);
  const x = await hochladen(f, r.clientId, 'xml', xml, { dateiname: 'XRechnung RE-2026-0001 Müller.xml' });
  assert.equal(x.statusCode, 200, x.body);
  assert.equal(x.json().dateiname, 'XRechnung RE-2026-0001 Müller.xml');
  assert.equal((await hochladen(f, r.clientId, 'xml', xml)).json().neu, false);

  // Inhalt passt nicht zur Art, unbekannte Art, falscher Typ
  const r2 = await f.rechnung({ nummer: 'RE-2026-0002' });
  assert.equal((await hochladen(f, r2.clientId, 'pdf', xml)).json().code, 'invalid_file');
  assert.equal((await hochladen(f, r2.clientId, 'xml', pdf)).json().code, 'invalid_file');
  assert.equal((await hochladen(f, r2.clientId, 'docx', pdf, { typ: 'application/octet-stream' })).json().code, 'invalid_kind');
  assert.equal((await hochladen(f, r2.clientId, 'json', pdf, { typ: 'application/octet-stream' })).json().code, 'invalid_kind');
  const json = await f.anfrage('PUT', `/api/archiv/${r2.clientId}/dateien/pdf`, { payload: { a: 1 }, headers: { 'x-sha256': sha('x') } });
  assert.equal(json.statusCode, 415);
  assert.equal((await f.anfrage('PUT', '/api/archiv/b%C3%B6se/dateien/pdf', { payload: pdf, headers: { 'content-type': 'application/pdf' } })).json().code, 'invalid_id');

  // Entwurf: nicht archivierbar
  const e = await f.rechnung({ nummer: 'RE-ENTWURF', status: 'entwurf' });
  const ent = await hochladen(f, e.clientId, 'pdf', pdf);
  assert.equal(ent.statusCode, 409);
  assert.equal(ent.json().code, 'not_finalized');
  // Unbekannte Rechnung
  assert.equal((await hochladen(f, randomUUID(), 'pdf', pdf)).statusCode, 404);
  // Über 10 MB
  const gross = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(10 * 1024 * 1024)]);
  const zuGross = await hochladen(f, r2.clientId, 'pdf', gross);
  assert.equal(zuGross.statusCode, 413);

  const [[n]] = await pool.query("SELECT COUNT(*) AS n FROM invoice_documents WHERE company_id = ? AND kind IN ('pdf','xml')", [f.companyId]);
  assert.equal(Number(n.n), 2);
});

dbTest('Download byte-gleich mit Prüfsumme und Dateinamen', async () => {
  const f = await neueFirma();
  const r = await f.rechnung({ nummer: 'RE-2026-0001' });
  const pdf = pdfBytes(7);
  const xml = xmlBytes(7);
  assert.equal((await hochladen(f, r.clientId, 'pdf', pdf, { dateiname: 'Rechnung Müller.pdf' })).statusCode, 200);
  assert.equal((await hochladen(f, r.clientId, 'xml', xml)).statusCode, 200);

  const d = await f.anfrage('GET', `/api/archiv/${r.clientId}/dateien/pdf`);
  assert.equal(d.statusCode, 200);
  assert.ok(d.rawPayload.equals(pdf), 'PDF byte-gleich');
  assert.equal(sha(d.rawPayload), sha(pdf));
  assert.equal(d.headers['content-type'], 'application/pdf');
  assert.equal(d.headers['x-sha256'], sha(pdf));
  assert.equal(d.headers['content-disposition'], "attachment; filename=\"Rechnung Muller.pdf\"; filename*=UTF-8''Rechnung%20M%C3%BCller.pdf");
  assert.equal(d.headers['cache-control'], 'no-store');

  const dx = await f.anfrage('GET', `/api/archiv/${r.clientId}/dateien/xml`);
  assert.ok(dx.rawPayload.equals(xml), 'XML byte-gleich (mit BOM)');
  assert.match(dx.headers['content-type'], /^application\/xml/);
  assert.match(dx.headers['content-disposition'], /filename="RE-2026-0001\.xml"/);

  // JSON-Original aus der Festschreibung
  const dj = await f.anfrage('GET', `/api/archiv/${r.clientId}/dateien/json`);
  assert.equal(dj.statusCode, 200);
  const [[z]] = await pool.query('SELECT content_sha256 FROM invoices WHERE client_id = ? AND company_id = ?', [r.clientId, f.companyId]);
  assert.equal(sha(dj.rawPayload), z.content_sha256);
  assert.deepEqual(JSON.parse(dj.rawPayload.toString('utf8')), r.data);

  // Noch nicht abgelegt / unbekannte Art
  const r2 = await f.rechnung({ nummer: 'RE-2026-0002' });
  assert.equal((await f.anfrage('GET', `/api/archiv/${r2.clientId}/dateien/pdf`)).statusCode, 404);
  assert.equal((await f.anfrage('GET', `/api/archiv/${r.clientId}/dateien/exe`)).json().code, 'invalid_kind');
});

dbTest('fremde Firma sieht und ändert nichts', async () => {
  const a = await neueFirma();
  const b = await neueFirma();
  const r = await a.rechnung({ nummer: 'RE-2026-0001' });
  const pdf = pdfBytes(3);
  assert.equal((await hochladen(a, r.clientId, 'pdf', pdf)).statusCode, 200);

  assert.equal((await b.anfrage('GET', `/api/archiv/${r.clientId}/dateien/pdf`)).statusCode, 404);
  assert.equal((await b.anfrage('GET', `/api/archiv/${r.clientId}/dateien/json`)).statusCode, 404);
  assert.equal((await hochladen(b, r.clientId, 'xml', xmlBytes())).statusCode, 404);
  assert.deepEqual((await b.anfrage('GET', '/api/archiv')).json(), { rechnungen: [] });
  assert.deepEqual((await b.anfrage('GET', '/api/archiv/protokoll')).json(), { eintraege: [], weiter: null });
  assert.deepEqual((await b.anfrage('GET', '/api/archiv/luecken')).json(), { luecken: [] });
  const [[n]] = await pool.query("SELECT COUNT(*) AS n FROM invoice_documents WHERE company_id = ? AND kind = 'xml'", [a.companyId]);
  assert.equal(Number(n.n), 0);
});

dbTest('Liste: festgeschriebene Rechnungen mit Dokumenten, Entwürfe nicht, alte werden nachgeholt', async () => {
  const f = await neueFirma();
  const r = await f.rechnung({ nummer: 'RE-2026-0001' });
  await f.rechnung({ nummer: 'RE-2026-0099', status: 'entwurf' });
  const alt = await f.rechnung({ nummer: 'RE-2026-0002', fest: false }); // vor Phase E abgeschlossen
  const pdf = pdfBytes(4);
  await hochladen(f, r.clientId, 'pdf', pdf);

  const l = await f.anfrage('GET', '/api/archiv');
  assert.equal(l.statusCode, 200);
  const liste = l.json().rechnungen;
  assert.deepEqual(liste.map((x) => x.number).sort(), ['RE-2026-0001', 'RE-2026-0002']);
  const eins = liste.find((x) => x.clientId === r.clientId);
  assert.equal(eins.issueDate, '2026-12-01');
  assert.equal(eins.customerName, 'Müller & Söhne GmbH');
  assert.equal(eins.totalGrossCents, 11900);
  assert.match(eins.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(eins.dokumente.map((d) => [d.art, d.size, d.sha256.length]), [['json', eins.dokumente[0].size, 64], ['pdf', pdf.length, 64]]);
  assert.equal(eins.dokumente[1].sha256, sha(pdf));
  const nachgeholt = liste.find((x) => x.clientId === alt.clientId);
  assert.match(nachgeholt.sha256, /^[0-9a-f]{64}$/);
  assert.equal(nachgeholt.finalNumber, 'RE-2026-0002');

  const p = await f.anfrage('GET', '/api/archiv/pruefung');
  assert.equal(p.statusCode, 200);
  assert.equal(p.json().ok, true, JSON.stringify(p.json().fehler));
});

dbTest('Protokoll seitenweise', async () => {
  const f = await neueFirma();
  const r = await f.rechnung({ nummer: 'RE-2026-0001' });
  await hochladen(f, r.clientId, 'pdf', pdfBytes(5));
  const p = (await f.anfrage('GET', '/api/archiv/protokoll')).json();
  assert.deepEqual(p.eintraege.map((e) => e.action), ['dokument.abgelegt', 'rechnung.festgeschrieben']);
  assert.equal(p.weiter, null);
  assert.equal(p.eintraege[0].details.art, 'pdf');
  assert.equal(p.eintraege[0].details.sha256, sha(pdfBytes(5)));
  const vor = (await f.anfrage('GET', `/api/archiv/protokoll?vor=${p.eintraege[0].seq}`)).json();
  assert.deepEqual(vor.eintraege.map((e) => e.action), ['rechnung.festgeschrieben']);
  assert.equal((await f.anfrage('GET', '/api/archiv/protokoll?vor=abc')).statusCode, 400);
});

dbTest('Lücken anzeigen und begründen, nächste Nummer', async () => {
  const f = await neueFirma();
  await f.rechnung({ nummer: 'RE-2026-0001' });
  await f.rechnung({ nummer: 'RE-2026-0004' });

  const l = (await f.anfrage('GET', '/api/archiv/luecken')).json().luecken;
  assert.equal(l.length, 1);
  assert.equal(l[0].serie, 'RE-2026-{NR}');
  assert.deepEqual(l[0].fehlend.map((x) => x.nummer), ['RE-2026-0002', 'RE-2026-0003']);

  const ohne = await f.anfrage('POST', '/api/archiv/luecken', { payload: { serie: 'RE-2026-{NR}', seq: 2, grund: '' } });
  assert.equal(ohne.statusCode, 400);
  const b = await f.anfrage('POST', '/api/archiv/luecken', { payload: { serie: 'RE-2026-{NR}', seq: 2, grund: 'Nummer beim Testen übersprungen' } });
  assert.equal(b.statusCode, 200, b.body);
  assert.deepEqual(b.json(), { serie: 'RE-2026-{NR}', seq: 2, grund: 'Nummer beim Testen übersprungen' });
  const doppelt = await f.anfrage('POST', '/api/archiv/luecken', { payload: { serie: 'RE-2026-{NR}', seq: 2, grund: 'nochmal' } });
  assert.equal(doppelt.statusCode, 409);
  const l2 = (await f.anfrage('GET', '/api/archiv/luecken')).json().luecken;
  assert.equal(l2[0].fehlend[0].begruendung.grund, 'Nummer beim Testen übersprungen');
  const prot = (await f.anfrage('GET', '/api/archiv/protokoll')).json().eintraege;
  assert.equal(prot[0].action, 'nummernkreis.begruendet');

  const n = await f.anfrage('GET', '/api/nummern/naechste?datum=2026-12-01');
  assert.equal(n.statusCode, 200, n.body);
  assert.deepEqual(n.json(), { nummer: 'RE-2026-0005', datum: '2026-12-01' });
  assert.equal((await f.anfrage('GET', '/api/nummern/naechste?datum=2027-01-05')).json().nummer, 'RE-2027-0001');
  assert.equal((await f.anfrage('GET', '/api/nummern/naechste?datum=gestern')).statusCode, 400);
  assert.match((await f.anfrage('GET', '/api/nummern/naechste')).json().nummer, /^RE-\d{4}-\d{4}$/);
});

dbTest('nächste Nummer mit eigenem Nummernformat aus den Einstellungen', async () => {
  const f = await neueFirma({ company: { name: 'Eigen GmbH' }, numberFormat: { pattern: 'AR{JJ}{MM}-{NR}', digits: 3 } });
  const n = (await f.anfrage('GET', '/api/nummern/naechste?datum=2026-12-01')).json();
  assert.equal(n.nummer, 'AR2612-001');
});

dbTest('Export, CSV und Verfahrensdokumentation (grob)', async () => {
  const f = await neueFirma({ company: { name: 'Muster Handwerk GmbH', street: 'Hauptstr. 1', zip: '10115', city: 'Berlin', logo: 'data:image/png;base64,AAAA' } });
  const r = await f.rechnung({ nummer: 'RE-2026-0001' });
  await hochladen(f, r.clientId, 'pdf', pdfBytes(6));

  const z = await f.anfrage('GET', '/api/archiv/export.zip?lang=de');
  assert.equal(z.statusCode, 200, z.body);
  assert.equal(z.headers['content-type'], 'application/zip');
  assert.match(z.headers['content-disposition'], /^attachment; filename="[^"]+\.zip"/);
  assert.equal(z.rawPayload.subarray(0, 4).toString('latin1'), 'PK\u0003\u0004');

  const c = await f.anfrage('GET', '/api/archiv/rechnungen.csv');
  assert.equal(c.statusCode, 200);
  assert.match(c.headers['content-type'], /^text\/csv/);
  assert.match(c.headers['content-disposition'], /filename="rechnungen\.csv"/);
  assert.match(c.rawPayload.toString('utf8'), /RE-2026-0001/);

  const p = await f.anfrage('GET', '/api/archiv/protokoll.csv');
  assert.equal(p.statusCode, 200);
  assert.match(p.headers['content-type'], /^text\/csv/);
  assert.match(p.rawPayload.toString('utf8'), /dokument\.abgelegt/);

  for (const lang of ['de', 'en', 'tr', 'xx']) {
    const v = await f.anfrage('GET', `/api/archiv/verfahrensdokumentation?lang=${lang}`);
    assert.equal(v.statusCode, 200, v.body);
    assert.match(v.headers['content-type'], /^text\/html/);
    assert.match(v.headers['content-disposition'], /^attachment; filename="[^"]+\.html"/);
    const html = v.rawPayload.toString('utf8');
    assert.match(html, /Muster Handwerk GmbH/);
    assert.match(html, /Hauptstr\. 1/);
    assert.match(html, /10115 Berlin/);
    assert.doesNotMatch(html, /<script/i);
    assert.doesNotMatch(html, /data:image\/png;base64,AAAA/);
  }
});

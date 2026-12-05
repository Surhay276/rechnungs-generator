// Wiederkehrende Rechnungen gegen MySQL/MariaDB: Routen und Job serienLauf mit fester Uhr.
// Nur mit DB_HOST und DB_NAME mit "test". request.konto kommt aus dem Test-Header x-test-firma.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { datenPlugin } from '../daten/index.js';
import { serienPlugin, serienLauf } from '../serien/index.js';
import { heuteBerlin } from '../archiv/index.js';
import { archivAufraeumen } from './archiv-aufraeumen.js';
import { sampleSettings, sampleInvoice } from '../../shared/samples.mjs';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1') ? 'DB_NAME enthält nicht "test"' : null;

let pool;
let app;
const firmen = [];
const nutzer = [];
const konten = new Map();
const gesendet = [];
const versenden = async (o) => { gesendet.push(o); return { id: 'x', status: 'gesendet' }; };
const stumm = { info() {}, warn() {}, error() {} };

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 6 });
  app = await buildApp({ logger: false, konto: false });
  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);
  app.addHook('onRequest', async (request) => { request.konto = konten.get(request.headers['x-test-firma']) ?? null; });
  await app.register(datenPlugin, { pool });
  await app.register(serienPlugin, { pool, versenden });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  if (firmen.length) {
    await archivAufraeumen(pool, firmen);
    await pool.query('DELETE FROM audit_log WHERE company_id IN (?)', [firmen]);
    await pool.query('DELETE FROM company_assets WHERE company_id IN (?)', [firmen]);
    await pool.query('DELETE FROM company_members WHERE company_id IN (?)', [firmen]);
    await pool.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
  }
  if (nutzer.length) await pool.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => { if (SKIP) { t.skip(SKIP); return; } await fn(t); });
}

async function neueFirma(plan = 'plus') {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `se-${userId.toLowerCase()}@example.test`, new Date(), 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan, settings) VALUES (?, ?, ?, ?, ?)',
    [companyId, userId, 'Testfirma', plan, JSON.stringify(sampleSettings())]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  nutzer.push(userId);
  firmen.push(companyId);
  konten.set(companyId, {
    user: { id: userId, email: 'x@example.test', locale: 'de', emailVerified: true },
    company: { id: companyId, name: 'Testfirma', plan, role: 'owner' },
  });
  const anfrage = (method, url, payload) => app.inject({ method, url, payload, headers: { 'x-test-firma': companyId } });
  return { userId, companyId, anfrage };
}

/** Vorlage: Monatsrechnung Ende November mit Leistungszeitraum November und Platzhaltern. */
const vorlage = () => {
  const v = sampleInvoice('2026-11-30');
  v.id = randomUUID();
  v.serviceFrom = '2026-11-01';
  v.serviceTo = '2026-11-30';
  v.items = [{ description: 'Hosting {monat} {jahr}', details: '', quantity: '1', unit: 'MON', unitPrice: '10,00', taxType: 'S19', discount: null }];
  return v;
};

const uhr = (iso, stunde = 9) => new Date(`${iso}T${String(stunde).padStart(2, '0')}:00:00Z`);

async function rechnungen(companyId) {
  const [z] = await pool.query(
    'SELECT client_id, number, status, issue_date, data FROM invoices WHERE company_id = ? AND deleted_at IS NULL ORDER BY issue_date, number',
    [companyId],
  );
  return z.map((r) => ({ ...r, data: typeof r.data === 'string' ? JSON.parse(r.data) : r.data }));
}

dbTest('Serie aus Rechnung: Monatsrechnung im Lauf, zweiter Lauf nichts, Nachholen, Monatsende', async () => {
  const f = await neueFirma();
  const quelle = vorlage();
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${quelle.id}`, { data: quelle })).statusCode, 200);
  const r = await f.anfrage('POST', '/api/serien', {
    vonRechnung: quelle.id, name: 'Hosting Bäckerei', intervall: 'monat', naechstesDatum: '2027-01-31', modus: 'entwurf',
  });
  assert.equal(r.statusCode, 200, r.body);
  const s = r.json();
  assert.deepEqual(Object.keys(s).sort(), ['aktiv', 'anzahl', 'customerName', 'data', 'empfaenger', 'endDatum', 'id', 'intervall',
    'laeufe', 'lastRunAt', 'letzterFehler', 'modus', 'naechstesDatum', 'name', 'runCount', 'version'].sort());
  assert.equal(s.customerName, 'Beispiel Bäckerei GmbH');
  assert.equal(s.anzahl, 1);
  assert.equal(s.aktiv, true);
  assert.equal(s.data.id, undefined);
  assert.equal(s.data._serie, undefined);

  // Vor dem Termin: nichts
  await serienLauf(pool, { jetzt: uhr('2027-01-30'), log: stumm, nurFirmen: firmen });
  assert.equal((await rechnungen(f.companyId)).length, 1);

  // Am Termin: genau eine Rechnung (22:30 UTC am 30.01. ist in Berlin schon der 31.01.)
  const e1 = await serienLauf(pool, { jetzt: new Date('2027-01-30T23:30:00Z'), log: stumm, nurFirmen: firmen });
  assert.ok(e1.erstellt >= 1);
  let alle = (await rechnungen(f.companyId)).filter((x) => x.client_id !== quelle.id);
  assert.equal(alle.length, 1);
  assert.equal(alle[0].issue_date, '2027-01-31');
  assert.equal(alle[0].status, 'entwurf');
  assert.equal(alle[0].number, 'RE-2027-0001');
  assert.equal(alle[0].data.serviceFrom, '2027-01-01');
  assert.equal(alle[0].data.serviceTo, '2027-01-31');
  assert.equal(alle[0].data.items[0].description, 'Hosting Januar 2027');

  // Zweiter Lauf am selben Tag: nichts Neues
  await serienLauf(pool, { jetzt: uhr('2027-01-31', 12), log: stumm, nurFirmen: firmen });
  assert.equal((await rechnungen(f.companyId)).length, 2);
  let g = (await f.anfrage('GET', `/api/serien/${s.id}`)).json();
  assert.equal(g.naechstesDatum, '2027-02-28');
  assert.equal(g.runCount, 1);
  assert.deepEqual(g.laeufe.map((l) => [l.datum, l.status]), [['2027-01-31', 'erstellt']]);
  assert.equal(g.laeufe[0].invoiceClientId, alle[0].client_id);

  // Zwei Monate später: Februar und März nachholen. Rechnungsdatum ist der Tag des Laufs (nicht rückdatiert),
  // Leistungszeitraum und Platzhalter folgen dem Termin (Monatsende 28.02. und 31.03.)
  await serienLauf(pool, { jetzt: uhr('2027-04-02'), log: stumm, nurFirmen: firmen });
  alle = (await rechnungen(f.companyId)).filter((x) => x.client_id !== quelle.id);
  assert.deepEqual(alle.map((x) => [x.issue_date, x.number]), [
    ['2027-01-31', 'RE-2027-0001'], ['2027-04-02', 'RE-2027-0002'], ['2027-04-02', 'RE-2027-0003'],
  ]);
  assert.equal(alle[1].data.serviceTo, '2027-02-28');
  assert.equal(alle[1].data.items[0].description, 'Hosting Februar 2027');
  assert.equal(alle[2].data.items[0].description, 'Hosting März 2027');
  g = (await f.anfrage('GET', `/api/serien/${s.id}`)).json();
  assert.equal(g.naechstesDatum, '2027-04-30');
  assert.equal(g.runCount, 3);
  assert.equal(g.laeufe[0].datum, '2027-03-31');
});

dbTest('höchstens 12 Nachholtermine je Lauf, Enddatum beendet die Serie', async () => {
  const f = await neueFirma();
  const r = await f.anfrage('POST', '/api/serien', {
    data: vorlage(), name: 'Alt', intervall: 'monat', naechstesDatum: '2025-01-10', endDatum: '2026-03-10', modus: 'entwurf',
  });
  const id = r.json().id;
  await serienLauf(pool, { jetzt: uhr('2027-06-01'), log: stumm, nurFirmen: firmen });
  let g = (await f.anfrage('GET', `/api/serien/${id}`)).json();
  assert.equal(g.runCount, 12);
  assert.equal(g.naechstesDatum, '2026-01-10');
  assert.equal(g.aktiv, true);
  await serienLauf(pool, { jetzt: uhr('2027-06-01'), log: stumm, nurFirmen: firmen });
  g = (await f.anfrage('GET', `/api/serien/${id}`)).json();
  assert.equal(g.runCount, 15);
  assert.equal(g.aktiv, false);
  assert.equal(g.naechstesDatum, '2026-04-10');
});

dbTest('modus senden: schließt ab und ruft versenden', async () => {
  const f = await neueFirma();
  const r = await f.anfrage('POST', '/api/serien', {
    data: vorlage(), name: 'Wartung', intervall: 'quartal', naechstesDatum: '2027-02-01', modus: 'senden', empfaenger: 'rechnung@kunde.de',
  });
  assert.equal(r.statusCode, 200, r.body);
  const vorher = gesendet.length;
  await serienLauf(pool, { jetzt: uhr('2027-02-01'), log: stumm, versenden, nurFirmen: firmen });
  const neu = gesendet.slice(vorher).filter((x) => x.companyId === f.companyId);
  assert.equal(neu.length, 1);
  const [inv] = (await rechnungen(f.companyId));
  assert.deepEqual(neu[0], { companyId: f.companyId, userId: null, clientId: inv.client_id, an: 'rechnung@kunde.de', automatisch: true });
  assert.equal(inv.status, 'erstellt');
  assert.ok(inv.data.snapshot.company.name);
  const [[fest]] = await pool.query('SELECT final_number, content_sha256 FROM invoices WHERE client_id = ?', [inv.client_id]);
  assert.equal(fest.final_number, 'RE-2027-0001');
  assert.match(fest.content_sha256, /^[0-9a-f]{64}$/);
  const g = (await f.anfrage('GET', `/api/serien/${r.json().id}`)).json();
  assert.equal(g.naechstesDatum, '2027-05-01');
  assert.equal(g.letzterFehler, null);

  // Ohne versenden: Rechnung bleibt abgeschlossen, letzter Fehler sagt es
  await serienLauf(pool, { jetzt: uhr('2027-05-01'), log: stumm, nurFirmen: firmen });
  const g2 = (await f.anfrage('GET', `/api/serien/${r.json().id}`)).json();
  assert.match(g2.letzterFehler, /abgeschlossen, aber der Versand/);
  assert.equal((await rechnungen(f.companyId)).filter((x) => x.status === 'erstellt').length, 2);
});

dbTest('Grenze erreicht: Lauf als Fehler mit freundlichem Text', async () => {
  const f = await neueFirma('free');
  const r = await f.anfrage('POST', '/api/serien', {
    data: vorlage(), name: 'Viel', intervall: 'monat', naechstesDatum: '2027-01-05', modus: 'abschliessen',
  });
  const id = r.json().id;
  const e = await serienLauf(pool, { jetzt: uhr('2027-05-10'), log: stumm, nurFirmen: firmen });
  assert.ok(e.fehler >= 1);
  const g = (await f.anfrage('GET', `/api/serien/${id}`)).json();
  assert.equal(g.runCount, 3);
  assert.deepEqual(g.laeufe.map((l) => l.status), ['fehler', 'erstellt', 'erstellt', 'erstellt']);
  assert.match(g.letzterFehler, /^Die Rechnung für den 05\.04\.2027 wurde nicht erstellt: Du hast diesen Monat schon 3 Rechnungen/);
  assert.equal(g.naechstesDatum, '2027-05-05');
  assert.ok(!/[–—]/.test(g.letzterFehler));
});

dbTest('Tarif ohne Serien: Serie wird übersprungen', async () => {
  const f = await neueFirma('free');
  const r = await f.anfrage('POST', '/api/serien', { data: vorlage(), name: 'X', intervall: 'monat', naechstesDatum: '2027-01-05', modus: 'entwurf' });
  const vorher = process.env.TARIFE_DURCHSETZEN;
  process.env.TARIFE_DURCHSETZEN = '1';
  try {
    await serienLauf(pool, { jetzt: uhr('2027-01-06'), log: stumm, nurFirmen: firmen });
    assert.equal((await f.anfrage('GET', '/api/serien')).statusCode, 402);
  } finally {
    if (vorher === undefined) delete process.env.TARIFE_DURCHSETZEN; else process.env.TARIFE_DURCHSETZEN = vorher;
  }
  assert.equal((await f.anfrage('GET', `/api/serien/${r.json().id}`)).json().runCount, 0);
});

dbTest('Jetzt erstellen, ändern, löschen, Eingaben', async () => {
  const f = await neueFirma();
  const heute = heuteBerlin();
  const r = await f.anfrage('POST', '/api/serien', { data: vorlage(), name: 'Sofort', intervall: 'monat', naechstesDatum: heute, modus: 'entwurf' });
  const id = r.json().id;
  const j = await f.anfrage('POST', `/api/serien/${id}/jetzt`);
  assert.equal(j.statusCode, 200, j.body);
  assert.equal(j.json().status, 'entwurf');
  const inv = (await f.anfrage('GET', `/api/rechnungen/${j.json().invoiceClientId}`)).json();
  assert.equal(inv.data.date, heute);
  const nochmal = await f.anfrage('POST', `/api/serien/${id}/jetzt`);
  assert.equal(nochmal.statusCode, 409);
  assert.equal(nochmal.json().code, 'already_run');
  // Der Lauf heute erzeugt nichts mehr, schaltet aber weiter
  await serienLauf(pool, { jetzt: new Date(), log: stumm, nurFirmen: firmen });
  let g = (await f.anfrage('GET', `/api/serien/${id}`)).json();
  assert.equal(g.runCount, 1);
  assert.ok(g.naechstesDatum > heute);
  assert.equal((await rechnungen(f.companyId)).length, 1);

  // Ändern mit Version
  const u = await f.anfrage('PUT', `/api/serien/${id}`, { version: g.version, name: 'Neu', anzahl: 2, aktiv: false, naechstesDatum: '2027-08-31' });
  assert.equal(u.statusCode, 200, u.body);
  assert.equal(u.json().name, 'Neu');
  assert.equal(u.json().anzahl, 2);
  assert.equal(u.json().aktiv, false);
  assert.equal((await f.anfrage('PUT', `/api/serien/${id}`, { version: g.version, name: 'Alt' })).statusCode, 409);
  g = u.json();

  // Eingaben
  const falsch = (body) => f.anfrage('POST', '/api/serien', { data: vorlage(), name: 'X', intervall: 'monat', naechstesDatum: '2027-01-01', modus: 'entwurf', ...body });
  assert.equal((await falsch({ intervall: 'woche' })).statusCode, 400);
  assert.equal((await falsch({ anzahl: 13 })).statusCode, 400);
  assert.equal((await falsch({ naechstesDatum: '2027-02-30' })).statusCode, 400);
  assert.equal((await falsch({ empfaenger: 'a@b' })).json().code, 'invalid_email');
  assert.equal((await falsch({ endDatum: '2026-01-01' })).statusCode, 400);
  const ohneMail = vorlage();
  ohneMail.customer.email = '';
  assert.equal((await falsch({ data: ohneMail, modus: 'senden' })).json().code, 'recipient_missing');
  assert.equal((await f.anfrage('GET', '/api/serien/kaputt')).statusCode, 400);

  // Liste und Löschen
  assert.equal((await f.anfrage('GET', '/api/serien')).json().serien.length, 1);
  assert.equal((await f.anfrage('DELETE', `/api/serien/${id}`)).statusCode, 200);
  assert.equal((await f.anfrage('GET', `/api/serien/${id}`)).statusCode, 404);
  assert.equal((await f.anfrage('GET', '/api/serien')).json().serien.length, 0);
});

dbTest('Fortsetzen überspringt verpasste Termine, Monatsende bleibt, Jetzt erstellen ersetzt den nächsten Termin', async () => {
  const f = await neueFirma();
  const heute = heuteBerlin();
  // Monatsende als Start: Wunschtag 31, auch wenn später nur der Termin unverändert mitgeschickt wird
  const r = await f.anfrage('POST', '/api/serien', { data: vorlage(), name: 'Ende', intervall: 'monat', naechstesDatum: '2099-04-30', modus: 'entwurf' });
  assert.equal(r.statusCode, 200, r.body);
  let s = r.json();
  const p = await f.anfrage('PUT', `/api/serien/${s.id}`, { version: s.version, aktiv: false, naechstesDatum: s.naechstesDatum, name: s.name });
  assert.equal(p.statusCode, 200, p.body);
  const [[roh]] = await pool.query('SELECT data FROM recurring_invoices WHERE id = ?', [s.id]);
  assert.equal((typeof roh.data === 'string' ? JSON.parse(roh.data) : roh.data)._serie.tag, 31);

  // Pausiert mit Termin in der Vergangenheit: Fortsetzen springt auf den ersten Termin ab heute
  await pool.query("UPDATE recurring_invoices SET next_date = '2020-01-15' WHERE id = ?", [s.id]);
  s = (await f.anfrage('GET', `/api/serien/${s.id}`)).json();
  const w = await f.anfrage('PUT', `/api/serien/${s.id}`, { version: s.version, aktiv: true, naechstesDatum: s.naechstesDatum });
  assert.equal(w.statusCode, 200, w.body);
  assert.ok(w.json().naechstesDatum >= heute, w.json().naechstesDatum);
  await serienLauf(pool, { jetzt: new Date(), log: stumm, nurFirmen: [f.companyId] });
  assert.ok((await rechnungen(f.companyId)).length <= 1, 'keine rückdatierten Rechnungen');

  // Beendete Serie lässt sich nicht ohne neues Enddatum fortsetzen
  const b = await f.anfrage('POST', '/api/serien', { data: vorlage(), name: 'Alt', intervall: 'monat', naechstesDatum: '2099-01-10', endDatum: '2099-03-01', modus: 'entwurf' });
  await pool.query("UPDATE recurring_invoices SET next_date = '2020-01-10', end_date = '2020-03-01', active = 0 WHERE id = ?", [b.json().id]);
  const bs = (await f.anfrage('GET', `/api/serien/${b.json().id}`)).json();
  const bw = await f.anfrage('PUT', `/api/serien/${bs.id}`, { version: bs.version, aktiv: true });
  assert.equal(bw.statusCode, 400);
  assert.equal(bw.json().code, 'series_ended');

  // Jetzt erstellen kurz vor dem Termin: der geplante Termin entfällt
  const n = await f.anfrage('POST', '/api/serien', { data: vorlage(), name: 'Bald', intervall: 'monat', naechstesDatum: heute, modus: 'entwurf' });
  const ns = n.json();
  const j = await f.anfrage('POST', `/api/serien/${ns.id}/jetzt`);
  assert.equal(j.statusCode, 200, j.body);
  assert.ok(j.json().naechstesDatum > heute);
  assert.equal((await f.anfrage('GET', `/api/serien/${ns.id}`)).json().naechstesDatum, j.json().naechstesDatum);
});

dbTest('Serie aus umgewandeltem Angebot ohne Angebotsbezug, Storno als Vorlage abgelehnt, Lücken bleiben Entwurf', async () => {
  const f = await neueFirma();
  const quelle = vorlage();
  quelle.intro = 'Zu unserem Angebot A-2026-001 vom 01.11.2026\n\nVielen Dank.';
  quelle.offerReference = { clientId: 'x', number: 'A-2026-001', date: '2026-11-01' };
  const r = await f.anfrage('POST', '/api/serien', { data: quelle, name: 'Aus Angebot', intervall: 'monat', naechstesDatum: '2099-01-01', modus: 'entwurf' });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().data.intro, 'Vielen Dank.');
  assert.equal(r.json().data.offerReference, undefined);

  const storno = vorlage();
  storno.kind = 'storno';
  assert.equal((await f.anfrage('PUT', `/api/rechnungen/${storno.id}`, { data: storno })).statusCode, 200);
  const st = await f.anfrage('POST', '/api/serien', { vonRechnung: storno.id, name: 'S', intervall: 'monat', naechstesDatum: '2099-01-01', modus: 'entwurf' });
  assert.equal(st.statusCode, 400);

  // Abschließen mit fehlenden Pflichtangaben: Rechnung bleibt Entwurf, Hinweis an der Serie
  const luecke = vorlage();
  luecke.customer.name = '';
  const l = await f.anfrage('POST', '/api/serien', { data: luecke, name: 'Lücke', intervall: 'monat', naechstesDatum: heuteBerlin(), modus: 'abschliessen' });
  assert.equal(l.statusCode, 200, l.body);
  const j = await f.anfrage('POST', `/api/serien/${l.json().id}/jetzt`);
  assert.equal(j.statusCode, 200, j.body);
  assert.equal(j.json().status, 'entwurf');
  assert.ok(j.json().fehlt);
  const g = (await f.anfrage('GET', `/api/serien/${l.json().id}`)).json();
  assert.match(g.letzterFehler, /als Entwurf bereit/);
  const inv = (await f.anfrage('GET', `/api/rechnungen/${j.json().invoiceClientId}`)).json();
  assert.equal(inv.status, 'entwurf');
});

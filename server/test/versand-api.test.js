// Integrationstests Versand (server/versand/index.js) gegen eine echte MySQL/MariaDB.
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
// request.konto setzt ein eigener Hook aus dem Test-Header x-test-firma (wie archiv-api.test.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { inTransaktion } from '../daten/repo.js';
import { createMemoryMailer } from '../mail/index.js';
import { festschreiben } from '../archiv/festschreiben.js';
import { dateiAblegen } from '../archiv/dateien.js';
import { versandPlugin, versendeRechnung } from '../versand/index.js';
import { archivAufraeumen } from './archiv-aufraeumen.js';
import { sampleSettings, sampleInvoice } from '../../shared/samples.mjs';
import { finalizeInvoice } from '../../shared/lock.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

let pool;
let app;
let mailer;
let kaputt = false; // Mailserver-Fehler simulieren
let ampelStufe = 'gruen';
const ampelAufrufe = [];
const konten = new Map();
const firmen = [];
const nutzer = [];
const sha = (b) => createHash('sha256').update(b).digest('hex');

async function ampelStub(data, settings, opts) {
  ampelAufrufe.push({ data, settings, opts });
  return ampelStufe === 'rot'
    ? { stufe: 'rot', titel: 'Fehlt noch was', punkte: [{ stufe: 'rot', feld: 'customer.street', titel: 'Straße fehlt', erklaerung: 'x', regel: null }] }
    : { stufe: ampelStufe, titel: 'Alles gut', punkte: [] };
}

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 6 });
  const memory = createMemoryMailer();
  mailer = {
    outbox: memory.outbox,
    async send(n) {
      if (kaputt) throw Object.assign(new Error('535 5.7.8 Authentication failed geheim@host'), { responseCode: 535 });
      return memory.send(n);
    },
  };
  app = await buildApp({ logger: false, konto: false });
  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);
  app.addHook('onRequest', async (request) => {
    const id = request.headers['x-test-firma'];
    request.konto = (typeof id === 'string' && konten.get(id)) || null;
  });
  await app.register(versandPlugin, { pool, mailer, ampel: ampelStub });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  await archivAufraeumen(pool, firmen);
  if (firmen.length) {
    for (const t of ['mail_sends', 'audit_log', 'company_members']) await pool.query(`DELETE FROM ${t} WHERE company_id IN (?)`, [firmen]);
    await pool.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
  }
  if (nutzer.length) await pool.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    kaputt = false;
    ampelStufe = 'gruen';
    await fn(t);
  });
}

async function neueFirma({ plan = 'plus', verifiziert = true } = {}) {
  const userId = ulid();
  const companyId = ulid();
  const email = `versand-${userId.toLowerCase()}@example.com`;
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)', [userId, email, new Date(), 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan, settings) VALUES (?, ?, ?, ?, ?)',
    [companyId, userId, 'Versandfirma', plan, JSON.stringify(sampleSettings())]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  nutzer.push(userId);
  firmen.push(companyId);
  konten.set(companyId, {
    user: { id: userId, email, locale: 'de', emailVerified: verifiziert },
    company: { id: companyId, name: 'Versandfirma', plan, role: 'owner' },
  });
  const anfrage = (method, url, payload) => app.inject({ method, url, payload, headers: { 'x-test-firma': companyId } });

  let lfd = 0;
  async function rechnung({ status = 'erstellt' } = {}) {
    lfd += 1;
    const id = ulid();
    const clientId = randomUUID();
    const nummer = `RE-2026-${String(lfd).padStart(4, '0')}`;
    const roh = { ...sampleInvoice('2026-12-01'), id: clientId, number: nummer };
    const data = status === 'erstellt' ? finalizeInvoice(roh, sampleSettings(), { now: Date.UTC(2026, 11, 1, 8) }) : roh;
    await pool.query(
      `INSERT INTO invoices (id, company_id, client_id, number, status, issue_date, customer_name, total_gross_cents, data, finalized_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 149599, ?, ?, ?)`,
      [id, companyId, clientId, nummer, status, data.date, data.customer.name, JSON.stringify(data), status === 'erstellt' ? new Date() : null, userId]);
    if (status === 'erstellt') {
      await inTransaktion(pool, (conn) => festschreiben(conn, { companyId, userId, invoiceId: id, data, settings: sampleSettings(), jetzt: new Date() }));
    }
    return { id, clientId, nummer, data };
  }
  return { userId, companyId, email, anfrage, rechnung };
}

dbTest('ohne Anmeldung 401, unbestätigt 403', async () => {
  const r = await app.inject({ method: 'POST', url: `/api/versand/rechnung/${randomUUID()}`, payload: { an: 'a@b.de' } });
  assert.equal(r.statusCode, 401);
  for (const url of [`/api/versand/rechnung/${randomUUID()}`, `/api/versand/vorlage/${randomUUID()}`]) {
    assert.equal((await app.inject({ method: 'GET', url })).statusCode, 401);
  }
  const f = await neueFirma({ verifiziert: false });
  const re = await f.rechnung();
  const u = await f.anfrage('POST', `/api/versand/rechnung/${re.clientId}`, { an: 'kunde@example.com' });
  assert.equal(u.statusCode, 403);
  assert.equal(u.json().code, 'email_unverified');
});

dbTest('Erfolg: Mail mit Anhängen, mail_sends, sent_at, Archiv-Originale, Protokoll', async () => {
  const f = await neueFirma();
  const re = await f.rechnung();
  const vorher = mailer.outbox.length;
  const r = await f.anfrage('POST', `/api/versand/rechnung/${re.clientId}`, {
    an: 'kunde@example.com', kopieAnMich: true, nachricht: 'Danke für den Auftrag!', sprache: 'de',
  });
  assert.equal(r.statusCode, 200, r.body);
  const { id, status, ampel } = r.json();
  assert.equal(status, 'gesendet');
  assert.equal(ampel, 'gruen');
  assert.equal(mailer.outbox.length, vorher + 1);
  const m = mailer.outbox.at(-1);
  assert.equal(m.to, 'kunde@example.com');
  assert.equal(m.cc, f.email);
  assert.equal(m.replyTo, 'kontakt@mustermann-web.de');
  assert.equal(m.fromName, 'Max Mustermann Webdesign über Saldwell');
  assert.equal(m.subject, `Rechnung ${re.nummer} von Max Mustermann Webdesign`);
  assert.match(m.text, /Danke für den Auftrag!/);
  assert.deepEqual(m.attachments.map((a) => [a.filename, a.contentType]), [
    [`${re.nummer} Beispiel Baeckerei GmbH.pdf`, 'application/pdf'], [`${re.nummer}.xml`, 'application/xml'],
  ]);
  assert.equal(m.attachments[0].content.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.match(m.attachments[1].content.toString('utf8'), /<rsm:CrossIndustryInvoice/);
  assert.equal(ampelAufrufe.at(-1).data.id, re.clientId);

  const [[ms]] = await pool.query('SELECT * FROM mail_sends WHERE id = ?', [id]);
  assert.equal(ms.company_id, f.companyId);
  assert.equal(ms.invoice_id, re.id);
  assert.equal(ms.kind, 'rechnung');
  assert.equal(ms.status, 'gesendet');
  assert.equal(ms.recipient, 'kunde@example.com');
  assert.equal(ms.cc, f.email);
  assert.equal(ms.ampel, 'gruen');
  assert.equal(ms.automatic, 0);
  assert.equal(ms.created_by, f.userId);
  assert.ok(ms.message_id);

  const [[inv]] = await pool.query('SELECT sent_at FROM invoices WHERE id = ?', [re.id]);
  assert.ok(inv.sent_at instanceof Date);

  const [doks] = await pool.query("SELECT kind, sha256 FROM invoice_documents WHERE invoice_id = ? AND kind IN ('pdf','xml') ORDER BY kind", [re.id]);
  assert.deepEqual(doks.map((d) => d.kind), ['pdf', 'xml']);
  assert.equal(doks[0].sha256, sha(m.attachments[0].content));
  assert.equal(doks[1].sha256, sha(m.attachments[1].content));

  const [[log]] = await pool.query("SELECT details, user_id FROM archive_log WHERE company_id = ? AND action = 'rechnung.versendet'", [f.companyId]);
  assert.deepEqual(JSON.parse(log.details), { anhang: 'beide', an: 'kunde@example.com', mailSendId: id, sprache: 'de' });
  assert.equal(log.user_id, f.userId);

  // Zweiter Versand: nur PDF, sent_at bleibt, gleiche Original-Bytes
  const r2 = await f.anfrage('POST', `/api/versand/rechnung/${re.clientId}`, { an: 'andere@example.com', anhang: 'pdf' });
  assert.equal(r2.statusCode, 200, r2.body);
  const m2 = mailer.outbox.at(-1);
  assert.equal(m2.attachments.length, 1);
  assert.ok(m2.attachments[0].content.equals(m.attachments[0].content));
  assert.equal(m2.cc, undefined);
  const [[inv2]] = await pool.query('SELECT sent_at FROM invoices WHERE id = ?', [re.id]);
  assert.equal(inv2.sent_at.getTime(), inv.sent_at.getTime());

  // Verlauf: neueste zuerst
  const v = await f.anfrage('GET', `/api/versand/rechnung/${re.clientId}`);
  assert.equal(v.statusCode, 200);
  const verlauf = v.json();
  assert.equal(verlauf.versand.length, 2);
  assert.equal(verlauf.versand[0].an, 'andere@example.com');
  assert.equal(verlauf.versand[1].id, id);
  assert.equal(verlauf.sentAt, inv.sent_at.toISOString());
});

dbTest('Archiv hat schon ein anderes Original: genau das wird verschickt', async () => {
  const f = await neueFirma();
  const re = await f.rechnung();
  const original = Buffer.from('%PDF-1.7\nOriginal aus dem Browser\n%%EOF\n');
  await inTransaktion(pool, (conn) => dateiAblegen(conn, {
    companyId: f.companyId, userId: f.userId, clientId: re.clientId, art: 'pdf', bytes: original, sha256: sha(original), dateiname: 'x.pdf',
  }));
  const r = await f.anfrage('POST', `/api/versand/rechnung/${re.clientId}`, { an: 'kunde@example.com' });
  assert.equal(r.statusCode, 200, r.body);
  const m = mailer.outbox.at(-1);
  assert.ok(m.attachments[0].content.equals(original));
  assert.match(m.attachments[1].content.toString('utf8'), /<rsm:CrossIndustryInvoice/);
});

dbTest('Entwurf: 409 not_finalized', async () => {
  const f = await neueFirma();
  const re = await f.rechnung({ status: 'entwurf' });
  const r = await f.anfrage('POST', `/api/versand/rechnung/${re.clientId}`, { an: 'kunde@example.com' });
  assert.equal(r.statusCode, 409);
  assert.equal(r.json().code, 'not_finalized');
});

dbTest('Ampel rot: 422 ampel_rot mit Ergebnis, nichts gesendet', async () => {
  const f = await neueFirma();
  const re = await f.rechnung();
  ampelStufe = 'rot';
  const vorher = mailer.outbox.length;
  const r = await f.anfrage('POST', `/api/versand/rechnung/${re.clientId}`, { an: 'kunde@example.com' });
  assert.equal(r.statusCode, 422);
  const body = r.json();
  assert.equal(body.code, 'ampel_rot');
  assert.equal(body.ampel.stufe, 'rot');
  assert.equal(body.ampel.punkte[0].feld, 'customer.street');
  assert.equal(mailer.outbox.length, vorher);
  const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM mail_sends WHERE company_id = ?', [f.companyId]);
  assert.equal(Number(n.n), 0);
});

dbTest('Mailfehler: 502 mail_failed, mail_sends fehler ohne Interna, kein sent_at', async () => {
  const f = await neueFirma();
  const re = await f.rechnung();
  kaputt = true;
  const r = await f.anfrage('POST', `/api/versand/rechnung/${re.clientId}`, { an: 'kunde@example.com' });
  assert.equal(r.statusCode, 502);
  const body = r.json();
  assert.equal(body.code, 'mail_failed');
  assert.match(body.error, /konnte gerade nicht gesendet werden/);
  assert.doesNotMatch(r.body, /Authentication|geheim/);
  const [[ms]] = await pool.query('SELECT status, error FROM mail_sends WHERE id = ?', [body.id]);
  assert.equal(ms.status, 'fehler');
  assert.doesNotMatch(ms.error, /Authentication|geheim/);
  const [[inv]] = await pool.query('SELECT sent_at FROM invoices WHERE id = ?', [re.id]);
  assert.equal(inv.sent_at, null);
  const [[log]] = await pool.query("SELECT COUNT(*) AS n FROM archive_log WHERE company_id = ? AND action = 'rechnung.versendet'", [f.companyId]);
  assert.equal(Number(log.n), 0);
});

dbTest('fremde Firma: 404 für Versand, Verlauf und Vorlage', async () => {
  const a = await neueFirma();
  const b = await neueFirma();
  const re = await b.rechnung();
  const vorher = mailer.outbox.length;
  assert.equal((await a.anfrage('POST', `/api/versand/rechnung/${re.clientId}`, { an: 'kunde@example.com' })).statusCode, 404);
  assert.equal((await a.anfrage('GET', `/api/versand/rechnung/${re.clientId}`)).statusCode, 404);
  assert.equal((await a.anfrage('GET', `/api/versand/vorlage/${re.clientId}`)).statusCode, 404);
  assert.equal(mailer.outbox.length, vorher);
});

dbTest('ungültige Eingaben: 400', async () => {
  const f = await neueFirma();
  const re = await f.rechnung();
  const url = `/api/versand/rechnung/${re.clientId}`;
  const faelle = [
    [{ an: 'a@b.de, c@d.de' }, 'invalid_recipient'],
    [{ an: ['a@b.de'] }, 'invalid_recipient'],
    [{ an: 'a@b.de\r\nBcc: c@d.de' }, 'invalid_recipient'],
    [{}, 'invalid_recipient'],
    [{ an: 'a@b.de', betreff: 'Hallo\nBcc: x@y.de' }, 'invalid_subject'],
    [{ an: 'a@b.de', betreff: 'x'.repeat(201) }, 'invalid_subject'],
    [{ an: 'a@b.de', nachricht: 'x'.repeat(2001) }, 'invalid_message'],
    [{ an: 'a@b.de', anhang: 'zip' }, 'invalid_attachment'],
    [{ an: 'a@b.de', sprache: 'fr' }, 'invalid_language'],
    [{ an: 'a@b.de', kopieAnMich: 'ja' }, 'invalid_data'],
  ];
  for (const [payload, code] of faelle) {
    const r = await f.anfrage('POST', url, payload);
    assert.equal(r.statusCode, 400, JSON.stringify(payload));
    assert.equal(r.json().code, code, JSON.stringify(payload));
  }
  assert.equal((await f.anfrage('POST', '/api/versand/rechnung/a%20b', { an: 'a@b.de' })).json().code, 'invalid_id');
  assert.equal((await f.anfrage('GET', `/api/versand/vorlage/${re.clientId}?sprache=xx`)).statusCode, 400);
});

dbTest('Vorlage: Empfänger aus der Rechnung, Sprache wählbar', async () => {
  const f = await neueFirma();
  const re = await f.rechnung();
  const r = await f.anfrage('GET', `/api/versand/vorlage/${re.clientId}`);
  assert.equal(r.statusCode, 200);
  const v = r.json();
  assert.equal(v.an, 'buchhaltung@beispiel-baeckerei.de');
  assert.equal(v.sprache, 'de');
  assert.equal(v.betreff, `Rechnung ${re.nummer} von Max Mustermann Webdesign`);
  assert.equal(v.kopieAn, f.email);
  assert.equal(v.abgeschlossen, true);
  assert.equal(v.gesendetAm, null);
  const en = (await f.anfrage('GET', `/api/versand/vorlage/${re.clientId}?sprache=en`)).json();
  assert.equal(en.betreff, `Invoice ${re.nummer} from Max Mustermann Webdesign`);
});

dbTest('Free-Grenze mit TARIFE_DURCHSETZEN=1: höchstens 3 im Monat, dann 402 plan_limit', async () => {
  const f = await neueFirma({ plan: 'free' });
  const re = await f.rechnung();
  const tarifEnv = { TARIFE_DURCHSETZEN: '1' };
  const opts = { companyId: f.companyId, userId: f.userId, clientId: re.clientId, an: 'kunde@example.com', env: tarifEnv, automatisch: true };
  for (let i = 0; i < 3; i++) {
    const r = await versendeRechnung(pool, mailer, opts);
    assert.equal(r.status, 'gesendet');
  }
  const [[auto]] = await pool.query('SELECT automatic FROM mail_sends WHERE company_id = ? LIMIT 1', [f.companyId]);
  assert.equal(auto.automatic, 1);
  await assert.rejects(versendeRechnung(pool, mailer, opts), (err) => {
    assert.equal(err.statusCode, 402);
    assert.equal(err.code, 'plan_limit');
    assert.equal(err.extra.upgradeUrl, 'https://saldwell.de/preise/');
    assert.equal(err.extra.grenze, 3);
    return true;
  });
  // Ohne Durchsetzung (heute): offen
  const r = await versendeRechnung(pool, mailer, { ...opts, env: {} });
  assert.equal(r.status, 'gesendet');
  // Nächster Monat: wieder frei
  const r2 = await versendeRechnung(pool, mailer, { ...opts, jetzt: new Date(Date.UTC(2027, 1, 10, 12)) });
  assert.equal(r2.status, 'gesendet');
});

dbTest('Drossel je Firma: 429 nach dem Limit', async () => {
  const f = await neueFirma();
  const re = await f.rechnung();
  const klein = await buildApp({ logger: false, konto: false });
  if (!klein.hasRequestDecorator('konto')) klein.decorateRequest('konto', null);
  klein.addHook('onRequest', async (request) => { request.konto = konten.get(f.companyId); });
  await klein.register(versandPlugin, { pool, mailer, drossel: { limit: 1, fensterMs: 60_000 } });
  await klein.ready();
  try {
    const url = `/api/versand/rechnung/${re.clientId}`;
    assert.equal((await klein.inject({ method: 'POST', url, payload: { an: 'kunde@example.com' } })).statusCode, 200);
    const r = await klein.inject({ method: 'POST', url, payload: { an: 'kunde@example.com' } });
    assert.equal(r.statusCode, 429);
    assert.equal(r.json().code, 'rate_limited');
    assert.ok(Number(r.headers['retry-after']) > 0);
  } finally {
    await klein.close();
  }
});

dbTest('storniert: 409 invoice_cancelled, nichts gesendet', async () => {
  const f = await neueFirma();
  const re = await f.rechnung();
  const stornoId = randomUUID();
  const storno = { id: stornoId, number: `ST-${re.nummer}`, kind: 'storno', status: 'erstellt', reference: { number: re.nummer, date: '2026-12-01' } };
  await pool.query(
    `INSERT INTO invoices (id, company_id, client_id, number, status, kind, data, finalized_at)
     VALUES (?, ?, ?, ?, 'erstellt', 'storno', ?, ?)`,
    [ulid(), f.companyId, stornoId, storno.number, JSON.stringify(storno), new Date()]);
  const vorher = mailer.outbox.length;
  const r = await f.anfrage('POST', `/api/versand/rechnung/${re.clientId}`, { an: 'kunde@example.com' });
  assert.equal(r.statusCode, 409);
  assert.equal(r.json().code, 'invoice_cancelled');
  assert.match(r.json().error, /storniert/);
  assert.equal(mailer.outbox.length, vorher);
});

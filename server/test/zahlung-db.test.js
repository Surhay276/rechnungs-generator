// Integrationstests Zahlstatus und Erinnerungen (TP18) gegen eine echte MySQL/MariaDB.
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
// request.konto setzt ein eigener onRequest-Hook aus dem Test-Header x-test-firma.
// Der Job läuft mit fester Uhr (jetzt) und createMemoryMailer. Weil die Test-Datenbank
// geteilt sein kann, zählen die Tests nur Mails und Zeilen der eigenen Testfirmen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { inTransaktion } from '../daten/repo.js';
import { createMemoryMailer } from '../mail/index.js';
import { festschreiben } from '../archiv/festschreiben.js';
import { dateiAblegen } from '../archiv/dateien.js';
import { sha256Hex } from '../archiv/kanonisch.js';
import { pruefen as kettePruefen } from '../archiv/kette.js';
import { schutzEinrichten } from '../archiv/schutz.js';
import { zahlungPlugin, erinnerungenLauf, erinnerungenJob } from '../zahlung/index.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

let pool;
let app;
let uhrZeit = new Date('2026-12-04T10:00:00Z');
const mailer = createMemoryMailer();
const konten = new Map();
const firmen = [];
const nutzer = [];

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 8 });
  await schutzEinrichten(pool, {});
  app = await buildApp({ logger: false, konto: false });
  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);
  app.addHook('onRequest', async (request) => {
    const id = request.headers['x-test-firma'];
    request.konto = (typeof id === 'string' && konten.get(id)) || null;
  });
  await app.register(zahlungPlugin, { pool, mailer, uhr: () => uhrZeit });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  if (firmen.length) {
    const conn = await pool.getConnection();
    try {
      await conn.query('SET @saldwell_aufbewahrung_abgelaufen = 1');
      for (const t of ['invoice_payments', 'mail_sends', 'archive_log', 'invoice_documents', 'number_gap_notes', 'number_series', 'invoices', 'audit_log', 'company_members']) {
        await conn.query(`DELETE FROM ${t} WHERE company_id IN (?)`, [firmen]);
      }
      await conn.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
      if (nutzer.length) await conn.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
    } finally {
      conn.destroy(); // nie mit gesetzter Variable zurück in den Pool
    }
  }
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

const FIRMA = { name: 'Muster GmbH', email: 'buero@muster.test', bank: 'Sparkasse', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX' };

async function neueFirma({ plan = 'plus', erinnerungen = null } = {}) {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `zahlung-${userId.toLowerCase()}@example.test`, new Date(), 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan, settings, plus_settings) VALUES (?, ?, ?, ?, ?, ?)',
    [companyId, userId, 'Muster GmbH', plan, JSON.stringify({ company: FIRMA }),
      erinnerungen ? JSON.stringify({ erinnerungen, versand: { bleibt: true } }) : null]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  nutzer.push(userId);
  firmen.push(companyId);
  konten.set(companyId, {
    user: { id: userId, email: 'x@example.test', locale: 'de', emailVerified: true },
    company: { id: companyId, name: 'Muster GmbH', plan, role: 'owner' },
  });
  const anfrage = (method, url, payload) => app.inject({ method, url, payload, headers: { 'x-test-firma': companyId } });
  let nr = 0;

  /** Rechnung per SQL, abgeschlossen und festgeschrieben; gesendet = sent_at und Versand-Mail an den Kunden. */
  async function rechnung({ datum = '2026-11-06', paymentDays = 14, kind = 'invoice', status = 'erstellt', gesendet = true, an = 'kunde@kunde.test', kundenMail = null, preis = '100,00' } = {}) {
    const id = ulid();
    const clientId = randomUUID();
    const nummer = `RE-2026-${String(++nr).padStart(3, '0')}-${companyId.slice(-4)}`;
    const data = {
      id: clientId, number: nummer, kind, status, date: datum, currency: 'EUR', paymentDays,
      customer: { name: 'Kunde AG', country: 'DE', ...(kundenMail ? { email: kundenMail } : {}) },
      items: [{ description: 'Beratung', quantity: '1', unitPrice: preis, taxType: 'S19' }],
      ...(status === 'erstellt' ? { snapshot: { company: FIRMA, kleinunternehmer: false, design: null } } : {}),
    };
    await pool.query(
      `INSERT INTO invoices (id, company_id, client_id, number, status, kind, issue_date, customer_name, total_gross_cents, data, finalized_at, created_by, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 11900, ?, ?, ?, ?)`,
      [id, companyId, clientId, nummer, status, kind, datum, 'Kunde AG', JSON.stringify(data),
        status === 'erstellt' ? new Date() : null, userId, gesendet ? new Date('2026-11-06T09:00:00Z') : null]);
    if (status === 'erstellt') {
      await inTransaktion(pool, (conn) => festschreiben(conn, { companyId, userId, invoiceId: id, data, settings: { company: FIRMA }, jetzt: new Date() }));
    }
    if (gesendet && an) {
      await pool.query(
        `INSERT INTO mail_sends (id, company_id, kind, invoice_id, recipient, subject, status, automatic, created_at)
         VALUES (?, ?, 'rechnung', ?, ?, 'Rechnung', 'gesendet', 0, ?)`,
        [ulid(), companyId, id, an, new Date('2026-11-06T09:00:00Z')]);
    }
    return { id, clientId, nummer, data };
  }
  async function zeile(id) {
    const [[z]] = await pool.query('SELECT * FROM invoices WHERE id = ?', [id]);
    return z;
  }
  async function erinnerungsMails(invoiceId) {
    const [z] = await pool.query("SELECT * FROM mail_sends WHERE company_id = ? AND invoice_id = ? AND kind = 'erinnerung' ORDER BY created_at, id", [companyId, invoiceId]);
    return z;
  }
  return { userId, companyId, anfrage, rechnung, zeile, erinnerungsMails };
}

const outboxAn = (an) => mailer.outbox.filter((m) => m.to === an);
const AKTIV = { aktiv: true, tageNachFaelligkeit: 3, abstandTage: 7, maxAnzahl: 2, kopieAnMich: false };

// ---------- API ----------

dbTest('ohne Anmeldung 401', async () => {
  for (const [method, url] of [['GET', '/api/zahlstatus'], ['GET', '/api/erinnerungen/einstellungen'], ['POST', `/api/zahlstatus/${randomUUID()}/zahlungen`], ['PUT', '/api/erinnerungen/einstellungen']]) {
    const r = await app.inject({ method, url, payload: {} });
    assert.equal(r.statusCode, 401, url);
  }
});

dbTest('Zahlungen: Teilzahlung, Überzahlung, Zukunft, bezahlt, löschen, Protokoll, Festschreibung unberührt', async () => {
  uhrZeit = new Date('2026-12-04T10:00:00Z');
  const f = await neueFirma();
  const r = await f.rechnung(); // 119,00 €, fällig 2026-11-20
  const vorher = await f.zeile(r.id);

  let liste = (await f.anfrage('GET', '/api/zahlstatus')).json();
  let e = liste.rechnungen.find((x) => x.clientId === r.clientId);
  assert.equal(e.dueDate, '2026-11-20');
  assert.equal(e.zahlstatus, 'ueberfaellig');
  assert.equal(e.tageUeberfaellig, 14);
  assert.equal(e.offenCents, 11900);
  assert.deepEqual(liste.summen, { offen: { EUR: 11900 }, ueberfaellig: { EUR: 11900 } });
  assert.equal(String((await f.zeile(r.id)).due_date), '2026-11-20'); // lazy gesetzt

  const url = `/api/zahlstatus/${r.clientId}/zahlungen`;
  let a = await f.anfrage('POST', url, { betragCent: 5000, datum: '2026-12-01', notiz: 'Teil 1' });
  assert.equal(a.statusCode, 200, a.body);
  const ersteId = a.json().zahlung.id;
  assert.equal(a.json().rechnung.paidCents, 5000);
  assert.equal(a.json().rechnung.offenCents, 6900);
  assert.equal((await f.zeile(r.id)).payment_status, 'teilweise');

  a = await f.anfrage('POST', url, { betragCent: 7000, datum: '2026-12-02' });
  assert.equal(a.statusCode, 400);
  assert.equal(a.json().code, 'amount_too_high');
  assert.match(a.json().error, /69,00/);
  for (const falsch of [{ betragCent: 0, datum: '2026-12-01' }, { betragCent: 10.5, datum: '2026-12-01' }, { betragCent: '100', datum: '2026-12-01' },
    { betragCent: 100, datum: '2026-12-05' }, { betragCent: 100, datum: '2026-02-30' }, { betragCent: 100 }]) {
    const x = await f.anfrage('POST', url, falsch);
    assert.equal(x.statusCode, 400, JSON.stringify(falsch));
  }

  a = await f.anfrage('POST', `/api/zahlstatus/${r.clientId}/bezahlt`, {});
  assert.equal(a.statusCode, 200, a.body);
  assert.equal(a.json().zahlung.betragCent, 6900);
  assert.equal(a.json().zahlung.datum, '2026-12-04');
  assert.equal(a.json().rechnung.zahlstatus, 'bezahlt');
  let z = await f.zeile(r.id);
  assert.equal(z.payment_status, 'bezahlt');
  assert.equal(Number(z.paid_cents), 11900);
  assert.equal(String(z.paid_at), '2026-12-04');
  assert.equal((await f.anfrage('POST', `/api/zahlstatus/${r.clientId}/bezahlt`, {})).json().code, 'already_paid');
  assert.equal((await f.anfrage('POST', url, { betragCent: 1, datum: '2026-12-04' })).statusCode, 409);

  a = await f.anfrage('DELETE', `${url}/${ersteId}`);
  assert.equal(a.statusCode, 200, a.body);
  assert.equal(a.json().rechnung.zahlstatus, 'ueberfaellig');
  assert.equal(a.json().rechnung.paidCents, 6900);
  z = await f.zeile(r.id);
  assert.equal(z.payment_status, 'teilweise');
  assert.equal(z.paid_at, null);
  assert.equal((await f.anfrage('DELETE', `${url}/${ersteId}`)).statusCode, 404);

  const zahlungen = (await f.anfrage('GET', url)).json().zahlungen;
  assert.equal(zahlungen.length, 2);
  assert.equal(zahlungen.find((p) => p.id === ersteId).deletedAt !== null, true);
  assert.equal(zahlungen.find((p) => p.id === ersteId).notiz, 'Teil 1');

  // Festgeschriebene Spalten und updated_at unverändert, Protokoll vollständig und Kette ok
  for (const s of ['data', 'number', 'final_number', 'status', 'content_sha256', 'finalized_at', 'issue_date', 'total_gross_cents', 'updated_at', 'version']) {
    assert.deepEqual(z[s], vorher[s], s);
  }
  const [log] = await pool.query("SELECT action FROM archive_log WHERE company_id = ? AND action LIKE 'zahlung.%' ORDER BY seq", [f.companyId]);
  assert.deepEqual(log.map((x) => x.action), ['zahlung.erfasst', 'zahlung.erfasst', 'zahlung.geloescht']);
  assert.equal((await kettePruefen(pool, f.companyId)).ok, true);

  liste = (await f.anfrage('GET', '/api/zahlstatus')).json();
  assert.deepEqual(liste.summen, { offen: { EUR: 5000 }, ueberfaellig: { EUR: 5000 } });
});

dbTest('Zahlstatus: Storno, Entwurf, fremde Firma, offen vor Fälligkeit', async () => {
  uhrZeit = new Date('2026-12-04T10:00:00Z');
  const f = await neueFirma();
  const andere = await neueFirma();
  const storno = await f.rechnung({ kind: 'storno' });
  const entwurf = await f.rechnung({ status: 'entwurf' });
  const neu = await f.rechnung({ datum: '2026-12-01' }); // fällig 2026-12-15
  const liste = (await f.anfrage('GET', '/api/zahlstatus')).json();
  assert.equal(liste.rechnungen.length, 2);
  const s = liste.rechnungen.find((x) => x.clientId === storno.clientId);
  assert.equal(s.zahlstatus, 'keiner');
  assert.equal(s.dueDate, null);
  assert.equal(s.erinnerungen.naechste, null);
  const n = liste.rechnungen.find((x) => x.clientId === neu.clientId);
  assert.equal(n.zahlstatus, 'offen');
  assert.equal(n.erinnerungen.naechste, null); // Erinnerungen aus
  assert.deepEqual(liste.summen, { offen: { EUR: 11900 }, ueberfaellig: {} });

  assert.equal((await f.anfrage('POST', `/api/zahlstatus/${storno.clientId}/zahlungen`, { betragCent: 100, datum: '2026-12-01' })).json().code, 'no_payment_status');
  assert.equal((await f.anfrage('POST', `/api/zahlstatus/${entwurf.clientId}/zahlungen`, { betragCent: 100, datum: '2026-12-01' })).json().code, 'not_finalized');
  assert.equal((await andere.anfrage('POST', `/api/zahlstatus/${neu.clientId}/zahlungen`, { betragCent: 100, datum: '2026-12-01' })).statusCode, 404);
  assert.equal((await andere.anfrage('GET', `/api/zahlstatus/${neu.clientId}/zahlungen`)).statusCode, 404);
  assert.equal((await andere.anfrage('PUT', `/api/zahlstatus/${neu.clientId}/erinnerungen`, { pausiert: true })).statusCode, 404);
  assert.equal((await f.anfrage('POST', `/api/zahlstatus/kaputt!/zahlungen`, {})).statusCode, 400);
});

dbTest('Einstellungen: Standard aus, prüfen, speichern, andere plus_settings bleiben, Tarif', async () => {
  const f = await neueFirma({ erinnerungen: { aktiv: false } });
  let r = await f.anfrage('GET', '/api/erinnerungen/einstellungen');
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().erinnerungen.aktiv, false);
  assert.equal(r.json().erinnerungen.tageNachFaelligkeit, 3);
  assert.equal(r.json().funktionen.erinnerungen, true);
  r = await f.anfrage('PUT', '/api/erinnerungen/einstellungen', { erinnerungen: { maxAnzahl: 9 } });
  assert.equal(r.statusCode, 400);
  r = await f.anfrage('PUT', '/api/erinnerungen/einstellungen', { erinnerungen: { aktiv: true, abstandTage: 10, kopieAnMich: true } });
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json().erinnerungen, { aktiv: true, tageNachFaelligkeit: 3, abstandTage: 10, maxAnzahl: 2, kopieAnMich: true, sprache: null });
  const [[c]] = await pool.query('SELECT plus_settings FROM companies WHERE id = ?', [f.companyId]);
  const plus = typeof c.plus_settings === 'string' ? JSON.parse(c.plus_settings) : c.plus_settings;
  assert.deepEqual(plus.versand, { bleibt: true });
  assert.equal(plus.erinnerungen.abstandTage, 10);

  // Mit durchgesetzten Tarifen: Free darf Erinnerungen nicht einschalten, aber ausschalten
  const free = await neueFirma({ plan: 'free' });
  process.env.TARIFE_DURCHSETZEN = '1';
  try {
    r = await free.anfrage('PUT', '/api/erinnerungen/einstellungen', { aktiv: true });
    assert.equal(r.statusCode, 402);
    assert.equal(r.json().code, 'plan_required');
    assert.equal((await free.anfrage('PUT', '/api/erinnerungen/einstellungen', { aktiv: false })).statusCode, 200);
    assert.equal((await free.anfrage('GET', '/api/zahlstatus')).statusCode, 200);
    const rf = await free.rechnung();
    assert.equal((await free.anfrage('POST', `/api/zahlstatus/${rf.clientId}/erinnerung`)).statusCode, 402);
  } finally {
    delete process.env.TARIFE_DURCHSETZEN;
  }
});

dbTest('Manuelle Erinnerung: senden, einmal am Tag, ohne Adresse, bezahlt', async () => {
  uhrZeit = new Date('2026-12-04T10:00:00Z');
  const f = await neueFirma();
  const an = `manuell-${f.companyId.toLowerCase()}@kunde.test`;
  const r = await f.rechnung({ gesendet: false, kundenMail: an, datum: '2026-12-01' }); // noch nicht fällig: manuell egal
  let a = await f.anfrage('POST', `/api/zahlstatus/${r.clientId}/erinnerung`);
  assert.equal(a.statusCode, 200, a.body);
  assert.equal(a.json().an, an);
  assert.equal(a.json().rechnung.erinnerungen.anzahl, 1);
  const m = outboxAn(an);
  assert.equal(m.length, 1);
  assert.equal(m[0].fromName, 'Muster GmbH über Saldwell');
  assert.equal(m[0].replyTo, 'buero@muster.test');
  assert.equal(m[0].cc, undefined);
  const zeilen = await f.erinnerungsMails(r.id);
  assert.equal(zeilen.length, 1);
  assert.equal(zeilen[0].automatic, 0);
  assert.equal(zeilen[0].created_by, f.userId);
  a = await f.anfrage('POST', `/api/zahlstatus/${r.clientId}/erinnerung`);
  assert.equal(a.statusCode, 409);
  assert.equal(a.json().code, 'already_reminded_today');

  const ohne = await f.rechnung({ gesendet: false });
  a = await f.anfrage('POST', `/api/zahlstatus/${ohne.clientId}/erinnerung`);
  assert.equal(a.statusCode, 422);
  assert.equal(a.json().code, 'no_recipient');
  assert.equal(Number((await f.zeile(ohne.id)).reminder_count), 0);

  const bezahlt = await f.rechnung({ kundenMail: an });
  await f.anfrage('POST', `/api/zahlstatus/${bezahlt.clientId}/bezahlt`, { datum: '2026-12-03' });
  a = await f.anfrage('POST', `/api/zahlstatus/${bezahlt.clientId}/erinnerung`);
  assert.equal(a.json().code, 'already_paid');
});

// ---------- Job ----------

dbTest('Job: überfällige Rechnung löst genau eine Erinnerung aus, Abstand, Höchstzahl, idempotent', async () => {
  const f = await neueFirma({ erinnerungen: { ...AKTIV, kopieAnMich: true } });
  const an = `job-${f.companyId.toLowerCase()}@kunde.test`;
  const r = await f.rechnung({ an }); // fällig 2026-11-20, Erinnerung ab 2026-11-23
  // PDF-Original im Archiv: kommt als Anhang mit
  const pdf = Buffer.from('%PDF-1.7\nTest\n%%EOF\n');
  await inTransaktion(pool, (conn) => dateiAblegen(conn, { companyId: f.companyId, clientId: r.clientId, art: 'pdf', bytes: pdf, sha256: sha256Hex(pdf), dateiname: `${r.nummer}.pdf` }));

  const lauf = (iso) => erinnerungenLauf(pool, { jetzt: new Date(iso), log: { warn() {}, error() {} }, mailer, nurFirmen: firmen });
  await lauf('2026-11-22T12:00:00Z'); // zu früh
  assert.equal(outboxAn(an).length, 0);

  const e1 = await lauf('2026-11-23T06:00:00Z');
  assert.ok(e1.gesendet >= 1);
  assert.equal(outboxAn(an).length, 1);
  const mail = outboxAn(an)[0];
  assert.equal(mail.cc, 'buero@muster.test');
  assert.equal(mail.replyTo, 'buero@muster.test');
  assert.equal(mail.fromName, 'Muster GmbH über Saldwell');
  assert.match(mail.subject, new RegExp(r.nummer));
  assert.match(mail.text, /119,00/);
  assert.match(mail.text, /20\.11\.2026/);
  assert.match(mail.text, /DE89 3704/);
  assert.match(mail.text, /gegenstandslos/);
  assert.equal(mail.attachments.length, 1);
  assert.deepEqual(mail.attachments[0].content, pdf);

  // zweiter Lauf am selben Berliner Tag (auch kurz vor Mitternacht): nichts
  await lauf('2026-11-23T22:30:00Z');
  assert.equal(outboxAn(an).length, 1);
  await lauf('2026-11-29T12:00:00Z'); // erst 6 Tage her
  assert.equal(outboxAn(an).length, 1);

  // nach abstandTage: zweite, und zwei gleichzeitige Läufe schicken nur eine
  await Promise.all([lauf('2026-11-30T08:00:00Z'), lauf('2026-11-30T08:00:00Z')]);
  assert.equal(outboxAn(an).length, 2);

  // Höchstzahl 2 erreicht
  await lauf('2026-12-20T08:00:00Z');
  assert.equal(outboxAn(an).length, 2);

  const z = await f.zeile(r.id);
  assert.equal(Number(z.reminder_count), 2);
  assert.equal(z.last_reminder_at.toISOString(), '2026-11-30T08:00:00.000Z');
  const zeilen = await f.erinnerungsMails(r.id);
  assert.equal(zeilen.length, 2);
  assert.ok(zeilen.every((x) => x.automatic === 1 && x.status === 'gesendet' && x.recipient === an && x.cc === 'buero@muster.test'));
  const [log] = await pool.query("SELECT details FROM archive_log WHERE company_id = ? AND action = 'erinnerung.versendet' ORDER BY seq", [f.companyId]);
  assert.equal(log.length, 2);
  assert.equal(JSON.parse(log[1].details).anzahl, 2);
  assert.equal((await kettePruefen(pool, f.companyId)).ok, true);

  uhrZeit = new Date('2026-12-04T10:00:00Z');
  const e = (await f.anfrage('GET', '/api/zahlstatus')).json().rechnungen.find((x) => x.clientId === r.clientId);
  assert.deepEqual(e.erinnerungen, { anzahl: 2, letzte: '2026-11-30T08:00:00.000Z', pausiert: false, naechste: null });
});

dbTest('Job: bezahlt, pausiert, Storno, nicht versendet, ohne Adresse, inaktiv: keine Erinnerung', async () => {
  const f = await neueFirma({ erinnerungen: AKTIV });
  const inaktiv = await neueFirma({ erinnerungen: { ...AKTIV, aktiv: false } });
  const an = (x) => `${x}-${f.companyId.toLowerCase()}@kunde.test`;
  const bezahlt = await f.rechnung({ an: an('bezahlt') });
  const pausiert = await f.rechnung({ an: an('pausiert') });
  await f.rechnung({ an: an('storno'), kind: 'storno' });
  await f.rechnung({ an: an('nichtgesendet'), gesendet: false, kundenMail: an('nichtgesendet') });
  const ohne = await f.rechnung({ an: null });
  const teil = await f.rechnung({ an: an('teil') });
  await inaktiv.rechnung({ an: an('inaktiv') });

  uhrZeit = new Date('2026-12-01T10:00:00Z');
  assert.equal((await f.anfrage('POST', `/api/zahlstatus/${bezahlt.clientId}/bezahlt`, { datum: '2026-11-25' })).statusCode, 200);
  assert.equal((await f.anfrage('PUT', `/api/zahlstatus/${pausiert.clientId}/erinnerungen`, { pausiert: true })).json().rechnung.erinnerungen.pausiert, true);
  assert.equal((await f.anfrage('POST', `/api/zahlstatus/${teil.clientId}/zahlungen`, { betragCent: 1900, datum: '2026-11-25' })).statusCode, 200);

  const liste = (await f.anfrage('GET', '/api/zahlstatus')).json().rechnungen;
  assert.equal(liste.find((x) => x.clientId === teil.clientId).erinnerungen.naechste, '2026-12-01');

  await erinnerungenLauf(pool, { jetzt: new Date('2026-12-01T10:00:00Z'), log: { warn() {}, error() {} }, mailer, nurFirmen: firmen });
  for (const x of ['bezahlt', 'pausiert', 'storno', 'nichtgesendet', 'inaktiv']) assert.equal(outboxAn(an(x)).length, 0, x);
  assert.equal((await f.erinnerungsMails(ohne.id)).length, 0);
  // Teilzahlung: Erinnerung über den offenen Rest
  const t = outboxAn(an('teil'));
  assert.equal(t.length, 1);
  assert.match(t[0].text, /100,00/);
});

/** Stornorechnung per SQL, die auf die Nummer verweist (reference.number wie shared/lock.js createStorno). */
async function stornoZu(companyId, nummer, { status = 'erstellt', geloescht = false } = {}) {
  const clientId = randomUUID();
  const data = { id: clientId, number: `ST-${nummer}`, kind: 'storno', status, date: '2026-11-25', currency: 'EUR', reference: { number: nummer, date: '2026-11-06' } };
  await pool.query(
    `INSERT INTO invoices (id, company_id, client_id, number, status, kind, issue_date, customer_name, total_gross_cents, data, finalized_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, 'storno', '2026-11-25', 'Kunde AG', -11900, ?, ?, ?)`,
    [ulid(), companyId, clientId, `ST-${nummer}`, status, JSON.stringify(data), status === 'erstellt' ? new Date() : null, geloescht ? new Date() : null]);
}

dbTest('Storno: stornierte Rechnung ist nicht offen, keine Erinnerung, keine Zahlung; Entwurf und andere Firma ändern nichts', async () => {
  const f = await neueFirma({ erinnerungen: AKTIV });
  const andere = await neueFirma({ erinnerungen: AKTIV });
  const an = (x) => `${x}-${f.companyId.toLowerCase()}@kunde.test`;
  const storniert = await f.rechnung({ an: an('storniert') });
  await stornoZu(f.companyId, storniert.nummer);
  const entwurf = await f.rechnung({ an: an('entwurf') });
  await stornoZu(f.companyId, entwurf.nummer, { status: 'entwurf' });
  const geloescht = await f.rechnung({ an: an('geloescht') });
  await stornoZu(f.companyId, geloescht.nummer, { geloescht: true });
  const fremd = await f.rechnung({ an: an('fremd') });
  await stornoZu(andere.companyId, fremd.nummer);

  uhrZeit = new Date('2026-12-01T10:00:00Z');
  const liste = (await f.anfrage('GET', '/api/zahlstatus')).json();
  const s = liste.rechnungen.find((x) => x.clientId === storniert.clientId);
  assert.equal(s.zahlstatus, 'storniert');
  assert.equal(s.offenCents, 0);
  assert.equal(s.tageUeberfaellig, 0);
  assert.equal(s.erinnerungen.naechste, null);
  for (const r of [entwurf, geloescht, fremd]) {
    const x = liste.rechnungen.find((y) => y.clientId === r.clientId);
    assert.equal(x.zahlstatus, 'ueberfaellig', r.nummer);
    assert.equal(x.erinnerungen.naechste, '2026-12-01');
  }
  assert.deepEqual(liste.summen, { offen: { EUR: 3 * 11900 }, ueberfaellig: { EUR: 3 * 11900 } });

  const z = await f.anfrage('POST', `/api/zahlstatus/${storniert.clientId}/zahlungen`, { betragCent: 100, datum: '2026-11-25' });
  assert.equal(z.statusCode, 409);
  assert.equal(z.json().code, 'invoice_cancelled');
  const e = await f.anfrage('POST', `/api/zahlstatus/${storniert.clientId}/erinnerung`, {});
  assert.equal(e.statusCode, 409);
  assert.equal(e.json().code, 'invoice_cancelled');
  // Eintrag nach einer Änderung (Pause) zeigt ebenfalls storniert
  const pause = (await f.anfrage('PUT', `/api/zahlstatus/${storniert.clientId}/erinnerungen`, { pausiert: false })).json();
  assert.equal(pause.rechnung.zahlstatus, 'storniert');

  await erinnerungenLauf(pool, { jetzt: new Date('2026-12-01T10:00:00Z'), log: { warn() {}, error() {} }, mailer, nurFirmen: firmen });
  assert.equal(outboxAn(an('storniert')).length, 0);
  assert.equal((await f.erinnerungsMails(storniert.id)).length, 0);
  assert.equal(Number((await f.zeile(storniert.id)).reminder_count), 0);
  for (const x of ['entwurf', 'geloescht', 'fremd']) assert.equal(outboxAn(an(x)).length, 1, x);
});

dbTest('Job: Versandfehler wird protokolliert, Zähler bleibt, kein zweiter Versuch am selben Tag', async () => {
  const f = await neueFirma({ erinnerungen: AKTIV });
  const an = `fehler-${f.companyId.toLowerCase()}@kunde.test`;
  const r = await f.rechnung({ an });
  let versuche = 0;
  const kaputt = { async send(m) { if (m.to === an) { versuche++; throw new Error('SMTP weg'); } return { messageId: null }; } };
  const log = { warn() {}, error() {} };
  const e = await erinnerungenLauf(pool, { jetzt: new Date('2026-11-24T08:00:00Z'), log, mailer: kaputt, nurFirmen: firmen });
  assert.ok(e.fehler >= 1);
  assert.equal(versuche, 1);
  let z = await f.zeile(r.id);
  assert.equal(Number(z.reminder_count), 0);
  assert.equal(z.last_reminder_at, null);
  const zeilen = await f.erinnerungsMails(r.id);
  assert.equal(zeilen.length, 1);
  assert.equal(zeilen[0].status, 'fehler');
  assert.match(zeilen[0].error, /SMTP weg/);
  await erinnerungenLauf(pool, { jetzt: new Date('2026-11-24T15:00:00Z'), log, mailer: kaputt, nurFirmen: firmen });
  assert.equal(versuche, 1);
  // am nächsten Tag klappt es über den Job-Wrapper für den Zeitplan
  const job = erinnerungenJob(mailer);
  assert.equal(job.name, 'erinnerungen');
  await job.lauf(pool, { jetzt: new Date('2026-11-25T08:00:00Z'), log });
  assert.equal(outboxAn(an).length, 1);
  z = await f.zeile(r.id);
  assert.equal(Number(z.reminder_count), 1);
});

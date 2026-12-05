// Integrationstests Mahnungen (Phase G, Teil 4) gegen eine echte MySQL/MariaDB.
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
// request.konto setzt ein eigener onRequest-Hook aus den Test-Headern x-test-firma und x-test-rolle.
// Jobs laufen mit fester Uhr und createMemoryMailer; gezählt werden nur Mails der eigenen Testfirmen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { inTransaktion } from '../daten/repo.js';
import { createMemoryMailer } from '../mail/index.js';
import { festschreiben } from '../archiv/festschreiben.js';
import { pruefen as kettePruefen } from '../archiv/kette.js';
import { schutzEinrichten } from '../archiv/schutz.js';
import { zahlungPlugin, erinnerungenLauf } from '../zahlung/index.js';
import { mahnungPlugin, mahnungenLauf, mahnungenJob } from '../mahnung/index.js';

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
const still = { warn() {}, error() {} };

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 8 });
  await schutzEinrichten(pool, {});
  app = await buildApp({ logger: false, konto: false });
  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);
  app.addHook('onRequest', async (request) => {
    const id = request.headers['x-test-firma'];
    const k = (typeof id === 'string' && konten.get(id)) || null;
    const rolle = request.headers['x-test-rolle'];
    request.konto = k && typeof rolle === 'string' ? { ...k, company: { ...k.company, role: rolle } } : k;
  });
  await app.register(zahlungPlugin, { pool, mailer, uhr: () => uhrZeit });
  await app.register(mahnungPlugin, { pool, mailer, uhr: () => uhrZeit });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  if (firmen.length) {
    const conn = await pool.getConnection();
    try {
      await conn.query('SET @saldwell_aufbewahrung_abgelaufen = 1');
      for (const t of ['dunning_notices', 'invoice_payments', 'mail_sends', 'archive_log', 'invoice_documents', 'number_gap_notes', 'number_series', 'invoices', 'audit_log', 'company_members']) {
        await conn.query(`DELETE FROM ${t} WHERE company_id IN (?)`, [firmen]);
      }
      await conn.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
      if (nutzer.length) await conn.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
    } finally {
      conn.destroy();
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

const FIRMA = { name: 'Muster GmbH', email: 'buero@muster.test', street: 'Hauptstr. 1', zip: '10115', city: 'Berlin', bank: 'Sparkasse', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX', taxId: '12/345/67890' };
const ERINNERUNGEN = { aktiv: true, tageNachFaelligkeit: 3, abstandTage: 7, maxAnzahl: 2, kopieAnMich: false };
const MAHNUNGEN = { aktiv: true, stufen: [{ tage: 7, gebuehrCents: 0 }, { tage: 14, gebuehrCents: 0 }, { tage: 14, gebuehrCents: 0 }] };

async function neueFirma({ plan = 'pro', erinnerungen = ERINNERUNGEN, mahnungen = MAHNUNGEN } = {}) {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `mahnung-${userId.toLowerCase()}@example.test`, new Date(), 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan, settings, plus_settings, pro_settings) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [companyId, userId, 'Muster GmbH', plan, JSON.stringify({ company: FIRMA }),
      erinnerungen ? JSON.stringify({ erinnerungen }) : null,
      JSON.stringify({ datev: { beraternummer: '1234567' }, ...(mahnungen ? { mahnungen } : {}) })]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  nutzer.push(userId);
  firmen.push(companyId);
  konten.set(companyId, {
    user: { id: userId, email: 'x@example.test', locale: 'de', emailVerified: true },
    company: { id: companyId, name: 'Muster GmbH', plan, role: 'owner' },
  });
  const anfrage = (method, url, payload, rolle) => app.inject({
    method, url, payload, headers: { 'x-test-firma': companyId, ...(rolle ? { 'x-test-rolle': rolle } : {}) },
  });
  let nr = 0;

  /** Rechnung per SQL, abgeschlossen, festgeschrieben, über Saldwell versendet (fällig 20.11.2026). */
  async function rechnung({ kunde = 'Kunde AG', an = 'kunde@kunde.test', gesendet = true } = {}) {
    const id = ulid();
    const clientId = randomUUID();
    const nummer = `RE-2026-${String(++nr).padStart(3, '0')}-${companyId.slice(-4)}`;
    const data = {
      id: clientId, number: nummer, kind: 'invoice', status: 'erstellt', date: '2026-11-06', currency: 'EUR', paymentDays: 14,
      customer: { name: kunde, street: 'Weg 2', zip: '20095', city: 'Hamburg', country: 'DE' },
      items: [{ description: 'Beratung', quantity: '1', unit: 'HUR', unitPrice: '100,00', taxType: 'S19' }],
      snapshot: { company: FIRMA, kleinunternehmer: false, design: null },
    };
    await pool.query(
      `INSERT INTO invoices (id, company_id, client_id, number, status, kind, issue_date, customer_name, total_gross_cents, data, finalized_at, created_by, sent_at)
       VALUES (?, ?, ?, ?, 'erstellt', 'invoice', '2026-11-06', ?, 11900, ?, ?, ?, ?)`,
      [id, companyId, clientId, nummer, kunde, JSON.stringify(data), new Date(), userId, gesendet ? new Date('2026-11-06T09:00:00Z') : null]);
    await inTransaktion(pool, (conn) => festschreiben(conn, { companyId, userId, invoiceId: id, data, settings: { company: FIRMA }, jetzt: new Date() }));
    if (gesendet && an) {
      await pool.query(
        `INSERT INTO mail_sends (id, company_id, kind, invoice_id, recipient, subject, status, automatic, created_at)
         VALUES (?, ?, 'rechnung', ?, ?, 'Rechnung', 'gesendet', 0, ?)`,
        [ulid(), companyId, id, an, new Date('2026-11-06T09:00:00Z')]);
    }
    return { id, clientId, nummer };
  }
  const zeile = async (id) => (await pool.query('SELECT * FROM invoices WHERE id = ?', [id]))[0][0];
  const notices = async (id) => (await pool.query('SELECT * FROM dunning_notices WHERE company_id = ? AND invoice_id = ? ORDER BY level', [companyId, id]))[0];
  const mails = async (id, kind) => (await pool.query('SELECT * FROM mail_sends WHERE company_id = ? AND invoice_id = ? AND kind = ? ORDER BY created_at, id', [companyId, id, kind]))[0];
  return { userId, companyId, anfrage, rechnung, zeile, notices, mails };
}

const lauf = (iso) => mahnungenLauf(pool, { jetzt: new Date(iso), log: still, mailer, nurFirmen: firmen });
const erinnern = (iso) => erinnerungenLauf(pool, { jetzt: new Date(iso), log: still, mailer, nurFirmen: firmen });
const mahnMails = (nummer) => mailer.outbox.filter((m) => m.subject.includes(nummer) && /Mahnung/.test(m.subject));

dbTest('ohne Anmeldung 401', async () => {
  for (const [method, url] of [['GET', '/api/mahnungen'], ['GET', '/api/mahnungen/einstellungen'], ['PUT', '/api/mahnungen/einstellungen'], ['POST', `/api/mahnungen/${randomUUID()}`]]) {
    assert.equal((await app.inject({ method, url, payload: {} })).statusCode, 401, url);
  }
});

dbTest('Ablauf: Erinnerungen, Stufe 1, nicht doppelt, Stufe 2, bezahlt, dann keine Mahnung mehr', async () => {
  const f = await neueFirma();
  const r = await f.rechnung(); // Kunde AG: Geschäftskunde, 119,00 €, fällig 20.11.2026

  // Erinnerungen laufen: 23.11. und 30.11.
  await erinnern('2026-11-23T10:00:00Z');
  await erinnern('2026-11-30T10:00:00Z');
  assert.equal(Number((await f.zeile(r.id)).reminder_count), 2);

  // Mahnung erst 7 Tage nach der letzten Erinnerung
  await lauf('2026-12-01T10:00:00Z');
  await lauf('2026-12-06T10:00:00Z');
  assert.equal((await f.notices(r.id)).length, 0);

  let e = await lauf('2026-12-07T08:00:00Z');
  assert.ok(e.gesendet >= 1);
  let n = await f.notices(r.id);
  assert.equal(n.length, 1);
  assert.equal(Number(n[0].level), 1);
  // Zahlungsziel nur auf der Rechnung: erst diese Mahnung begründet den Verzug (§ 286 Abs. 1 und 3 BGB),
  // also noch keine Zinsen und keine Pauschale
  assert.equal(Number(n[0].open_cents), 11900);
  assert.equal(Number(n[0].interest_cents), 0);
  assert.equal(n[0].interest_from, null);
  assert.equal(Number(n[0].flat_fee_cents), 0);
  assert.equal(Number(n[0].total_cents), 11900);
  assert.equal(String(n[0].pay_until), '2026-12-14');
  assert.equal(Number(n[0].automatic), 1);
  let z = await f.zeile(r.id);
  assert.equal(Number(z.dunning_level), 1);

  // Mail mit zwei Anhängen: Mahnung und Rechnung
  const m1 = mahnMails(r.nummer);
  assert.equal(m1.length, 1);
  assert.equal(m1[0].to, 'kunde@kunde.test');
  assert.equal(m1[0].subject, `1. Mahnung zur Rechnung ${r.nummer}`);
  assert.equal(m1[0].attachments.length, 2);
  for (const a of m1[0].attachments) assert.equal(a.content.subarray(0, 4).toString(), '%PDF');
  assert.match(m1[0].attachments[0].filename, /^Mahnung-1-/);
  assert.match(m1[0].text, /119,00/);
  const ms = await f.mails(r.id, 'mahnung');
  assert.equal(ms.length, 1);
  assert.equal(ms[0].status, 'gesendet');
  assert.equal(ms[0].id, n[0].mail_send_id);

  // gleicher Tag: kein zweites Mal
  e = await lauf('2026-12-07T20:00:00Z');
  assert.equal((await f.notices(r.id)).length, 1);
  assert.equal(mahnMails(r.nummer).length, 1);

  // keine Erinnerung mehr nach der ersten Mahnung (Zahlstatus zeigt Mahnstufe)
  const zs = (await f.anfrage('GET', '/api/zahlstatus')).json().rechnungen.find((x) => x.clientId === r.clientId);
  assert.equal(zs.mahnstufe, 1);
  assert.equal(zs.erinnerungen.naechste, null);

  // Stufe 2 erst 14 Tage später
  await lauf('2026-12-20T10:00:00Z');
  assert.equal((await f.notices(r.id)).length, 1);
  await lauf('2026-12-21T10:00:00Z');
  n = await f.notices(r.id);
  assert.equal(n.length, 2);
  assert.equal(Number(n[1].level), 2);
  // Verzug ab 08.12. (Tag nach der ersten Mahnung) bis 21.12. = 14 Tage: 11900 × 14 × 1052 / 3650000 = 48,02 → 48
  assert.equal(Number(n[1].interest_cents), 48);
  assert.equal(String(n[1].interest_from), '2026-12-08');
  assert.equal(Number(n[1].flat_fee_cents), 4000);
  assert.equal(mahnMails(r.nummer).at(-1).subject, `2. Mahnung zur Rechnung ${r.nummer}`);

  // Detail und PDFs
  const d = (await f.anfrage('GET', `/api/mahnungen/${r.clientId}`)).json();
  assert.equal(d.stufe, 2);
  assert.equal(d.verlauf.length, 2);
  assert.equal(d.verlauf[0].an, 'kunde@kunde.test');
  assert.equal(d.naechste.stufe, 3);
  assert.equal(d.naechste.ab, '2027-01-04');
  assert.equal(d.geschaeftskunde, true);
  const pdf = await f.anfrage('GET', `/api/mahnungen/${r.clientId}/${n[1].id}/pdf`);
  assert.equal(pdf.statusCode, 200);
  assert.equal(pdf.headers['content-type'], 'application/pdf');
  assert.equal(pdf.rawPayload.subarray(0, 4).toString(), '%PDF');
  assert.ok(pdf.rawPayload.equals(mahnMails(r.nummer).at(-1).attachments[0].content), 'PDF der Mahnung wie verschickt');
  const vorschau = await f.anfrage('GET', `/api/mahnungen/${r.clientId}/vorschau.pdf?sprache=en`);
  assert.equal(vorschau.statusCode, 200);
  assert.equal(vorschau.rawPayload.subarray(0, 4).toString(), '%PDF');

  // bezahlt: keine Mahnung mehr
  uhrZeit = new Date('2026-12-28T10:00:00Z');
  assert.equal((await f.anfrage('POST', `/api/zahlstatus/${r.clientId}/bezahlt`, {})).statusCode, 200);
  await lauf('2027-01-10T10:00:00Z');
  assert.equal((await f.notices(r.id)).length, 2);
  assert.equal((await f.anfrage('POST', `/api/mahnungen/${r.clientId}`, {})).json().code, 'already_paid');
  const liste = (await f.anfrage('GET', '/api/mahnungen')).json();
  assert.equal(liste.rechnungen.find((x) => x.clientId === r.clientId), undefined);

  // Protokoll-Kette intakt
  assert.equal((await kettePruefen(pool, f.companyId)).ok, true);
  z = await f.zeile(r.id);
  assert.equal(Number(z.dunning_level), 2);
});

dbTest('Job: nur aktiv, nur versendet, nicht pausiert, Tarif, Job-Objekt', async () => {
  const aus = await neueFirma({ mahnungen: { ...MAHNUNGEN, aktiv: false }, erinnerungen: null });
  const ra = await aus.rechnung();
  const f = await neueFirma({ erinnerungen: null });
  const nichtVersendet = await f.rechnung({ gesendet: false });
  const pausiert = await f.rechnung();
  assert.equal((await f.anfrage('PUT', `/api/mahnungen/${pausiert.clientId}/pause`, { pausiert: true })).json().pausiert, true);
  const normal = await f.rechnung();
  const job = mahnungenJob(mailer);
  assert.equal(job.name, 'mahnungen');
  await job.lauf(pool, { jetzt: new Date('2026-11-27T10:00:00Z'), log: still });
  assert.equal((await aus.notices(ra.id)).length, 0);
  assert.equal((await f.notices(nichtVersendet.id)).length, 0);
  assert.equal((await f.notices(pausiert.id)).length, 0);
  // Erinnerungen aus: 7 Tage nach Fälligkeit (27.11.)
  assert.equal((await f.notices(normal.id)).length, 1);
});

dbTest('manuell: Verbraucher, Stufe 1 ohne Zinsen, Stufe 2 mit Zinsen ab dem Tag nach der ersten Mahnung, Erinnerungen danach aus', async () => {
  const f = await neueFirma();
  const r = await f.rechnung({ kunde: 'Erika Muster', an: null }); // keine Adresse bekannt
  uhrZeit = new Date('2026-12-04T10:00:00Z');
  let a = await f.anfrage('POST', `/api/mahnungen/${r.clientId}`, {});
  assert.equal(a.statusCode, 422);
  assert.equal(a.json().code, 'no_recipient');
  assert.equal(Number((await f.zeile(r.id)).dunning_level), 0);
  assert.equal((await f.anfrage('POST', `/api/mahnungen/${r.clientId}`, { an: 'kaputt' })).statusCode, 400);
  // Steuerberater darf nicht schreiben
  a = await f.anfrage('POST', `/api/mahnungen/${r.clientId}`, { an: 'erika@kunde.test' }, 'accountant');
  assert.equal(a.statusCode, 403);
  assert.equal(a.json().code, 'read_only');
  assert.equal((await f.anfrage('GET', `/api/mahnungen/${r.clientId}`, undefined, 'accountant')).statusCode, 200);

  // Vorlage für den Dialog (füllt das Nachrichtenfeld vor); Steuerberater darf sie lesen
  const v = await f.anfrage('GET', `/api/mahnungen/${r.clientId}/vorlage?sprache=de`, undefined, 'accountant');
  assert.equal(v.statusCode, 200, v.body);
  assert.equal(v.json().an, '');
  assert.equal(v.json().sprache, 'de');
  assert.equal(v.json().stufe, 1);
  assert.match(v.json().betreff, /^1\. Mahnung zur Rechnung /);
  assert.match(v.json().nachricht, /^Sehr geehrte Damen und Herren,\n\n[\s\S]*Mit freundlichen Grüßen\n/);
  assert.equal((await f.anfrage('GET', `/api/mahnungen/${r.clientId}/vorlage?sprache=xx`)).statusCode, 400);

  a = await f.anfrage('POST', `/api/mahnungen/${r.clientId}`, { an: 'erika@kunde.test', nachricht: 'Bitte melden Sie sich.', sprache: 'de' });
  assert.equal(a.statusCode, 200, a.body);
  assert.equal(a.json().stufe, 1);
  assert.equal(a.json().rechnung.geschaeftskunde, false);
  let n = await f.notices(r.id);
  assert.equal(Number(n[0].interest_cents), 0);
  assert.equal(Number(n[0].flat_fee_cents), 0);
  assert.equal(Number(n[0].total_cents), 11900);
  assert.equal(Number(n[0].automatic), 0);
  const mail = mailer.outbox.filter((m) => m.to === 'erika@kunde.test').at(-1);
  assert.equal(mail.attachments.length, 2);
  assert.match(mail.text, /Bitte melden Sie sich\./);

  // gleicher Tag: 409
  a = await f.anfrage('POST', `/api/mahnungen/${r.clientId}`, { an: 'erika@kunde.test' });
  assert.equal(a.json().code, 'already_dunned_today');

  // Erinnerungen laufen nicht mehr (reminder_count 0, wäre sonst dran)
  await erinnern('2026-12-05T10:00:00Z');
  assert.equal((await f.mails(r.id, 'erinnerung')).length, 0);

  // Stufe 2 am 18.12.: Zinsen 05.12. bis 18.12. = 14 Tage × 6,52 %: 11900 × 14 × 652 / 3650000 = 29,76 → 30
  uhrZeit = new Date('2026-12-18T10:00:00Z');
  const vorab = (await f.anfrage('GET', `/api/mahnungen/${r.clientId}`)).json();
  assert.equal(vorab.naechste.zinsen, 30);
  assert.equal(vorab.naechste.satzBp, 652);
  assert.equal(vorab.naechste.pauschale, 0);
  a = await f.anfrage('POST', `/api/mahnungen/${r.clientId}`, { an: 'erika@kunde.test' });
  assert.equal(a.statusCode, 200, a.body);
  n = await f.notices(r.id);
  assert.equal(Number(n[1].interest_cents), 30);
  assert.equal(String(n[1].interest_from), '2026-12-05');
  assert.equal(Number(n[1].total_cents), 11930);
});

dbTest('Einstellungen: nur $.mahnungen, Prüfung, Steuerberater nur lesen, Liste', async () => {
  const f = await neueFirma({ mahnungen: null });
  let a = await f.anfrage('GET', '/api/mahnungen/einstellungen');
  assert.equal(a.json().mahnungen.aktiv, false);
  assert.equal(a.json().funktionen.mahnungen, true);
  a = await f.anfrage('PUT', '/api/mahnungen/einstellungen', { aktiv: true, zahlungszielTage: 10, stufen: [{ tage: 3 }, {}, { gebuehrCents: 300 }] });
  assert.equal(a.statusCode, 200, a.body);
  assert.equal(a.json().mahnungen.zahlungszielTage, 10);
  assert.equal(a.json().mahnungen.stufen[2].gebuehrCents, 300);
  const [[c]] = await pool.query('SELECT pro_settings FROM companies WHERE id = ?', [f.companyId]);
  const pro = typeof c.pro_settings === 'string' ? JSON.parse(c.pro_settings) : c.pro_settings;
  assert.deepEqual(pro.datev, { beraternummer: '1234567' });
  assert.equal(pro.mahnungen.aktiv, true);
  assert.equal((await f.anfrage('PUT', '/api/mahnungen/einstellungen', { zahlungszielTage: 0 })).statusCode, 400);
  assert.equal((await f.anfrage('PUT', '/api/mahnungen/einstellungen', { aktiv: false }, 'accountant')).statusCode, 403);

  const r = await f.rechnung();
  uhrZeit = new Date('2026-12-04T10:00:00Z');
  const liste = (await f.anfrage('GET', '/api/mahnungen')).json();
  const e = liste.rechnungen.find((x) => x.clientId === r.clientId);
  assert.equal(e.mahnstufe, 0);
  assert.equal(e.offenCents, 11900);
  assert.equal(e.tageUeberfaellig, 14);
  assert.equal(e.naechste.stufe, 1);
  assert.equal(e.geschaeftskunde, true);
  assert.equal((await f.anfrage('GET', `/api/mahnungen/${randomUUID()}`)).statusCode, 404);
});

/** Stornorechnung per SQL, die auf die Nummer verweist (reference.number wie shared/lock.js createStorno). */
async function stornoZu(companyId, nummer, { status = 'erstellt' } = {}) {
  const clientId = randomUUID();
  const data = { id: clientId, number: `ST-${nummer}`, kind: 'storno', status, date: '2026-11-25', currency: 'EUR', reference: { number: nummer, date: '2026-11-06' } };
  await pool.query(
    `INSERT INTO invoices (id, company_id, client_id, number, status, kind, issue_date, customer_name, total_gross_cents, data, finalized_at)
     VALUES (?, ?, ?, ?, ?, 'storno', '2026-11-25', 'Kunde AG', -11900, ?, ?)`,
    [ulid(), companyId, clientId, `ST-${nummer}`, status, JSON.stringify(data), status === 'erstellt' ? new Date() : null]);
}

dbTest('Storno: stornierte Rechnung wird nie gemahnt, Storno-Entwurf und Storno anderer Firma ändern nichts', async () => {
  const f = await neueFirma({ erinnerungen: null });
  const andere = await neueFirma({ erinnerungen: null });
  const storniert = await f.rechnung();
  await stornoZu(f.companyId, storniert.nummer);
  const entwurf = await f.rechnung();
  await stornoZu(f.companyId, entwurf.nummer, { status: 'entwurf' });
  const fremd = await f.rechnung();
  await stornoZu(andere.companyId, fremd.nummer);

  uhrZeit = new Date('2026-11-27T10:00:00Z');
  const liste = (await f.anfrage('GET', '/api/mahnungen')).json().rechnungen.map((x) => x.clientId);
  assert.ok(!liste.includes(storniert.clientId));
  assert.ok(liste.includes(entwurf.clientId));
  assert.ok(liste.includes(fremd.clientId));

  const d = (await f.anfrage('GET', `/api/mahnungen/${storniert.clientId}`)).json();
  assert.equal(d.zahlstatus, 'storniert');
  assert.equal(d.offenCents, 0);
  assert.equal(d.naechste, null);
  const p = await f.anfrage('POST', `/api/mahnungen/${storniert.clientId}`, {});
  assert.equal(p.statusCode, 409);
  assert.equal(p.json().code, 'invoice_cancelled');
  const v = await f.anfrage('GET', `/api/mahnungen/${storniert.clientId}/vorschau.pdf`);
  assert.equal(v.statusCode, 409);
  assert.equal(v.json().code, 'invoice_cancelled');

  await lauf('2026-11-27T10:00:00Z');
  assert.equal((await f.notices(storniert.id)).length, 0);
  assert.equal(mahnMails(storniert.nummer).length, 0);
  assert.equal(Number((await f.zeile(storniert.id)).dunning_level), 0);
  assert.equal((await f.notices(entwurf.id)).length, 1);
  assert.equal((await f.notices(fremd.id)).length, 1);
});

// Integrationstests der Festschreibung (TP15) gegen eine echte MySQL/MariaDB.
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
// Beweisen die Unveränderbarkeit: Nach der Festschreibung erkennt pruefen()
// jede Änderung an Rechnungsdaten, Originalen und Protokoll per SQL.
// Manipulation und Aufräumen laufen auf einer eigenen Verbindung mit
// @saldwell_aufbewahrung_abgelaufen = 1, damit die Tests mit und ohne Trigger (schutz.js) laufen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { inTransaktion } from '../daten/repo.js';
import { sha256Hex, kanonischesJson } from '../archiv/kanonisch.js';
import * as kette from '../archiv/kette.js';
import { festschreiben, nachholen, pruefen, originalBytes } from '../archiv/festschreiben.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

let pool;
const firmen = [];
const nutzer = [];

/** Führt fn(conn) auf einer eigenen Verbindung mit gelockertem Schutz aus (nur Tests). */
async function ohneSchutz(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.query('SET @saldwell_aufbewahrung_abgelaufen = 1');
    return await fn(conn);
  } finally {
    try { await conn.query('SET @saldwell_aufbewahrung_abgelaufen = NULL'); } finally { conn.release(); }
  }
}

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 6 });
});

after(async () => {
  if (SKIP) return;
  if (firmen.length) {
    await ohneSchutz(async (c) => {
      const f = firmen;
      await c.query('DELETE FROM archive_log WHERE company_id IN (?)', [f]);
      await c.query('DELETE FROM invoice_documents WHERE company_id IN (?)', [f]);
      await c.query('DELETE FROM number_gap_notes WHERE company_id IN (?)', [f]);
      await c.query('DELETE FROM number_series WHERE company_id IN (?)', [f]);
      await c.query('DELETE FROM invoices WHERE company_id IN (?)', [f]);
      await c.query('DELETE FROM audit_log WHERE company_id IN (?)', [f]);
      await c.query('DELETE FROM company_members WHERE company_id IN (?)', [f]);
      await c.query('DELETE FROM companies WHERE id IN (?)', [f]);
      if (nutzer.length) await c.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
    });
  }
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

/** Legt Nutzer + Firma direkt per SQL an. */
async function neueFirma(settings = null) {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `archiv-${userId.toLowerCase()}@example.test`, new Date(), 'x']);
  nutzer.push(userId);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan, settings) VALUES (?, ?, ?, ?, ?)',
    [companyId, userId, 'Testfirma Archiv', 'plus', settings ? JSON.stringify(settings) : null]);
  firmen.push(companyId);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  return { userId, companyId };
}

function rechnungsDaten(over = {}) {
  const id = over.id ?? randomUUID();
  return {
    id, number: 'RE-2026-0001', kind: 'invoice', status: 'erstellt', date: '2026-12-01', currency: 'EUR',
    customer: { name: 'Muster GmbH', street: 'Hauptstr. 1', zip: '10115', city: 'Berlin', country: 'DE' },
    items: [{ description: 'Beratung äöü', quantity: '2', unitPrice: '100,00', unit: 'HUR', taxType: 'S19' }],
    lockedAt: 1764583200000,
    snapshot: { company: { name: 'Testfirma Archiv' }, kleinunternehmer: false, design: null },
    updatedAt: 1764583200000,
    ...over,
  };
}

/** Speichert eine Rechnung direkt per SQL (wie der Abschluss in server/daten), noch ohne Festschreibung. */
async function rechnungSpeichern(f, data, { finalizedAt = new Date() } = {}) {
  const id = ulid();
  const status = data.status === 'erstellt' ? 'erstellt' : 'entwurf';
  await pool.query(
    `INSERT INTO invoices (id, company_id, client_id, number, status, kind, issue_date, customer_name, currency,
                           total_gross_cents, data, source, version, finalized_at, created_by)
     VALUES (?, ?, ?, ?, ?, 'invoice', ?, ?, 'EUR', 23800, ?, 'app', 1, ?, ?)`,
    [id, f.companyId, data.id, data.number?.trim() || null, status, data.date, data.customer.name,
      JSON.stringify(data), status === 'erstellt' ? finalizedAt : null, f.userId],
  );
  return id;
}

/** Abschluss wie in der App: Zeile speichern und in derselben Transaktion festschreiben. */
async function abschliessen(f, data, settings = null) {
  const invoiceId = await rechnungSpeichern(f, data);
  const r = await inTransaktion(pool, (conn) =>
    festschreiben(conn, { companyId: f.companyId, userId: f.userId, invoiceId, data, settings, jetzt: new Date() }));
  return { invoiceId, ...r };
}

async function zeile(invoiceId) {
  const [[z]] = await pool.query('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
  return z;
}

async function triggerAktiv() {
  const [z] = await pool.query(
    "SELECT COUNT(*) AS n FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() AND TRIGGER_NAME LIKE 'saldwell\\_%'");
  return Number(z[0].n) > 0;
}

// ---------- Festschreiben ----------

dbTest('festschreiben: Nummer, Prüfsumme, JSON-Original und Protokoll', async () => {
  const f = await neueFirma();
  const data = rechnungsDaten();
  const r = await abschliessen(f, data);
  const bytes = originalBytes(data);
  assert.equal(r.sha256, sha256Hex(bytes));
  assert.equal(r.nummer, 'RE-2026-0001');
  assert.deepEqual({ serie: r.nummernkreis.serie, seq: r.nummernkreis.seq, luecken: r.nummernkreis.luecken },
    { serie: 'RE-2026-{NR}', seq: 1, luecken: [] });

  const z = await zeile(r.invoiceId);
  assert.equal(z.final_number, 'RE-2026-0001');
  assert.equal(z.content_sha256, r.sha256);
  assert.equal(z.status, 'erstellt');

  const [docs] = await pool.query('SELECT * FROM invoice_documents WHERE invoice_id = ?', [r.invoiceId]);
  assert.equal(docs.length, 1);
  const d = docs[0];
  assert.equal(d.company_id, f.companyId);
  assert.equal(d.kind, 'json');
  assert.equal(d.filename, 'RE-2026-0001.json');
  assert.equal(d.mime, 'application/json');
  assert.equal(d.size, bytes.length);
  assert.equal(d.sha256, r.sha256);
  assert.equal(d.created_by, f.userId);
  assert.ok(Buffer.compare(d.content, bytes) === 0, 'Original byte-gleich');
  assert.equal(sha256Hex(d.content), z.content_sha256);
  assert.equal(d.content.toString('utf8'), kanonischesJson(data));

  const eintraege = await kette.liste(pool, f.companyId, { limit: 10 });
  assert.equal(eintraege.length, 1);
  assert.equal(eintraege[0].seq, 1);
  assert.equal(eintraege[0].action, 'rechnung.festgeschrieben');
  assert.equal(eintraege[0].invoiceId, r.invoiceId);
  assert.equal(eintraege[0].userId, f.userId);
  assert.equal(eintraege[0].prevSha256, kette.NULL_HASH);
  assert.deepEqual(eintraege[0].details, { nummer: 'RE-2026-0001', sha256: r.sha256, serie: 'RE-2026-{NR}', seq: 1 });

  assert.deepEqual(await kette.pruefen(pool, f.companyId), { ok: true, eintraege: 1, fehler: [] });
  const p = await pruefen(pool, f.companyId);
  assert.deepEqual(p, { ok: true, rechnungen: 1, dokumente: 1, kette: { ok: true, eintraege: 1 }, fehler: [] });
});

dbTest('festschreiben: doppelte Nummer 409 number_taken, nichts geschrieben', async () => {
  const f = await neueFirma();
  await abschliessen(f, rechnungsDaten({ number: 'RE-2026-0001' }));
  for (const nummer of ['RE-2026-0001', ' re-2026-0001 ']) {
    const data = rechnungsDaten({ number: nummer });
    const invoiceId = await rechnungSpeichern(f, data);
    await assert.rejects(
      inTransaktion(pool, (conn) => festschreiben(conn, { companyId: f.companyId, userId: f.userId, invoiceId, data, jetzt: new Date() })),
      (err) => err.statusCode === 409 && err.code === 'number_taken',
    );
    const z = await zeile(invoiceId);
    assert.equal(z.content_sha256, null);
    assert.equal(z.final_number, null);
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM invoice_documents WHERE invoice_id = ?', [invoiceId]);
    assert.equal(Number(n), 0);
  }
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM archive_log WHERE company_id = ?', [f.companyId]);
  assert.equal(Number(n), 1, 'kein Protokolleintrag für die abgelehnten Versuche');
});

dbTest('festschreiben: zweimal oder als Entwurf geht nicht, fremde Firma auch nicht', async () => {
  const f = await neueFirma();
  const data = rechnungsDaten({ number: 'RE-2026-0001' });
  const r = await abschliessen(f, data);
  await assert.rejects(
    inTransaktion(pool, (conn) => festschreiben(conn, { companyId: f.companyId, invoiceId: r.invoiceId, data: { ...data, number: 'RE-2026-0009' } })),
    (err) => err.statusCode === 409 && err.code === 'not_finalizable',
  );
  const entwurf = rechnungsDaten({ number: 'RE-2026-0002', status: 'entwurf' });
  const entwurfId = await rechnungSpeichern(f, entwurf);
  await assert.rejects(
    inTransaktion(pool, (conn) => festschreiben(conn, { companyId: f.companyId, invoiceId: entwurfId, data: entwurf })),
    (err) => err.code === 'not_finalizable',
  );
  const andere = await neueFirma();
  const fremd = rechnungsDaten({ number: 'RE-2026-0003' });
  const fremdId = await rechnungSpeichern(f, fremd);
  await assert.rejects(
    inTransaktion(pool, (conn) => festschreiben(conn, { companyId: andere.companyId, invoiceId: fremdId, data: fremd })),
    (err) => err.code === 'not_finalizable',
  );
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM archive_log WHERE company_id = ?', [andere.companyId]);
  assert.equal(Number(n), 0);
});

dbTest('festschreiben: Lücke im Nummernkreis wird protokolliert, Kette bleibt gültig', async () => {
  const f = await neueFirma({ numberFormat: { pattern: 'AR{JJ}-{NR}', digits: 3 } });
  const settings = { numberFormat: { pattern: 'AR{JJ}-{NR}', digits: 3 } };
  await abschliessen(f, rechnungsDaten({ number: 'AR26-001' }), settings);
  const r = await abschliessen(f, rechnungsDaten({ number: 'AR26-004' }), settings);
  assert.equal(r.nummernkreis.serie, 'AR26-{NR}');
  assert.deepEqual(r.nummernkreis.luecken, [2, 3]);
  const eintraege = await kette.liste(pool, f.companyId);
  assert.deepEqual(eintraege.map((e) => [e.seq, e.action]),
    [[3, 'nummernkreis.luecke'], [2, 'rechnung.festgeschrieben'], [1, 'rechnung.festgeschrieben']]);
  assert.deepEqual(eintraege[0].details, { serie: 'AR26-{NR}', fehlend: [2, 3] });
  assert.equal(eintraege[1].prevSha256, eintraege[2].sha256);
  assert.equal(eintraege[0].prevSha256, eintraege[1].sha256);
  // Seitenweise lesen
  assert.deepEqual((await kette.liste(pool, f.companyId, { vorSeq: 3, limit: 1 })).map((e) => e.seq), [2]);
  assert.equal((await pruefen(pool, f.companyId)).ok, true);
});

dbTest('gleichzeitige Festschreibungen: Kette lückenlos', async () => {
  const f = await neueFirma();
  await Promise.all([1, 2, 3, 4, 5].map((i) => abschliessen(f, rechnungsDaten({ number: `RE-2026-000${i}` }))));
  const k = await kette.pruefen(pool, f.companyId);
  assert.deepEqual(k, { ok: true, eintraege: k.eintraege, fehler: [] });
  assert.ok(k.eintraege >= 5);
  const p = await pruefen(pool, f.companyId);
  assert.equal(p.ok, true, JSON.stringify(p.fehler));
  assert.equal(p.rechnungen, 5);
});

// ---------- Unveränderbarkeit: Manipulation per SQL wird erkannt ----------

dbTest('Trigger (falls eingerichtet) blockieren Änderungen ohne Sitzungsvariable', async (t) => {
  if (!(await triggerAktiv())) { t.skip('keine Trigger in dieser Datenbank'); return; }
  const f = await neueFirma();
  const r = await abschliessen(f, rechnungsDaten());
  await assert.rejects(pool.query("UPDATE invoices SET data = JSON_SET(data, '$.number', 'X') WHERE id = ?", [r.invoiceId]), /GoBD/);
  await assert.rejects(pool.query("UPDATE invoice_documents SET content = 'x' WHERE invoice_id = ?", [r.invoiceId]), /GoBD/);
  await assert.rejects(pool.query("UPDATE archive_log SET details = 'x' WHERE company_id = ?", [f.companyId]), /GoBD/);
  await assert.rejects(pool.query('DELETE FROM archive_log WHERE company_id = ?', [f.companyId]), /GoBD/);
  assert.equal((await pruefen(pool, f.companyId)).ok, true);
});

/** Firma mit zwei festgeschriebenen Rechnungen; gibt die Prüfung vorher zurück. */
async function archivMitZweiRechnungen() {
  const f = await neueFirma();
  const a = await abschliessen(f, rechnungsDaten({ number: 'RE-2026-0001' }));
  const dataB = rechnungsDaten({ number: 'RE-2026-0002' });
  const b = await abschliessen(f, dataB);
  const vorher = await pruefen(pool, f.companyId);
  assert.equal(vorher.ok, true, JSON.stringify(vorher.fehler));
  assert.equal(vorher.rechnungen, 2);
  return { f, a, b, dataB };
}

dbTest('Manipulation invoices.data wird erkannt und genau zugeordnet', async () => {
  const { f, b, dataB } = await archivMitZweiRechnungen();
  const [[{ data: original }]] = await pool.query('SELECT data FROM invoices WHERE id = ?', [b.invoiceId]);
  await ohneSchutz((c) => c.query("UPDATE invoices SET data = JSON_SET(data, '$.items[0].unitPrice', '1,00') WHERE id = ?", [b.invoiceId]));

  const p = await pruefen(pool, f.companyId);
  assert.equal(p.ok, false);
  assert.deepEqual(p.fehler, [{
    art: 'rechnung', clientId: dataB.id, nummer: 'RE-2026-0002',
    grund: 'Die gespeicherten Rechnungsdaten weichen vom archivierten Original ab.',
  }]);
  assert.equal(p.kette.ok, true, 'Protokoll selbst unverändert');

  // Zurück auf das Original: wieder in Ordnung
  await ohneSchutz((c) => c.query('UPDATE invoices SET data = ? WHERE id = ?',
    [typeof original === 'string' ? original : JSON.stringify(original), b.invoiceId]));
  assert.equal((await pruefen(pool, f.companyId)).ok, true);
});

dbTest('Manipulation von Nummer, Status und Prüfsumme der Rechnung wird erkannt', async () => {
  const { f, a } = await archivMitZweiRechnungen();
  const z = await zeile(a.invoiceId);

  await ohneSchutz((c) => c.query("UPDATE invoices SET final_number = 'RE-2026-0099' WHERE id = ?", [a.invoiceId]));
  let p = await pruefen(pool, f.companyId);
  assert.ok(p.fehler.some((e) => e.art === 'rechnung' && /Rechnungsnummer weicht/.test(e.grund)));
  assert.ok(p.fehler.some((e) => e.art === 'rechnung' && /Protokoll/.test(e.grund)));

  await ohneSchutz((c) => c.query("UPDATE invoices SET final_number = ?, status = 'entwurf' WHERE id = ?", [z.final_number, a.invoiceId]));
  p = await pruefen(pool, f.companyId);
  assert.deepEqual(p.fehler.map((e) => e.grund), ['Der Status der festgeschriebenen Rechnung wurde geändert.']);

  await ohneSchutz((c) => c.query("UPDATE invoices SET status = 'erstellt', content_sha256 = ? WHERE id = ?", ['f'.repeat(64), a.invoiceId]));
  p = await pruefen(pool, f.companyId);
  assert.ok(p.fehler.some((e) => /Prüfsumme der Rechnung passt nicht/.test(e.grund)));
  assert.ok(p.fehler.some((e) => /Protokoll/.test(e.grund)));

  await ohneSchutz((c) => c.query('UPDATE invoices SET content_sha256 = ? WHERE id = ?', [z.content_sha256, a.invoiceId]));
  assert.equal((await pruefen(pool, f.companyId)).ok, true);
});

dbTest('Manipulation des JSON-Originals in invoice_documents wird erkannt', async () => {
  const { f, a } = await archivMitZweiRechnungen();
  const [[d]] = await pool.query("SELECT id, content FROM invoice_documents WHERE invoice_id = ? AND kind = 'json'", [a.invoiceId]);
  const gefaelscht = Buffer.from(d.content.toString('utf8').replace('100,00', '999,00'), 'utf8');
  assert.notDeepEqual(gefaelscht, d.content);
  await ohneSchutz((c) => c.query('UPDATE invoice_documents SET content = ? WHERE id = ?', [gefaelscht, d.id]));

  const p = await pruefen(pool, f.companyId);
  assert.equal(p.ok, false);
  const arten = p.fehler.map((e) => `${e.art}:${e.nummer}`);
  assert.ok(arten.includes('dokument:RE-2026-0001'), JSON.stringify(p.fehler));
  assert.ok(p.fehler.some((e) => e.art === 'rechnung' && e.nummer === 'RE-2026-0001' && /Prüfsumme/.test(e.grund)));
  assert.ok(p.fehler.every((e) => e.nummer === 'RE-2026-0001'), 'nur die manipulierte Rechnung');

  // Auch mit passend gefälschter sha256-Spalte: Daten und Protokoll verraten es
  await ohneSchutz((c) => c.query('UPDATE invoice_documents SET sha256 = ?, size = ? WHERE id = ?', [sha256Hex(gefaelscht), gefaelscht.length, d.id]));
  const p2 = await pruefen(pool, f.companyId);
  assert.equal(p2.ok, false);
  assert.ok(p2.fehler.some((e) => /weichen vom archivierten Original ab/.test(e.grund)));

  await ohneSchutz((c) => c.query('UPDATE invoice_documents SET content = ?, sha256 = ?, size = ? WHERE id = ?',
    [d.content, sha256Hex(d.content), d.content.length, d.id]));
  assert.equal((await pruefen(pool, f.companyId)).ok, true);
});

dbTest('Manipulation von archive_log wird an der richtigen Stelle erkannt', async () => {
  const { f } = await archivMitZweiRechnungen();
  const [[e1]] = await pool.query('SELECT * FROM archive_log WHERE company_id = ? AND seq = 1', [f.companyId]);

  // details verändert
  await ohneSchutz((c) => c.query('UPDATE archive_log SET details = ? WHERE company_id = ? AND seq = 1',
    [e1.details.replace('RE-2026-0001', 'RE-2026-0077'), f.companyId]));
  let k = await kette.pruefen(pool, f.companyId);
  assert.equal(k.ok, false);
  assert.deepEqual(k.fehler.map((x) => x.seq), [1]);
  let p = await pruefen(pool, f.companyId);
  assert.ok(p.fehler.some((x) => x.art === 'kette' && x.seq === 1));

  // details und sha256 passend neu berechnet: Verkettung zu seq 2 bricht
  const neu = kette.eintragHash({ prev: e1.prev_sha256, seq: 1, createdAt: e1.created_at, userId: e1.user_id,
    action: e1.action, invoiceId: e1.invoice_id, details: e1.details.replace('RE-2026-0001', 'RE-2026-0077') });
  await ohneSchutz((c) => c.query('UPDATE archive_log SET sha256 = ? WHERE company_id = ? AND seq = 1', [neu, f.companyId]));
  k = await kette.pruefen(pool, f.companyId);
  assert.deepEqual(k.fehler.map((x) => [x.seq, /Verkettung/.test(x.grund)]), [[2, true]]);

  // Zeitstempel verändert
  await ohneSchutz((c) => c.query('UPDATE archive_log SET details = ?, sha256 = ?, created_at = ? WHERE company_id = ? AND seq = 1',
    [e1.details, e1.sha256, new Date(e1.created_at.getTime() - 86_400_000), f.companyId]));
  k = await kette.pruefen(pool, f.companyId);
  assert.deepEqual(k.fehler.map((x) => x.seq), [1]);

  // Original zurück: ok
  await ohneSchutz((c) => c.query('UPDATE archive_log SET created_at = ? WHERE company_id = ? AND seq = 1', [e1.created_at, f.companyId]));
  assert.equal((await pruefen(pool, f.companyId)).ok, true);

  // Letzten Eintrag gelöscht: die Kette allein merkt es nicht, der Abgleich mit den Rechnungen schon
  const [[e2]] = await pool.query('SELECT * FROM archive_log WHERE company_id = ? AND seq = 2', [f.companyId]);
  await ohneSchutz((c) => c.query('DELETE FROM archive_log WHERE company_id = ? AND seq = 2', [f.companyId]));
  assert.equal((await kette.pruefen(pool, f.companyId)).ok, true);
  p = await pruefen(pool, f.companyId);
  assert.deepEqual(p.fehler.map((x) => [x.art, x.nummer, x.grund]),
    [['rechnung', 'RE-2026-0002', 'Im Protokoll fehlt der Eintrag zur Festschreibung.']]);
  await ohneSchutz((c) => c.query(
    `INSERT INTO archive_log (company_id, seq, created_at, user_id, action, invoice_id, details, prev_sha256, sha256)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [e2.company_id, e2.seq, e2.created_at, e2.user_id, e2.action, e2.invoice_id, e2.details, e2.prev_sha256, e2.sha256]));
  assert.equal((await pruefen(pool, f.companyId)).ok, true);
});

// ---------- Nachholen (vor Phase E abgeschlossen) ----------

dbTest('nachholen: alte abgeschlossene Rechnungen werden festgeschrieben', async () => {
  const f = await neueFirma();
  const t0 = Date.now() - 3_600_000;
  const a = rechnungsDaten({ number: 'RE-2026-0001' });
  const b = rechnungsDaten({ number: 'RE-2026-0003' });
  const ohneNummer = rechnungsDaten({ number: '' });
  const doppelt = rechnungsDaten({ number: 'RE-2026-0001' });
  const entwurf = rechnungsDaten({ number: 'RE-2026-0004', status: 'entwurf' });
  const idA = await rechnungSpeichern(f, a, { finalizedAt: new Date(t0) });
  const idB = await rechnungSpeichern(f, b, { finalizedAt: new Date(t0 + 1000) });
  const idOhne = await rechnungSpeichern(f, ohneNummer, { finalizedAt: new Date(t0 + 2000) });
  const idDoppelt = await rechnungSpeichern(f, doppelt, { finalizedAt: new Date(t0 + 3000) });
  const idEntwurf = await rechnungSpeichern(f, entwurf);

  const vorher = await pruefen(pool, f.companyId);
  assert.equal(vorher.ok, false);
  assert.equal(vorher.fehler.filter((e) => /noch nicht festgeschrieben/.test(e.grund)).length, 4);

  assert.equal(await nachholen(pool, f.companyId), 2);

  for (const [id, data] of [[idA, a], [idB, b]]) {
    const z = await zeile(id);
    assert.equal(z.final_number, data.number);
    assert.equal(z.content_sha256, sha256Hex(originalBytes(data)));
  }
  for (const id of [idOhne, idDoppelt, idEntwurf]) assert.equal((await zeile(id)).content_sha256, null);

  const eintraege = await kette.liste(pool, f.companyId);
  assert.deepEqual(eintraege.map((e) => [e.seq, e.action, e.invoiceId]), [
    [3, 'nummernkreis.luecke', idB],
    [2, 'rechnung.festgeschrieben', idB],
    [1, 'rechnung.festgeschrieben', idA],
  ]);
  assert.equal(eintraege[2].details.nachgeholt, true);
  assert.equal(eintraege[2].userId, f.userId, 'Ersteller der Rechnung');
  assert.deepEqual(eintraege[0].details.fehlend, [2]);

  const p = await pruefen(pool, f.companyId);
  assert.equal(p.rechnungen, 2);
  assert.equal(p.kette.ok, true);
  assert.deepEqual(p.fehler.map((e) => e.clientId).sort(), [ohneNummer.id, doppelt.id].sort());

  // Zweiter Lauf ändert nichts
  assert.equal(await nachholen(pool, f.companyId), 0);
  assert.equal((await kette.pruefen(pool, f.companyId)).eintraege, 3);
});

dbTest('nachholen in einer offenen Transaktion', async () => {
  const f = await neueFirma();
  const a = rechnungsDaten({ number: 'RE-2026-0001' });
  const idA = await rechnungSpeichern(f, a);
  const n = await inTransaktion(pool, (conn) => nachholen(conn, f.companyId));
  assert.equal(n, 1);
  assert.equal((await zeile(idA)).content_sha256, sha256Hex(originalBytes(a)));
  assert.equal((await pruefen(pool, f.companyId)).ok, true);
});

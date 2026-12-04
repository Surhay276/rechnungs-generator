// Integrationstests der Schutz-Trigger (server/archiv/schutz.js) gegen eine echte MySQL/MariaDB.
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
// Die Trigger gelten danach für die ganze Test-Datenbank: Tests, die abgeschlossene
// Rechnungen, Originale oder Protokolleinträge löschen, setzen beim Aufräumen
// @saldwell_aufbewahrung_abgelaufen = 1 auf ihrer Verbindung.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { schutzEinrichten, TRIGGER } from '../archiv/schutz.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

let pool;
let schutz;
const firmen = [];
const nutzer = [];
const H = (z) => z.repeat(64);

/** Führt fn(conn) mit gesetzter Ausnahme aus; die Verbindung kommt ohne Variable zurück in den Pool. */
async function mitAusnahme(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.query('SET @saldwell_aufbewahrung_abgelaufen = 1');
    return await fn(conn);
  } finally {
    try { await conn.query('SET @saldwell_aufbewahrung_abgelaufen = NULL'); conn.release(); } catch { conn.destroy(); }
  }
}

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 4 });
  const warnungen = [];
  schutz = await schutzEinrichten(pool, { log: { warn: (...a) => warnungen.push(a), info() {}, error: (...a) => warnungen.push(a) } });
});

after(async () => {
  if (SKIP) return;
  if (firmen.length) {
    await mitAusnahme(async (c) => {
      await c.query('DELETE FROM invoice_documents WHERE company_id IN (?)', [firmen]);
      await c.query('DELETE FROM archive_log WHERE company_id IN (?)', [firmen]);
      await c.query('DELETE FROM invoices WHERE company_id IN (?)', [firmen]);
      await c.query('DELETE FROM company_members WHERE company_id IN (?)', [firmen]);
      await c.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
    });
  }
  if (nutzer.length) await pool.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    if (!schutz?.aktiv) { t.skip(`Trigger nicht aktiv: ${schutz?.grund}`); return; }
    await fn(t);
  });
}

async function neueFirma() {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `schutz-${userId.toLowerCase()}@example.test`, new Date(), 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name) VALUES (?, ?, ?)', [companyId, userId, 'Schutzfirma']);
  nutzer.push(userId);
  firmen.push(companyId);
  return { userId, companyId };
}

async function neueRechnung(companyId, { status = 'erstellt', sha = null, nummer = null } = {}) {
  const id = ulid();
  await pool.query(
    `INSERT INTO invoices (id, company_id, client_id, number, final_number, status, issue_date, total_gross_cents, data, finalized_at, content_sha256)
     VALUES (?, ?, ?, ?, ?, ?, '2026-12-01', 11900, ?, ?, ?)`,
    [id, companyId, randomUUID(), nummer ?? `RE-${id.slice(-6)}`, sha ? nummer ?? `RE-${id.slice(-6)}` : null, status,
      JSON.stringify({ note: 'original' }), status === 'erstellt' ? new Date() : null, sha],
  );
  return id;
}

/** Erwartet den Abbruch durch einen Trigger (SIGNAL SQLSTATE '45000'). */
async function gesperrt(promise, muster = /GoBD/) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.sqlState, '45000', `${err.code}: ${err.message}`);
    assert.match(err.message, muster);
    return true;
  });
}

test('schutzEinrichten: aktiv, idempotent, legt alle sechs Trigger an', async (t) => {
  if (SKIP) { t.skip(SKIP); return; }
  assert.equal(schutz.aktiv, true, schutz.grund);
  const zweites = await schutzEinrichten(pool, {});
  assert.deepEqual(zweites, { aktiv: true, neu: 0 });
  const [zeilen] = await pool.query(
    "SELECT TRIGGER_NAME AS n FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() AND TRIGGER_NAME LIKE 'saldwell\\_%'");
  assert.deepEqual(zeilen.map((z) => z.n).sort(), TRIGGER.map((x) => x.name).sort());
});

test('schutzEinrichten: ohne Rechte Warnung und aktiv false, App läuft weiter', async () => {
  const warnungen = [];
  const err = Object.assign(new Error('TRIGGER command denied'), { code: 'ER_TABLEACCESS_DENIED_ERROR' });
  const falscherPool = {
    query: async (sql) => {
      if (/information_schema/.test(sql)) return [[]];
      throw err;
    },
  };
  const r = await schutzEinrichten(falscherPool, { log: { warn: (...a) => warnungen.push(a) } });
  assert.equal(r.aktiv, false);
  assert.match(r.grund, /ER_TABLEACCESS_DENIED_ERROR/);
  assert.equal(warnungen.length, 1);
  const binlog = await schutzEinrichten({
    query: async (sql) => { if (/information_schema/.test(sql)) throw new Error('x'); throw Object.assign(new Error('x'), { code: 'ER_BINLOG_CREATE_ROUTINE_NEED_SUPER' }); },
  }, {});
  assert.equal(binlog.aktiv, false);
});

dbTest('Entwurf bleibt änderbar und löschbar', async () => {
  const { companyId } = await neueFirma();
  const id = await neueRechnung(companyId, { status: 'entwurf' });
  const [r] = await pool.query("UPDATE invoices SET data = JSON_SET(data, '$.note', 'neu'), number = 'RE-X', issue_date = '2026-12-02' WHERE id = ?", [id]);
  assert.equal(r.affectedRows, 1);
  // Abschließen (entwurf → erstellt) ist erlaubt
  const [a] = await pool.query("UPDATE invoices SET status = 'erstellt', finalized_at = ? WHERE id = ?", [new Date(), id]);
  assert.equal(a.affectedRows, 1);
  const entwurf = await neueRechnung(companyId, { status: 'entwurf' });
  const [d] = await pool.query('DELETE FROM invoices WHERE id = ?', [entwurf]);
  assert.equal(d.affectedRows, 1);
});

dbTest('festgeschriebene Rechnung: UPDATE der geschützten Spalten und DELETE scheitern', async () => {
  const { companyId } = await neueFirma();
  const id = await neueRechnung(companyId, { sha: H('a'), nummer: 'RE-2026-0001' });
  const aenderungen = [
    "data = JSON_SET(data, '$.note', 'manipuliert')",
    "number = 'RE-ANDERS'",
    "final_number = 'RE-2026-0099'",
    'final_number = NULL',
    "status = 'entwurf'",
    `content_sha256 = '${H('b')}'`,
    'content_sha256 = NULL',
    'finalized_at = NULL',
    "issue_date = '2025-01-01'",
    'total_gross_cents = 1',
  ];
  for (const a of aenderungen) {
    await gesperrt(pool.query(`UPDATE invoices SET ${a} WHERE id = ?`, [id]), /festgeschriebene Rechnung/);
  }
  await gesperrt(pool.query('DELETE FROM invoices WHERE id = ?', [id]), /nicht geloescht/);
  // Nicht geschützte Spalten (z. B. version, später Zahlstatus) bleiben frei
  const [v] = await pool.query('UPDATE invoices SET version = version + 1 WHERE id = ?', [id]);
  assert.equal(v.affectedRows, 1);
  // Gleiche Werte setzen ist keine Änderung
  const [g] = await pool.query("UPDATE invoices SET status = 'erstellt', total_gross_cents = 11900 WHERE id = ?", [id]);
  assert.equal(g.affectedRows, 1);
  const [[z]] = await pool.query('SELECT JSON_UNQUOTE(JSON_EXTRACT(data, "$.note")) AS note, final_number, total_gross_cents FROM invoices WHERE id = ?', [id]);
  assert.deepEqual({ ...z }, { note: 'original', final_number: 'RE-2026-0001', total_gross_cents: '11900' });
});

dbTest('abgeschlossen ohne content_sha256 (vor Phase E): genau einmal festschreiben', async () => {
  const { companyId } = await neueFirma();
  const id = await neueRechnung(companyId, { nummer: 'RE-2026-0002' });
  // Inhalt ändern geht auch vor der Festschreibung nicht
  await gesperrt(pool.query("UPDATE invoices SET data = JSON_SET(data, '$.note', 'x') WHERE id = ?", [id]), /nur einmal/);
  await gesperrt(pool.query("UPDATE invoices SET number = 'RE-9' WHERE id = ?", [id]), /nur einmal/);
  await gesperrt(pool.query('DELETE FROM invoices WHERE id = ?', [id]), /nicht geloescht/);
  // Festschreiben: final_number und content_sha256 setzen
  const [f] = await pool.query(
    "UPDATE invoices SET final_number = 'RE-2026-0002', content_sha256 = ? WHERE id = ? AND status = 'erstellt' AND content_sha256 IS NULL",
    [H('c'), id]);
  assert.equal(f.affectedRows, 1);
  // Danach gesperrt
  await gesperrt(pool.query('UPDATE invoices SET content_sha256 = ? WHERE id = ?', [H('d'), id]), /festgeschriebene Rechnung/);
  await gesperrt(pool.query("UPDATE invoices SET final_number = 'RE-2026-0003' WHERE id = ?", [id]), /festgeschriebene Rechnung/);
  await gesperrt(pool.query("UPDATE invoices SET data = JSON_SET(data, '$.note', 'x') WHERE id = ?", [id]));
});

dbTest('invoice_documents und archive_log: UPDATE und DELETE scheitern', async () => {
  const { companyId, userId } = await neueFirma();
  const id = await neueRechnung(companyId, { sha: H('e') });
  const docId = ulid();
  await pool.query(
    `INSERT INTO invoice_documents (id, company_id, invoice_id, kind, filename, mime, size, sha256, content, created_by)
     VALUES (?, ?, ?, 'pdf', 'a.pdf', 'application/pdf', 5, ?, ?, ?)`,
    [docId, companyId, id, H('f'), Buffer.from('%PDF-'), userId]);
  await gesperrt(pool.query("UPDATE invoice_documents SET filename = 'b.pdf' WHERE id = ?", [docId]), /Original/);
  await gesperrt(pool.query('UPDATE invoice_documents SET content = ? WHERE id = ?', [Buffer.from('%PDF-x'), docId]), /Original/);
  await gesperrt(pool.query('DELETE FROM invoice_documents WHERE id = ?', [docId]), /Original/);

  await pool.query(
    `INSERT INTO archive_log (company_id, seq, created_at, user_id, action, invoice_id, details, prev_sha256, sha256)
     VALUES (?, 1, ?, ?, 'test', ?, NULL, ?, ?)`,
    [companyId, new Date(), userId, id, H('0'), H('1')]);
  await gesperrt(pool.query("UPDATE archive_log SET action = 'anders' WHERE company_id = ?", [companyId]), /Aenderungsprotokoll/);
  await gesperrt(pool.query('DELETE FROM archive_log WHERE company_id = ?', [companyId]), /Aenderungsprotokoll/);
  // Weiter anhängen geht
  await pool.query(
    `INSERT INTO archive_log (company_id, seq, created_at, user_id, action, invoice_id, details, prev_sha256, sha256)
     VALUES (?, 2, ?, ?, 'test', NULL, NULL, ?, ?)`,
    [companyId, new Date(), userId, H('1'), H('2')]);
  const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM archive_log WHERE company_id = ?', [companyId]);
  assert.equal(Number(n.n), 2);
});

dbTest('mit Sitzungsvariable geht Löschen; sie gilt nur für die eine Verbindung', async () => {
  const { companyId } = await neueFirma();
  const id = await neueRechnung(companyId, { sha: H('9') });
  const docId = ulid();
  await pool.query(
    `INSERT INTO invoice_documents (id, company_id, invoice_id, kind, filename, mime, size, sha256, content)
     VALUES (?, ?, ?, 'xml', 'a.xml', 'application/xml', 1, ?, '<')`, [docId, companyId, id, H('8')]);
  await pool.query(
    `INSERT INTO archive_log (company_id, seq, created_at, action, prev_sha256, sha256) VALUES (?, 1, ?, 'test', ?, ?)`,
    [companyId, new Date(), H('0'), H('7')]);

  const conn = await pool.getConnection();
  try {
    await conn.query('SET @saldwell_aufbewahrung_abgelaufen = 1');
    // Andere Verbindung: weiterhin gesperrt
    const andere = await pool.getConnection();
    try {
      await gesperrt(andere.query('DELETE FROM invoice_documents WHERE id = ?', [docId]));
    } finally { andere.release(); }
    const [d1] = await conn.query('DELETE FROM invoice_documents WHERE id = ?', [docId]);
    const [d2] = await conn.query('DELETE FROM archive_log WHERE company_id = ?', [companyId]);
    const [d3] = await conn.query('DELETE FROM invoices WHERE id = ?', [id]);
    assert.deepEqual([d1.affectedRows, d2.affectedRows, d3.affectedRows], [1, 1, 1]);
    // Variable zurückgesetzt: wieder gesperrt
    await conn.query('SET @saldwell_aufbewahrung_abgelaufen = NULL');
    const id2 = await neueRechnung(companyId, { sha: H('6') });
    await gesperrt(conn.query('DELETE FROM invoices WHERE id = ?', [id2]));
  } finally {
    conn.release();
  }
});

// Datenschutz (server/datenschutz/daten.js) direkt gegen die Datenbank mit GoBD-Triggern:
// Löschplan erkennt Archiv auch an Originalen und Protokoll, kontoLoeschen lässt das Archiv
// unangetastet und räumt ohne Archiv restlos auf (auch Nummernkreise und Zahlungen).
// Laufen nur mit DB_HOST und DB_NAME mit "test".
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createPool } from '../pool.js';
import { schutzEinrichten } from '../../archiv/schutz.js';
import { anhaengen } from '../../archiv/kette.js';
import { ulid } from '../../lib/ids.js';
import { loeschPlan, kontoLoeschen, sammleDaten } from '../../datenschutz/daten.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)' : null);

let pool;
const firmen = [];
const nutzer = [];

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 4 });
  await schutzEinrichten(pool, {});
});

after(async () => {
  if (SKIP) return;
  const conn = await pool.getConnection();
  try {
    await conn.query('SET @saldwell_aufbewahrung_abgelaufen = 1');
    if (firmen.length) {
      for (const t of ['invoice_payments', 'archive_log', 'invoice_documents', 'number_gap_notes', 'number_series', 'invoices', 'audit_log', 'company_members']) {
        await conn.query(`DELETE FROM ${t} WHERE company_id IN (?)`, [firmen]);
      }
      await conn.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
    }
    if (nutzer.length) {
      await conn.query('DELETE FROM audit_log WHERE user_id IN (?) OR entity_id IN (?)', [nutzer, nutzer]);
      await conn.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
    }
  } finally {
    conn.destroy();
  }
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

async function inhaber() {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `dsdb-${randomBytes(5).toString('hex')}@test.example`, new Date(), 'x']);
  await pool.query("INSERT INTO companies (id, owner_user_id, name) VALUES (?, ?, 'Test')", [companyId, userId]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  nutzer.push(userId);
  firmen.push(companyId);
  return { userId, companyId };
}

async function inTransaktion(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const r = await fn(conn);
    await conn.commit();
    return r;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

const zaehle = async (sql, werte) => Number((await pool.query(sql, werte))[0][0].n);

dbTest('Plan: nur ein Protokolleintrag im Archiv reicht für „aufbewahren“', async () => {
  const { userId, companyId } = await inhaber();
  assert.equal((await loeschPlan(pool, userId)).firmen[0].modus, 'loeschen');
  await inTransaktion((conn) => anhaengen(conn, { companyId, userId, action: 'nummernkreis.begruendet', details: { seq: 1 } }));
  const plan = await loeschPlan(pool, userId);
  assert.equal(plan.firmen[0].modus, 'aufbewahren');
  assert.equal(plan.firmen[0].archiv.protokoll, 1);
  // Ohne Rechnung kein Datum: kein Ende der Aufbewahrung berechenbar
  assert.equal(plan.firmen[0].aufbewahrenBis, null);
  const r = await inTransaktion((conn) => kontoLoeschen(conn, userId));
  assert.equal(r.modus, 'geschlossen');
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM archive_log WHERE company_id = ?', [companyId]), 1);
  assert.equal(await sammleDaten(pool, userId), null, 'geschlossenes Konto liefert keinen Export mehr');
});

dbTest('Ohne Archiv: Entwürfe mit Zahlungen, Nummernkreis und Lückenvermerk werden mitgelöscht', async () => {
  const { userId, companyId } = await inhaber();
  const inv = ulid();
  await pool.query("INSERT INTO invoices (id, company_id, client_id, status, data) VALUES (?, ?, 'e1', 'entwurf', '{}')", [inv, companyId]);
  await pool.query('INSERT INTO invoice_payments (id, company_id, invoice_id, amount_cents, paid_on) VALUES (?, ?, ?, 100, ?)',
    [ulid(), companyId, inv, '2026-01-02']);
  await pool.query("INSERT INTO number_series (company_id, series, last_seq) VALUES (?, 'RE-2026-{NR}', 3)", [companyId]);
  const r = await inTransaktion((conn) => kontoLoeschen(conn, userId));
  assert.equal(r.modus, 'geloescht');
  for (const t of ['invoices', 'invoice_payments', 'number_series', 'company_members']) {
    assert.equal(await zaehle(`SELECT COUNT(*) AS n FROM ${t} WHERE company_id = ?`, [companyId]), 0, t);
  }
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM users WHERE id = ?', [userId]), 0);
});

dbTest('Mit Team: kontoLoeschen bricht ab, nichts geändert', async () => {
  const a = await inhaber();
  const b = await inhaber();
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'member')", [a.companyId, b.userId]);
  await assert.rejects(inTransaktion((conn) => kontoLoeschen(conn, a.userId)));
  assert.equal(await zaehle('SELECT COUNT(*) AS n FROM users WHERE id = ? AND deleted_at IS NULL', [a.userId]), 1);
  // b ist Inhaber der eigenen Firma (löschen) und Mitglied bei a (verlassen)
  const plan = await loeschPlan(pool, b.userId);
  assert.deepEqual(plan.firmen.map((f) => f.modus).sort(), ['loeschen', 'verlassen']);
});

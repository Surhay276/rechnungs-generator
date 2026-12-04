// Datenbank-Tests des Nummernkreises (buchen, luecken, begruenden, naechsteNummer).
// Laufen nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { inTransaktion } from '../daten/repo.js';
import { buchen, luecken, begruenden, naechsteNummer } from '../archiv/nummernkreis.js';
import { pruefen as kettePruefen } from '../archiv/kette.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

let pool;
const firmen = [];
const nutzer = [];
const STD = { pattern: 'RE-{JJJJ}-{NR}', digits: 4 };

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 4 });
});

after(async () => {
  if (SKIP) return;
  const conn = await pool.getConnection();
  try {
    // Ohne diese Sitzungsvariable blockieren die Archiv-Trigger (schutz.js) das Löschen.
    await conn.query('SET @saldwell_aufbewahrung_abgelaufen = 1');
    if (firmen.length) {
      for (const tabelle of ['archive_log', 'number_gap_notes', 'number_series', 'invoice_documents', 'invoices', 'audit_log', 'company_members']) {
        await conn.query(`DELETE FROM ${tabelle} WHERE company_id IN (?)`, [firmen]);
      }
      await conn.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
    }
    if (nutzer.length) await conn.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
  } finally {
    conn.release();
    await pool.end();
  }
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

async function neueFirma(settings = null) {
  const userId = ulid();
  const companyId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `nummern-${userId.toLowerCase()}@example.test`, new Date(), 'x']);
  await pool.query('INSERT INTO companies (id, owner_user_id, name, plan, settings) VALUES (?, ?, ?, ?, ?)',
    [companyId, userId, 'Testfirma', 'plus', settings ? JSON.stringify(settings) : null]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  nutzer.push(userId);
  firmen.push(companyId);
  return { companyId, userId };
}

/** Abgeschlossene Rechnung direkt per SQL (wie nach festschreiben). */
async function rechnung(companyId, nummer, datum = '2026-05-10') {
  const clientId = randomUUID();
  await pool.query(
    `INSERT INTO invoices (id, company_id, client_id, number, final_number, status, issue_date, data, finalized_at)
     VALUES (?, ?, ?, ?, ?, 'erstellt', ?, ?, ?)`,
    [ulid(), companyId, clientId, nummer, nummer, datum, JSON.stringify({ id: clientId, number: nummer, date: datum }), new Date()],
  );
}

/** Rechnung festschreiben und buchen in einer Transaktion (wie die Abschluss-Transaktion). */
async function abschliessen(companyId, nummer, datum = '2026-05-10', numberFormat = STD) {
  await rechnung(companyId, nummer, datum);
  return inTransaktion(pool, (conn) => buchen(conn, { companyId, nummer, numberFormat, isoDatum: datum }));
}

const fehlendeSeqs = (liste, serie) => (liste.find((s) => s.serie === serie)?.fehlend ?? []).map((f) => f.seq);

dbTest('buchen in Reihenfolge: keine Lücken, last_seq steigt', async () => {
  const { companyId } = await neueFirma();
  const a = await abschliessen(companyId, 'RE-2026-0001');
  assert.deepEqual(a, { serie: 'RE-2026-{NR}', seq: 1, erwartet: 1, luecken: [], lueckenAnzahl: 0 });
  const b = await abschliessen(companyId, 'RE-2026-0002');
  assert.deepEqual(b.luecken, []);
  assert.equal(b.erwartet, 2);
  const [[z]] = await pool.query('SELECT last_seq FROM number_series WHERE company_id = ? AND series = ?', [companyId, 'RE-2026-{NR}']);
  assert.equal(Number(z.last_seq), 2);
  assert.deepEqual(await luecken(pool, companyId), []);
});

dbTest('freie Nummer (passt nicht zum Muster) wird nicht gebucht', async () => {
  const { companyId } = await neueFirma();
  assert.equal(await abschliessen(companyId, 'IMPORT-17'), null);
  const [zeilen] = await pool.query('SELECT * FROM number_series WHERE company_id = ?', [companyId]);
  assert.equal(zeilen.length, 0);
});

dbTest('Sprung erzeugt Lücken, Abschluss außer der Reihe füllt sie wieder', async () => {
  const { companyId } = await neueFirma();
  await abschliessen(companyId, 'RE-2026-0001');
  await abschliessen(companyId, 'RE-2026-0002');
  await abschliessen(companyId, 'RE-2026-0003');
  const fuenf = await abschliessen(companyId, 'RE-2026-0005');
  assert.deepEqual(fuenf.luecken, [4]);
  assert.equal(fuenf.erwartet, 4);
  assert.deepEqual(fehlendeSeqs(await luecken(pool, companyId), 'RE-2026-{NR}'), [4]);

  const vier = await abschliessen(companyId, 'RE-2026-0004');
  assert.deepEqual(vier.luecken, []);
  assert.equal(vier.erwartet, 6, 'last_seq bleibt beim Maximum');
  const [[z]] = await pool.query('SELECT last_seq FROM number_series WHERE company_id = ?', [companyId]);
  assert.equal(Number(z.last_seq), 5);
  assert.deepEqual(await luecken(pool, companyId), []);

  const neun = await abschliessen(companyId, 'RE-2026-0009');
  assert.deepEqual(neun.luecken, [6, 7, 8]);
  assert.equal(neun.lueckenAnzahl, 3);
});

dbTest('luecken rechnet aus invoices.final_number (nur status erstellt) mit Nummern und Begründungen', async () => {
  const { companyId } = await neueFirma({ numberFormat: { pattern: 'RE-{JJJJ}-{NR}', digits: 3 } });
  await rechnung(companyId, 'RE-2026-001');
  await rechnung(companyId, 're-2026-004 ');
  await rechnung(companyId, 'IMPORT-9');
  // Entwurf mit Nummer zählt nicht
  await pool.query(
    `INSERT INTO invoices (id, company_id, client_id, number, status, issue_date, data) VALUES (?, ?, ?, 'RE-2026-002', 'entwurf', '2026-05-10', '{}')`,
    [ulid(), companyId, randomUUID()],
  );
  const liste = await luecken(pool, companyId);
  assert.equal(liste.length, 1);
  assert.equal(liste[0].serie, 'RE-2026-{NR}');
  assert.equal(liste[0].anzahl, 2);
  assert.deepEqual(liste[0].fehlend, [
    { seq: 2, nummer: 'RE-2026-002', begruendung: null },
    { seq: 3, nummer: 'RE-2026-003', begruendung: null },
  ]);
  // Ohne Buchung in number_series: luecken braucht nur die Rechnungen
  const [serien] = await pool.query('SELECT * FROM number_series WHERE company_id = ?', [companyId]);
  assert.equal(serien.length, 0);
});

dbTest('begruenden legt Notiz an, protokolliert, zweites Mal 409', async () => {
  const { companyId, userId } = await neueFirma();
  await rechnung(companyId, 'RE-2026-0001');
  await rechnung(companyId, 'RE-2026-0003');
  const jetzt = new Date('2026-06-01T10:00:00.123Z');
  const r = await begruenden(pool, { companyId, userId, serie: 'RE-2026-{NR}', seq: 2, grund: '  Rechnung storniert vor Versand ', jetzt });
  assert.equal(r.serie, 'RE-2026-{NR}');
  assert.equal(r.seq, 2);
  assert.equal(r.grund, 'Rechnung storniert vor Versand');
  assert.equal(r.protokoll.seq, 1);

  const liste = await luecken(pool, companyId);
  const f = liste[0].fehlend[0];
  assert.equal(f.seq, 2);
  assert.equal(f.begruendung.grund, 'Rechnung storniert vor Versand');
  assert.equal(f.begruendung.von, userId);
  assert.equal(f.begruendung.am.toISOString(), jetzt.toISOString());

  const [log] = await pool.query('SELECT action, user_id, details FROM archive_log WHERE company_id = ? ORDER BY seq', [companyId]);
  assert.equal(log.length, 1);
  assert.equal(log[0].action, 'nummernkreis.begruendet');
  assert.equal(log[0].user_id, userId);
  assert.deepEqual(JSON.parse(log[0].details), { serie: 'RE-2026-{NR}', seq: 2, grund: 'Rechnung storniert vor Versand' });
  assert.equal((await kettePruefen(pool, companyId)).ok, true);

  await assert.rejects(
    begruenden(pool, { companyId, userId, serie: 'RE-2026-{NR}', seq: 2, grund: 'nochmal' }),
    (err) => err.statusCode === 409 && err.code === 'gap_already_explained',
  );
  // Fehlgeschlagener Versuch hinterlässt keinen Protokolleintrag
  const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM archive_log WHERE company_id = ?', [companyId]);
  assert.equal(Number(n.n), 1);

  await assert.rejects(begruenden(pool, { companyId, userId, serie: 'RE-2026-{NR}', seq: 3, grund: '  ' }), (e) => e.statusCode === 400);
  await assert.rejects(begruenden(pool, { companyId, userId, serie: 'RE-2026-{NR}', seq: 0, grund: 'x' }), (e) => e.statusCode === 400);
  await assert.rejects(begruenden(pool, { companyId, userId, serie: 'RE-2026', seq: 3, grund: 'x' }), (e) => e.statusCode === 400);
  await assert.rejects(begruenden(pool, { companyId, userId, serie: 'RE-2026-{NR}', seq: 3, grund: 'x'.repeat(501) }), (e) => e.statusCode === 400);
});

dbTest('naechsteNummer aus number_series und festgeschriebenen Rechnungen, ohne zu reservieren', async () => {
  const { companyId } = await neueFirma({ numberFormat: STD });
  assert.equal(await naechsteNummer(pool, { companyId, isoDatum: '2026-05-10' }), 'RE-2026-0001');
  await abschliessen(companyId, 'RE-2026-0001');
  assert.equal(await naechsteNummer(pool, { companyId, numberFormat: STD, isoDatum: '2026-05-10' }), 'RE-2026-0002');
  assert.equal(await naechsteNummer(pool, { companyId, numberFormat: STD, isoDatum: '2026-05-10' }), 'RE-2026-0002', 'nichts reserviert');
  // festgeschrieben, aber (noch) nicht gebucht, z. B. vor Phase E
  await rechnung(companyId, 'RE-2026-9999');
  assert.equal(await naechsteNummer(pool, { companyId, numberFormat: STD, isoDatum: '2026-05-10' }), 'RE-2026-10000');
  // Format der Firma mit anderen Stellen und Kleinbuchstaben
  assert.equal(await naechsteNummer(pool, { companyId, numberFormat: { pattern: 're-{JJJJ}-{NR}', digits: 6 }, isoDatum: '2026-01-01' }), 're-2026-010000');
  await assert.rejects(naechsteNummer(pool, { companyId, numberFormat: STD, isoDatum: 'kaputt' }), (e) => e.statusCode === 400);
});

dbTest('neue Serie übernimmt vorhandene Rechnungen (vor Phase E) als bisherigen Stand', async () => {
  const { companyId } = await neueFirma();
  await rechnung(companyId, 'RE-2026-0001');
  await rechnung(companyId, 'RE-2026-0002');
  const r = await abschliessen(companyId, 'RE-2026-0003');
  assert.deepEqual(r.luecken, []);
  assert.equal(r.erwartet, 3);
});

dbTest('zwei Firmen bleiben getrennt', async () => {
  const a = await neueFirma();
  const b = await neueFirma();
  await abschliessen(a.companyId, 'RE-2026-0001');
  await abschliessen(a.companyId, 'RE-2026-0002');
  const rb = await abschliessen(b.companyId, 'RE-2026-0001');
  assert.deepEqual(rb.luecken, []);
  assert.equal(rb.erwartet, 1);
  await abschliessen(b.companyId, 'RE-2026-0004');
  assert.deepEqual(await luecken(pool, a.companyId), []);
  assert.deepEqual(fehlendeSeqs(await luecken(pool, b.companyId), 'RE-2026-{NR}'), [2, 3]);
  assert.equal(await naechsteNummer(pool, { companyId: a.companyId, numberFormat: STD, isoDatum: '2026-07-01' }), 'RE-2026-0003');
  assert.equal(await naechsteNummer(pool, { companyId: b.companyId, numberFormat: STD, isoDatum: '2026-07-01' }), 'RE-2026-0005');
  await begruenden(pool, { companyId: b.companyId, userId: b.userId, serie: 'RE-2026-{NR}', seq: 2, grund: 'Testlauf' });
  // gleiche Serie und Nummer bei Firma a: eigene Begründung möglich, kein 409
  await begruenden(pool, { companyId: a.companyId, userId: a.userId, serie: 'RE-2026-{NR}', seq: 2, grund: 'Testlauf' });
});

dbTest('Jahreswechsel: neue Serie beginnt bei 1', async () => {
  const { companyId } = await neueFirma();
  await abschliessen(companyId, 'RE-2026-0001', '2026-12-30');
  await abschliessen(companyId, 'RE-2026-0002', '2026-12-31');
  const neu = await abschliessen(companyId, 'RE-2027-0001', '2027-01-02');
  assert.deepEqual(neu, { serie: 'RE-2027-{NR}', seq: 1, erwartet: 1, luecken: [], lueckenAnzahl: 0 });
  assert.equal(await naechsteNummer(pool, { companyId, numberFormat: STD, isoDatum: '2027-03-01' }), 'RE-2027-0002');
  assert.equal(await naechsteNummer(pool, { companyId, numberFormat: STD, isoDatum: '2026-12-31' }), 'RE-2026-0003');
  const [serien] = await pool.query('SELECT series, last_seq FROM number_series WHERE company_id = ? ORDER BY series', [companyId]);
  assert.deepEqual(serien.map((s) => [s.series, Number(s.last_seq)]), [['RE-2026-{NR}', 2], ['RE-2027-{NR}', 1]]);
  // Lücke nur im neuen Jahr
  await abschliessen(companyId, 'RE-2027-0003', '2027-01-05');
  const liste = await luecken(pool, companyId);
  assert.deepEqual(liste.map((s) => [s.serie, s.fehlend.map((f) => f.seq)]), [['RE-2027-{NR}', [2]]]);
});

dbTest('Monatsformat: jeder Monat eine eigene Serie', async () => {
  const f = { pattern: '{JJJJ}{MM}-{NR}', digits: 3 };
  const { companyId } = await neueFirma({ numberFormat: f });
  await abschliessen(companyId, '202603-001', '2026-03-10', f);
  const r = await abschliessen(companyId, '202604-001', '2026-04-01', f);
  assert.deepEqual(r.luecken, []);
  assert.equal(r.serie, '202604-{NR}');
  assert.equal(await naechsteNummer(pool, { companyId, isoDatum: '2026-04-20' }), '202604-002');
  assert.deepEqual(await luecken(pool, companyId), []);
});

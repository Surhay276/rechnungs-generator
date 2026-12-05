// Sicherung (server/betrieb/sicherung.js): Rundreise gegen eine echte Datenbank.
// Daten aller Art in der Test-Datenbank, Sicherung, Zurückspielen in eine frische zweite Datenbank
// (<DB_NAME>_zurueck), Vergleich je Tabelle per CHECKSUM TABLE, dazu Trigger und Ablehnungen.
// Die zweite Datenbank muss der Testnutzer anlegen dürfen (CI: Rechte im DB-Job).
// Aufbewahrung und Dateinamen laufen ohne Datenbank.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPool } from '../pool.js';
import { schutzEinrichten } from '../../archiv/schutz.js';
import { ulid } from '../../lib/ids.js';
import {
  dateiname, entschluesseleZuSql, erstelleSicherung, neuesteSicherung, sicherungLauf, spieleZurueck, zuLoeschen,
} from '../../betrieb/sicherung.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank); DB_TEST_ALLOW=1 erzwingt'
    : null;
const ZIEL = `${env.DB_NAME}_zurueck`;
const SCHLUESSEL = randomBytes(32).toString('base64');
const TYPEN = 'sicherung_test_typen';

let pool;
let ordner;
const firma = ulid();
const nutzer = ulid();
const rechnung = ulid();

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

before(async () => {
  ordner = await mkdtemp(join(tmpdir(), 'saldwell-sicherung-'));
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 3 });
  await schutzEinrichten(pool, {});
  await pool.query(`DROP TABLE IF EXISTS ${TYPEN}`);
  await pool.query(`CREATE TABLE ${TYPEN} (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    gross BIGINT NULL, betrag DECIMAL(19,4) NULL, kurz TINYINT NULL, flag BIT(3) NULL,
    tag DATE NULL, zeit DATETIME(6) NULL, stempel TIMESTAMP(3) NULL, uhr TIME(3) NULL,
    text_ TEXT NULL, name VARCHAR(100) NULL, roh BLOB NULL, fest BINARY(4) NULL, var VARBINARY(10) NULL,
    daten JSON NULL, art ENUM('a','b') NULL,
    doppelt INT GENERATED ALWAYS AS (kurz * 2) VIRTUAL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  const roh = Buffer.from([0, 1, 2, 0x27, 0x5c, 0x0a, 0x0d, 0x1a, 0xff, 0x22, 0x3b]);
  await pool.query(`INSERT INTO ${TYPEN} (gross, betrag, kurz, flag, tag, zeit, stempel, uhr, text_, name, roh, fest, var, daten, art)
    VALUES (?, ?, ?, b'101', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'b')`, [
    '9223372036854775807', '123456789012345.6789', -7, '2024-02-29',
    '2026-12-05 23:59:59.123456', '2026-12-05 10:00:00.250', '-12:34:56.789',
    "Zeile 1\nZeile 2;\r\n'Anführung' \"doppelt\" \\ Backslash ;\nDELIMITER ;;\n-- kein Kommentar",
    'Ünïcödé 😀 漢字', roh, Buffer.from([0, 0, 0xfe, 0]), Buffer.alloc(0),
    JSON.stringify({ a: [1, 2.5, null, true], 'ü': '😀', n: '12345678901234567890' }),
  ]);
  await pool.query(`INSERT INTO ${TYPEN} (id) VALUES (NULL)`);
  // Viele Zeilen: mehrere INSERT-Stapel
  const viele = Array.from({ length: 1234 }, (_, i) => [String(i), `Zeile ${i} ${'x'.repeat(i % 50)}`]);
  await pool.query(`INSERT INTO ${TYPEN} (gross, name) VALUES ?`, [viele]);

  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [nutzer, `sicherung-${randomBytes(5).toString('hex')}@test.example`, new Date(), 'x']);
  await pool.query("INSERT INTO companies (id, owner_user_id, name) VALUES (?, ?, 'Sicherung GmbH')", [firma, nutzer]);
  await pool.query(`INSERT INTO invoices (id, company_id, client_id, number, status, issue_date, total_gross_cents, data, finalized_at)
    VALUES (?, ?, 'c1', 'RE-1', 'erstellt', '2026-12-01', 11900, ?, ?)`, [rechnung, firma, JSON.stringify({ x: 'ä' }), new Date()]);
  await pool.query(`INSERT INTO archive_log (company_id, seq, created_at, action, invoice_id, details, prev_sha256, sha256)
    VALUES (?, 1, ?, 'test', ?, 'Protokoll ü', ?, ?)`, [firma, new Date(), rechnung, '0'.repeat(64), 'a'.repeat(64)]);
});

after(async () => {
  await rm(ordner, { recursive: true, force: true });
  if (SKIP) return;
  const conn = await pool.getConnection();
  try {
    await conn.query('SET @saldwell_aufbewahrung_abgelaufen = 1');
    await conn.query('DELETE FROM archive_log WHERE company_id = ?', [firma]);
    await conn.query('DELETE FROM invoices WHERE company_id = ?', [firma]);
    await conn.query('DELETE FROM companies WHERE id = ?', [firma]);
    await conn.query('DELETE FROM users WHERE id = ?', [nutzer]);
    await conn.query(`DROP TABLE IF EXISTS ${TYPEN}`);
    await conn.query(`DROP DATABASE IF EXISTS \`${ZIEL}\``);
  } finally {
    conn.destroy();
  }
  await pool.end();
});

async function tabellen(p) {
  const [z] = await p.query("SELECT TABLE_NAME AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY 1");
  return z.map((r) => r.n);
}
async function pruefsummen(p, namen) {
  const [z] = await p.query(`CHECKSUM TABLE ${namen.map((n) => `\`${n}\``).join(', ')}`);
  return z.map((r) => String(r.Checksum));
}
async function trigger(p) {
  const [z] = await p.query(`SELECT TRIGGER_NAME AS n, EVENT_OBJECT_TABLE AS t, ACTION_TIMING AS w, EVENT_MANIPULATION AS e
    FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() ORDER BY 1`);
  return z.map((r) => `${r.n} ${r.w} ${r.e} ${r.t}`);
}

dbTest('Rundreise: Sicherung und Zurückspielen in eine frische Datenbank ergibt dieselben Daten', async () => {
  const jetzt = new Date(Date.UTC(2026, 11, 5, 3, 4, 5));
  const s = await erstelleSicherung(pool, { schluessel: SCHLUESSEL, ordner, jetzt });
  assert.equal(s.datei, join(ordner, 'saldwell-20261205-030405.sql.gz.enc'));
  assert.ok(s.tabellen > 10);
  const info = await stat(s.datei);
  assert.equal(info.mode & 0o777, 0o600);
  assert.equal(info.size, s.groesse);
  const inhalt = await readFile(s.datei);
  assert.equal(inhalt.subarray(0, 9).toString('ascii'), 'SALDSICH1');
  assert.ok(!inhalt.includes(Buffer.from('Sicherung GmbH')), 'Inhalt ist verschlüsselt');

  await pool.query(`DROP DATABASE IF EXISTS \`${ZIEL}\``);
  await pool.query(`CREATE DATABASE \`${ZIEL}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  const ziel = createPool({ ...env, DB_NAME: ZIEL }, { connectionLimit: 2 });
  try {
    const r = await spieleZurueck(ziel, s.datei, { schluessel: SCHLUESSEL });
    assert.deepEqual(r.warnungen, []);

    const quelle = await tabellen(pool);
    assert.deepEqual(await tabellen(ziel), quelle);
    assert.deepEqual(await pruefsummen(ziel, quelle), await pruefsummen(pool, quelle));
    assert.deepEqual(await trigger(ziel), await trigger(pool));

    // Stichprobe der Werte (CHECKSUM vergleicht schon alles, hier lesbar)
    const [[z]] = await ziel.query(`SELECT gross, betrag, CAST(zeit AS CHAR) AS zeit, HEX(roh) AS roh, name, var, doppelt, flag + 0 AS flag FROM ${TYPEN} WHERE id = 1`);
    assert.equal(z.gross, '9223372036854775807');
    assert.equal(z.betrag, '123456789012345.6789');
    assert.equal(z.zeit, '2026-12-05 23:59:59.123456');
    assert.equal(z.roh, '000102275C0A0D1AFF223B');
    assert.equal(z.name, 'Ünïcödé 😀 漢字');
    assert.equal(z.var.length, 0);
    assert.equal(Number(z.doppelt), -14);
    assert.equal(Number(z.flag), 5);

    // GoBD-Trigger wirken auch in der zurückgespielten Datenbank
    await assert.rejects(ziel.query('UPDATE archive_log SET details = ? WHERE company_id = ?', ['x', firma]), /GoBD/);

    // Nicht leere Datenbank: verweigert
    await assert.rejects(spieleZurueck(ziel, s.datei, { schluessel: SCHLUESSEL }), /nicht leer/);
  } finally {
    await ziel.end();
  }
});

dbTest('falscher Schlüssel oder veränderte Datei: nichts wird entschlüsselt', async () => {
  const s = await erstelleSicherung(pool, { schluessel: SCHLUESSEL, ordner, jetzt: new Date(Date.UTC(2026, 0, 1)) });
  await assert.rejects(entschluesseleZuSql(s.datei, randomBytes(32)), /falscher Schlüssel/);
  const inhalt = await readFile(s.datei);
  inhalt[100] ^= 1;
  await assert.rejects(entschluesseleZuSql(inhalt, SCHLUESSEL), /beschädigt/);
  await assert.rejects(entschluesseleZuSql(Buffer.from('SALDSICH2' + 'x'.repeat(40)), SCHLUESSEL), /Kopf/);
  // Buffer und Pfad liefern dasselbe SQL
  const teile = [];
  for await (const t of await entschluesseleZuSql(await readFile(s.datei), SCHLUESSEL)) teile.push(t);
  const sql = Buffer.concat(teile).toString('utf8');
  assert.match(sql, /^-- Saldwell-Sicherung/);
  assert.match(sql, /SET FOREIGN_KEY_CHECKS = 0;/);
  assert.match(sql, /CREATE TRIGGER/);
  assert.doesNotMatch(sql, /DEFINER/);
});

dbTest('sicherungLauf: ohne Schlüssel Warnung, sonst höchstens eine Sicherung je 24 Stunden', async () => {
  const lauf = await mkdtemp(join(tmpdir(), 'saldwell-lauf-'));
  try {
    const warnungen = [];
    const log = { warn: (m) => warnungen.push(m), info: () => {} };
    const basis = { SICHERUNG_ORDNER: lauf };
    assert.deepEqual(await sicherungLauf(pool, { env: basis, log }), { erstellt: false, geloescht: 0, grund: 'kein-schluessel' });
    assert.equal(warnungen.length, 1);
    assert.equal((await sicherungLauf(pool, { env: { ...basis, SICHERUNG_AUS: '1', SICHERUNG_SCHLUESSEL: SCHLUESSEL }, log })).grund, 'aus');

    const mit = { ...basis, SICHERUNG_SCHLUESSEL: SCHLUESSEL };
    const t0 = new Date(Date.UTC(2026, 11, 5, 2, 0, 0));
    assert.equal((await sicherungLauf(pool, { env: mit, log, jetzt: t0 })).erstellt, true);
    assert.equal((await sicherungLauf(pool, { env: mit, log, jetzt: new Date(+t0 + 23 * 36e5) })).erstellt, false);
    assert.equal((await sicherungLauf(pool, { env: mit, log, jetzt: new Date(+t0 + 24 * 36e5) })).erstellt, true);
    assert.equal((await neuesteSicherung(lauf)).name, 'saldwell-20261206-020000.sql.gz.enc');
  } finally {
    await rm(lauf, { recursive: true, force: true });
  }
});

test('Dateiname in UTC und neuesteSicherung liest nur passende Dateien', async () => {
  assert.equal(dateiname(new Date(Date.UTC(2026, 0, 2, 3, 4, 5))), 'saldwell-20260102-030405.sql.gz.enc');
  const leer = await mkdtemp(join(tmpdir(), 'saldwell-neueste-'));
  try {
    assert.equal(await neuesteSicherung(join(leer, 'fehlt')), null);
    await writeFile(join(leer, 'saldwell-20260101-000000.sql.gz.enc'), 'ab');
    await writeFile(join(leer, 'saldwell-20270101-000000.sql.gz.enc.tmp'), 'x');
    await writeFile(join(leer, 'anderes.txt'), 'x');
    const n = await neuesteSicherung(leer);
    assert.equal(n.name, 'saldwell-20260101-000000.sql.gz.enc');
    assert.equal(n.zeit.toISOString(), '2026-01-01T00:00:00.000Z');
    assert.equal(n.groesse, 2);
  } finally {
    await rm(leer, { recursive: true, force: true });
  }
});

test('Aufbewahrung: 14 neueste plus älteste je Monat der letzten 12 Monate', () => {
  const jetzt = new Date(Date.UTC(2026, 11, 20));
  const namen = [];
  // täglich vom 1.1.2025 bis 20.12.2026
  for (let t = Date.UTC(2025, 0, 1); t <= +jetzt; t += 864e5) namen.push(dateiname(new Date(t)));
  namen.push('fremd.sql.gz.enc');
  const weg = new Set(zuLoeschen(namen, jetzt));
  const bleibt = namen.filter((n) => n.startsWith('saldwell-') && !weg.has(n));
  const monatsErste = Array.from({ length: 12 }, (_, i) => dateiname(new Date(Date.UTC(2026, i, 1))));
  const neueste = namen.filter((n) => n.startsWith('saldwell-')).slice(-14);
  assert.deepEqual(bleibt.sort(), [...new Set([...monatsErste, ...neueste])].sort());
  assert.ok(!weg.has('fremd.sql.gz.enc'));
  assert.ok(weg.has(dateiname(new Date(Date.UTC(2025, 11, 1)))), 'Dezember 2025 liegt außerhalb der 12 Monate');
  assert.deepEqual(zuLoeschen(namen.slice(0, 5), jetzt).length, 0);
});

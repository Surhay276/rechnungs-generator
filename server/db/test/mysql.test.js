// Integrationstests gegen eine echte MySQL/MariaDB.
// Laufen nur, wenn DB_HOST gesetzt ist, sonst werden sie übersprungen.
// Schutz: DB_NAME muss "test" enthalten (oder DB_TEST_ALLOW=1), damit nie
// versehentlich gegen die Produktionsdatenbank getestet wird.
// Beispiel: DB_HOST=127.0.0.1 DB_USER=root DB_PASSWORD=test DB_NAME=saldwell_test npm run test:db
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPool, ping } from '../pool.js';
import { migrate, loadMigrations, MIGRATIONS_DIR } from '../migrate.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank); DB_TEST_ALLOW=1 erzwingt'
    : null;

let pool;
before(() => { if (!SKIP) pool = createPool(env, { connectionLimit: 4 }); });
after(async () => { if (pool) await pool.end(); });

/** Test, der ohne Datenbank sauber übersprungen wird. */
function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

const sha = (s) => createHash('sha256').update(s).digest();
// ULID-ähnliche Test-ID (26 Zeichen Crockford-Base32)
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const uid = () => Array.from(randomBytes(26), (b) => ALPHABET[b % 32]).join('');

async function tempOrdner(dateien) {
  const dir = await mkdtemp(join(tmpdir(), 'saldwell-mig-'));
  for (const [name, inhalt] of Object.entries(dateien)) await writeFile(join(dir, name), inhalt);
  return dir;
}

/** Eigene Tabellen und Protokolltabelle pro Test, damit nichts kollidiert. */
function temp() {
  const p = `tmig_${randomBytes(4).toString('hex')}`;
  return { p, table: `${p}_schema`, async aufraeumen(tabellen) {
    for (const t of [...tabellen.map((x) => `${p}_${x}`), `${p}_schema`]) await pool.query(`DROP TABLE IF EXISTS \`${t}\``);
  } };
}

dbTest('Verbindung: Ping und Sitzungszeitzone UTC', async () => {
  assert.equal(await ping(pool), true);
  const [[r]] = await pool.query('SELECT @@session.time_zone AS tz');
  assert.equal(r.tz, '+00:00');
});

dbTest('Migration 001 läuft, zweiter Lauf tut nichts', async () => {
  const erster = await migrate(pool);
  const dateien = await loadMigrations(MIGRATIONS_DIR);
  assert.equal(erster.applied.length + erster.alreadyApplied, dateien.length);

  const zweiter = await migrate(pool);
  assert.equal(zweiter.applied.length, 0);
  assert.equal(zweiter.alreadyApplied, dateien.length);

  const [zeilen] = await pool.query('SELECT version, name, checksum, applied_at FROM schema_migrations ORDER BY version');
  assert.equal(zeilen[0].version, 1);
  assert.equal(zeilen[0].name, 'init');
  assert.equal(zeilen[0].checksum, dateien[0].checksum);
  assert.ok(zeilen[0].applied_at instanceof Date);

  const [tabellen] = await pool.query(
    'SELECT table_name AS t, engine AS e, table_collation AS c FROM information_schema.tables WHERE table_schema = DATABASE()');
  const map = new Map(tabellen.map((x) => [x.t ?? x.T ?? x.TABLE_NAME, x]));
  for (const t of ['users', 'sessions', 'email_tokens', 'companies', 'company_members', 'audit_log']) {
    assert.ok(map.has(t), `Tabelle ${t} fehlt`);
    assert.equal(map.get(t).e, 'InnoDB');
    assert.equal(map.get(t).c, 'utf8mb4_unicode_ci');
  }
});

dbTest('Schema: Unique, Fremdschlüssel, ENUM und Kaskaden greifen', async () => {
  await migrate(pool);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const u1 = uid();
    const mail = `test-${u1.toLowerCase()}@example.org`;
    await conn.query('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', [u1, mail, 'x']);
    const [[u]] = await conn.query('SELECT locale, created_at, updated_at FROM users WHERE id = ?', [u1]);
    assert.equal(u.locale, 'de');
    assert.ok(u.created_at instanceof Date);
    assert.ok(Math.abs(u.created_at.getTime() - Date.now()) < 5 * 60_000, 'created_at ist UTC');

    // doppelte E-Mail, auch in anderer Schreibweise
    await assert.rejects(conn.query('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', [uid(), mail.toUpperCase(), 'x']),
      (e) => e.code === 'ER_DUP_ENTRY');
    // ungültige Sprache
    await assert.rejects(conn.query('INSERT INTO users (id, email, password_hash, locale) VALUES (?, ?, ?, ?)', [uid(), `l-${mail}`, 'x', 'fr']),
      (e) => /ER_DATA_TOO_LONG|WARN_DATA_TRUNCATED|ER_TRUNCATED/.test(e.code));
    // Sitzung für unbekannten Nutzer
    await assert.rejects(conn.query('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, UTC_TIMESTAMP(3))', [sha('a'), uid()]),
      (e) => e.code === 'ER_NO_REFERENCED_ROW_2');

    // Firma + Mitglied; Nutzer mit Firma lässt sich nicht löschen
    const c1 = uid();
    await conn.query('INSERT INTO companies (id, owner_user_id, name) VALUES (?, ?, ?)', [c1, u1, 'Test GmbH']);
    await conn.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [c1, u1]);
    await assert.rejects(conn.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'member')", [c1, u1]),
      (e) => e.code === 'ER_DUP_ENTRY');
    await assert.rejects(conn.query('DELETE FROM users WHERE id = ?', [u1]), (e) => e.code === 'ER_ROW_IS_REFERENCED_2');

    // Sitzung und Token werden mit dem Nutzer gelöscht (Kaskade)
    const u2 = uid();
    await conn.query('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', [u2, `b-${mail}`, 'x']);
    await conn.query('INSERT INTO sessions (id, user_id, expires_at, ip_hash) VALUES (?, ?, UTC_TIMESTAMP(3) + INTERVAL 1 DAY, ?)', [sha(u2), u2, sha('ip')]);
    await conn.query("INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, 'verify', UTC_TIMESTAMP(3))", [sha(`t${u2}`), u2]);
    await conn.query('DELETE FROM users WHERE id = ?', [u2]);
    const [[n]] = await conn.query('SELECT (SELECT COUNT(*) FROM sessions WHERE user_id = ?) AS s, (SELECT COUNT(*) FROM email_tokens WHERE user_id = ?) AS t', [u2, u2]);
    assert.equal(Number(n.s) + Number(n.t), 0);

    // Audit-Log: JSON, BIGINT-ID als Text
    const [ins] = await conn.query("INSERT INTO audit_log (company_id, user_id, action, entity, entity_id, details) VALUES (?, ?, 'company.create', 'company', ?, ?)",
      [c1, u1, c1, JSON.stringify({ name: 'Test GmbH', ä: 'ü' })]);
    const [[a]] = await conn.query('SELECT id, details FROM audit_log WHERE id = ?', [ins.insertId]);
    assert.equal(typeof a.id, 'string');
    const details = typeof a.details === 'string' ? JSON.parse(a.details) : a.details; // MariaDB liefert Text
    assert.deepEqual(details, { name: 'Test GmbH', ä: 'ü' });
  } finally {
    await conn.rollback().catch(() => {});
    conn.release();
  }
});

dbTest('Geänderte Prüfsumme einer angewandten Migration wird erkannt', async () => {
  const t = temp();
  const dir = await tempOrdner({
    '001_a.sql': `CREATE TABLE ${t.p}_a (id INT PRIMARY KEY) ENGINE=InnoDB;\n`,
    '002_b.sql': `INSERT INTO ${t.p}_a VALUES (1);\nINSERT INTO ${t.p}_a VALUES (2);\n`,
  });
  try {
    const r1 = await migrate(pool, { dir, table: t.table });
    assert.deepEqual(r1.applied.map((x) => x.version), [1, 2]);
    assert.equal((await migrate(pool, { dir, table: t.table })).applied.length, 0);

    await writeFile(join(dir, '002_b.sql'), `INSERT INTO ${t.p}_a VALUES (3);\n`);
    await writeFile(join(dir, '003_c.sql'), `INSERT INTO ${t.p}_a VALUES (4);\n`);
    await assert.rejects(migrate(pool, { dir, table: t.table }), /Prüfsumme geändert: Migration 002_b\.sql/);
    // nichts ausgeführt, auch 003 nicht
    const [rows] = await pool.query(`SELECT id FROM ${t.p}_a ORDER BY id`);
    assert.deepEqual(rows.map((r) => r.id), [1, 2]);
  } finally {
    await t.aufraeumen(['a']);
    await rm(dir, { recursive: true, force: true });
  }
});

dbTest('Fehlgeschlagene DML-Migration wird zurückgerollt und nicht eingetragen', async () => {
  const t = temp();
  const dir = await tempOrdner({
    '001_a.sql': `CREATE TABLE ${t.p}_a (id INT PRIMARY KEY) ENGINE=InnoDB;\n`,
    '002_b.sql': `INSERT INTO ${t.p}_a VALUES (1);\nINSERT INTO ${t.p}_a VALUES (1);\n`, // doppelter Schlüssel
  });
  try {
    await assert.rejects(migrate(pool, { dir, table: t.table }), /Migration 002_b\.sql, Anweisung 2\/2/);
    const [rows] = await pool.query(`SELECT COUNT(*) AS n FROM ${t.p}_a`);
    assert.equal(Number(rows[0].n), 0);
    const [log] = await pool.query(`SELECT version FROM \`${t.table}\``);
    assert.deepEqual(log.map((r) => r.version), [1]);
  } finally {
    await t.aufraeumen(['a']);
    await rm(dir, { recursive: true, force: true });
  }
});

dbTest('Parallele Läufe: Sperre sorgt für genau eine Ausführung', async () => {
  const t = temp();
  const dir = await tempOrdner({
    '001_a.sql': `CREATE TABLE ${t.p}_a (id INT AUTO_INCREMENT PRIMARY KEY) ENGINE=InnoDB;\n`,
    '002_b.sql': `INSERT INTO ${t.p}_a VALUES (NULL);\n`,
  });
  try {
    const [r1, r2] = await Promise.all([
      migrate(pool, { dir, table: t.table }),
      migrate(pool, { dir, table: t.table }),
    ]);
    assert.equal(r1.applied.length + r2.applied.length, 2);
    const [rows] = await pool.query(`SELECT COUNT(*) AS n FROM ${t.p}_a`);
    assert.equal(Number(rows[0].n), 1);
  } finally {
    await t.aufraeumen(['a']);
    await rm(dir, { recursive: true, force: true });
  }
});

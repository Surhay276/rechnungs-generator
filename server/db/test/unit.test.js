// Unit-Tests ohne Datenbank: laufen immer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { splitSql, checksum, loadMigrations, MIGRATIONS_DIR } from '../migrate.js';
import { readDbConfig, isDbConfigured } from '../pool.js';

async function tempOrdner(dateien) {
  const dir = await mkdtemp(join(tmpdir(), 'saldwell-mig-'));
  for (const [name, inhalt] of Object.entries(dateien)) await writeFile(join(dir, name), inhalt);
  return dir;
}

test('splitSql: trennt an ; am Zeilenende, entfernt Kommentare', () => {
  const sql = [
    '-- Kopfkommentar',
    '# Raute-Kommentar',
    'CREATE TABLE a (',
    "  x VARCHAR(10) DEFAULT 'a;b' -- Semikolon mitten in der Zeile trennt nicht",
    ');',
    '',
    'INSERT INTO a VALUES (1);   ',
    'INSERT INTO a',
    '  VALUES (2)',
  ].join('\r\n');
  const st = splitSql(sql);
  assert.equal(st.length, 3);
  assert.match(st[0], /^CREATE TABLE a \(/);
  assert.match(st[0], /'a;b'/);
  assert.ok(!st[0].endsWith(';'));
  assert.equal(st[1], 'INSERT INTO a VALUES (1)');
  assert.equal(st[2], 'INSERT INTO a\n  VALUES (2)');
});

test('splitSql: leere Eingabe und reine Kommentare ergeben nichts', () => {
  assert.deepEqual(splitSql(''), []);
  assert.deepEqual(splitSql('-- nur Kommentar\n\n;\n'), []);
});

test('checksum: SHA-256 hex, unabhängig von CRLF/LF', () => {
  assert.equal(checksum(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(checksum('a\r\nb\r\n'), checksum('a\nb\n'));
  assert.notEqual(checksum('a\nb\n'), checksum('a\nc\n'));
  assert.match(checksum('x'), /^[0-9a-f]{64}$/);
});

test('loadMigrations: numerische Reihenfolge, andere Dateien ignoriert', async () => {
  const dir = await tempOrdner({
    '010_zehn.sql': 'SELECT 10;',
    '002_zwei.sql': 'SELECT 2;',
    '001_eins.sql': 'SELECT 1;',
    'README.md': 'kein SQL',
    '.gitkeep': '',
  });
  try {
    const m = await loadMigrations(dir);
    assert.deepEqual(m.map((x) => x.version), [1, 2, 10]);
    assert.deepEqual(m.map((x) => x.name), ['eins', 'zwei', 'zehn']);
    assert.equal(m[0].checksum, checksum('SELECT 1;'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('loadMigrations: falscher Name oder doppelte Nummer bricht ab', async () => {
  const d1 = await tempOrdner({ '001_a.sql': '', 'init.sql': '' });
  const d2 = await tempOrdner({ '001_a.sql': '', '001_b.sql': '' });
  try {
    await assert.rejects(loadMigrations(d1), /Ungültiger Migrationsname "init.sql"/);
    await assert.rejects(loadMigrations(d2), /Doppelte Migrationsnummer 1/);
  } finally {
    await rm(d1, { recursive: true, force: true });
    await rm(d2, { recursive: true, force: true });
  }
});

test('Migrationsordner: 001_init vorhanden und zerlegbar', async () => {
  const m = await loadMigrations(MIGRATIONS_DIR);
  assert.equal(m[0].version, 1);
  assert.equal(m[0].name, 'init');
  const st = splitSql(m[0].sql);
  assert.equal(st.length, 6);
  for (const t of ['users', 'sessions', 'email_tokens', 'companies', 'company_members', 'audit_log']) {
    assert.ok(st.some((s) => s.startsWith(`CREATE TABLE ${t} (`)), t);
  }
});

test('readDbConfig: fehlende Variablen werden genannt, Passwort nie', () => {
  const geheim = 'S3hrGeheim!';
  assert.throws(() => readDbConfig({ DB_PASSWORD: geheim }), (err) => {
    assert.match(err.message, /DB_HOST, DB_USER, DB_NAME/);
    assert.ok(!err.message.includes(geheim));
    return true;
  });
  assert.equal(isDbConfigured({}), false);
  const env = { DB_HOST: '127.0.0.1', DB_USER: 'u', DB_PASSWORD: geheim, DB_NAME: 'saldwell_test' };
  assert.equal(isDbConfigured(env), true);
  const cfg = readDbConfig(env);
  assert.equal(cfg.port, 3306);
  assert.equal(cfg.database, 'saldwell_test');
  assert.equal(cfg.allowPublicKeyRetrieval, true); // Loopback
  assert.equal(readDbConfig({ ...env, DB_HOST: 'db.example.org' }).allowPublicKeyRetrieval, false);
  assert.throws(() => readDbConfig({ ...env, DB_PORT: 'abc' }), (err) => !err.message.includes(geheim) && /DB_PORT/.test(err.message));
});

test('readDbConfig: fremde Admin-Datenbank wird verweigert', () => {
  assert.throws(() => readDbConfig({ DB_HOST: '127.0.0.1', DB_USER: 'u', DB_PASSWORD: 'x', DB_NAME: 'u351395996_surhay_admin' }),
    /darf von Saldwell nicht benutzt werden/);
});

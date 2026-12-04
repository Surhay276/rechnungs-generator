// Migrations-Runner für MySQL/MariaDB.
//
// Aufruf als CLI:   npm run db:migrate          (liest DB_* aus der Umgebung)
//                   node server/db/migrate.js --status   (nur anzeigen)
// Als Funktion:     await migrate(pool, { dir })
//
// Ablauf:
//  1. Sperre per GET_LOCK('saldwell_migrate', 30), damit nie zwei Läufe
//     gleichzeitig migrieren (z. B. zwei App-Instanzen beim Start).
//  2. Tabelle schema_migrations anlegen, falls nötig.
//  3. Dateien NNN_name.sql aus dem Ordner in Zahlenreihenfolge lesen.
//  4. Bereits angewandte Migrationen: Prüfsumme (SHA-256) vergleichen. Wurde
//     eine angewandte Datei nachträglich geändert → Abbruch. Angewandte
//     Migrationen werden nie verändert, sondern durch eine neue ersetzt.
//  5. Offene Migrationen der Reihe nach ausführen und eintragen.
//
// Transaktionen: Jede Migration läuft in BEGIN … COMMIT. ACHTUNG: MySQL und
// MariaDB committen DDL (CREATE/ALTER/DROP TABLE, CREATE INDEX …) implizit.
// Eine Datei, die nach einer DDL-Anweisung scheitert, bleibt also teilweise
// angewandt und wird NICHT eingetragen; sie muss von Hand bereinigt werden.
// Deshalb: Migrationen klein halten, idealerweise DDL und Datenänderungen
// (INSERT/UPDATE) in getrennte Dateien. Reine DML-Migrationen werden bei
// einem Fehler vollständig zurückgerollt.
//
// Mehrere Anweisungen pro Datei: Getrennt wird an einem ';' am ZEILENENDE
// (siehe splitSql). Ein ';' mitten in einer Zeile oder in einem Text, der
// nicht am Zeilenende steht, trennt nicht. Stored Procedures/Trigger mit
// BEGIN … END werden nicht unterstützt.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations');
export const LOCK_NAME = 'saldwell_migrate';
export const LOCK_TIMEOUT_S = 30;

const DATEINAME = /^(\d{3,})_([a-z0-9][a-z0-9_-]*)\.sql$/i;

/** SHA-256 (hex) des Dateiinhalts; Zeilenenden werden auf LF vereinheitlicht. */
export function checksum(text) {
  return createHash('sha256').update(String(text).replace(/\r\n?/g, '\n'), 'utf8').digest('hex');
}

/**
 * Zerlegt SQL in einzelne Anweisungen. Eine Anweisung endet an einer Zeile,
 * deren letztes Nicht-Leerzeichen ein ';' ist. Reine Kommentarzeilen
 * ("-- …", "# …") werden entfernt; Blöcke ohne Inhalt fallen weg.
 * @returns {string[]} Anweisungen ohne abschließendes ';'
 */
export function splitSql(text) {
  const zeilen = String(text).replace(/\r\n?/g, '\n').split('\n');
  const statements = [];
  let puffer = [];
  const abschliessen = () => {
    const sql = puffer.join('\n').trim();
    if (sql) statements.push(sql);
    puffer = [];
  };
  for (const zeile of zeilen) {
    const t = zeile.trim();
    if (t === '' && puffer.length === 0) continue;
    if (/^(--(\s|$)|#)/.test(t)) continue;
    if (t.endsWith(';')) {
      puffer.push(zeile.replace(/;\s*$/, ''));
      abschliessen();
    } else {
      puffer.push(zeile);
    }
  }
  abschliessen(); // letzte Anweisung ohne ';' ist erlaubt
  return statements;
}

/**
 * Liest die Migrationsdateien eines Ordners, sortiert nach Versionsnummer.
 * Andere Dateien (README, .gitkeep) werden ignoriert; .sql-Dateien mit
 * falschem Namen oder doppelte Versionsnummern führen zum Abbruch.
 * @returns {Promise<{version:number,name:string,file:string,sql:string,checksum:string}[]>}
 */
export async function loadMigrations(dir = MIGRATIONS_DIR) {
  const eintraege = await readdir(dir, { withFileTypes: true });
  const dateien = eintraege.filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.sql')).map((e) => e.name);
  const liste = [];
  for (const datei of dateien) {
    const m = DATEINAME.exec(datei);
    if (!m) throw new Error(`Ungültiger Migrationsname "${datei}": erwartet NNN_name.sql (z. B. 002_rechnungen.sql).`);
    liste.push({ version: Number(m[1]), name: m[2], file: datei });
  }
  liste.sort((a, b) => a.version - b.version);
  for (let i = 1; i < liste.length; i++) {
    if (liste[i].version === liste[i - 1].version) {
      throw new Error(`Doppelte Migrationsnummer ${liste[i].version}: ${liste[i - 1].file} und ${liste[i].file}.`);
    }
  }
  for (const mig of liste) {
    mig.sql = await readFile(join(dir, mig.file), 'utf8');
    mig.checksum = checksum(mig.sql);
  }
  return liste;
}

function pruefeTabellenname(name) {
  if (!/^[a-z_][a-z0-9_]{0,63}$/i.test(name)) throw new Error(`Ungültiger Tabellenname: ${name}`);
  return name;
}

/**
 * Führt alle offenen Migrationen aus.
 * @param {import('mysql2/promise').Pool} pool
 * @param {object} [opts]
 * @param {string} [opts.dir] Ordner mit NNN_name.sql (Standard: server/db/migrations)
 * @param {string} [opts.table] Name der Protokolltabelle (Standard: schema_migrations; für Tests)
 * @param {string} [opts.lockName] Name der Sperre (Standard: saldwell_migrate)
 * @param {boolean} [opts.dryRun] nur prüfen und offene Migrationen melden
 * @param {(msg:string)=>void} [opts.log]
 * @returns {Promise<{applied:{version:number,name:string}[], pending:{version:number,name:string}[], alreadyApplied:number}>}
 */
export async function migrate(pool, opts = {}) {
  const dir = opts.dir ?? MIGRATIONS_DIR;
  const table = pruefeTabellenname(opts.table ?? 'schema_migrations');
  const lockName = opts.lockName ?? LOCK_NAME;
  const log = opts.log ?? (() => {});
  const migrationen = await loadMigrations(dir);

  const conn = await pool.getConnection();
  let gesperrt = false;
  try {
    await conn.query("SET time_zone = '+00:00'");
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, ?) AS ok', [lockName, LOCK_TIMEOUT_S]);
    if (lock.ok === null || Number(lock.ok) !== 1) {
      throw new Error(`Migrationssperre "${lockName}" nicht erhalten (nach ${LOCK_TIMEOUT_S} s). Läuft bereits eine andere Migration?`);
    }
    gesperrt = true;

    await conn.query(`CREATE TABLE IF NOT EXISTS \`${table}\` (
      version INT UNSIGNED NOT NULL PRIMARY KEY,
      name VARCHAR(200) NOT NULL,
      checksum CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      applied_at DATETIME(3) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    const [zeilen] = await conn.query(`SELECT version, name, checksum FROM \`${table}\` ORDER BY version`);
    const angewandt = new Map(zeilen.map((z) => [Number(z.version), z]));

    for (const mig of migrationen) {
      const alt = angewandt.get(mig.version);
      if (alt && alt.checksum !== mig.checksum) {
        throw new Error(`Prüfsumme geändert: Migration ${mig.file} wurde bereits angewandt, die Datei ist aber verändert worden `
          + `(gespeichert ${alt.checksum.slice(0, 12)}…, jetzt ${mig.checksum.slice(0, 12)}…). `
          + 'Angewandte Migrationen nie ändern. Änderung als neue Migration anlegen. Abbruch, nichts ausgeführt.');
      }
    }
    const bekannt = new Set(migrationen.map((m) => m.version));
    for (const v of angewandt.keys()) {
      if (!bekannt.has(v)) log(`Warnung: Migration ${v} (${angewandt.get(v).name}) ist eingetragen, die Datei fehlt.`);
    }

    const offen = migrationen.filter((m) => !angewandt.has(m.version));
    const ergebnis = {
      applied: [],
      pending: offen.map(({ version, name }) => ({ version, name })),
      alreadyApplied: migrationen.length - offen.length,
    };
    if (opts.dryRun || offen.length === 0) {
      if (offen.length === 0) log('Datenbank ist aktuell, keine offenen Migrationen.');
      return ergebnis;
    }

    for (const mig of offen) {
      const statements = splitSql(mig.sql);
      const start = Date.now();
      await conn.beginTransaction();
      try {
        for (let i = 0; i < statements.length; i++) {
          try {
            await conn.query(statements[i]);
          } catch (err) {
            err.message = `Migration ${mig.file}, Anweisung ${i + 1}/${statements.length}: ${err.message}`;
            throw err;
          }
        }
        await conn.query(`INSERT INTO \`${table}\` (version, name, checksum, applied_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))`,
          [mig.version, mig.name, mig.checksum]);
        await conn.commit();
      } catch (err) {
        await conn.rollback().catch(() => {});
        err.message += ' (DDL wird von MySQL sofort festgeschrieben: bereits ausgeführte Tabellenänderungen dieser Datei ggf. von Hand zurücknehmen.)';
        throw err;
      }
      ergebnis.applied.push({ version: mig.version, name: mig.name });
      log(`Angewandt: ${mig.file} (${statements.length} Anweisungen, ${Date.now() - start} ms)`);
    }
    return ergebnis;
  } finally {
    if (gesperrt) await conn.query('SELECT RELEASE_LOCK(?)', [lockName]).catch(() => {});
    conn.release();
  }
}

// ---- CLI ---------------------------------------------------------------
async function main(argv) {
  const { createPool } = await import('./pool.js');
  const { ladeEnvDatei } = await import('../config.js').catch(() => ({}));
  if (typeof ladeEnvDatei === 'function') ladeEnvDatei();
  const dryRun = argv.includes('--status') || argv.includes('--dry-run');
  const dirArg = argv.find((a) => a.startsWith('--dir='));
  const pool = createPool(process.env, { connectionLimit: 1 });
  try {
    const r = await migrate(pool, {
      dir: dirArg ? resolve(dirArg.slice(6)) : MIGRATIONS_DIR,
      dryRun,
      log: (m) => console.log(m),
    });
    if (dryRun) {
      console.log(`Angewandt: ${r.alreadyApplied}, offen: ${r.pending.length}`);
      for (const p of r.pending) console.log(`  offen: ${String(p.version).padStart(3, '0')}_${p.name}`);
    } else {
      console.log(`Fertig: ${r.applied.length} neu angewandt, ${r.alreadyApplied} waren bereits angewandt.`);
    }
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(`Migration fehlgeschlagen: ${err.message}`);
    process.exitCode = 1;
  });
}

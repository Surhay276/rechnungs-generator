// Verschlüsselte Datenbank-Sicherung (TP26) und Zurückspielen.
// Dateiformat: 'SALDSICH1' (9 Byte) + IV (12) + AES-256-GCM(gzip(SQL)) + Auth-Tag (16).
// Das SQL folgt dem Muster von mysqldump (SET-Kopf, CREATE TABLE, INSERTs, Trigger mit
// DELIMITER ;;): im Notfall geht es nach dem Entschlüsseln auch mit `mysql < datei.sql`.
// Speicher bleibt klein: Zeilen kommen als Stream vom Server und fließen durch gzip und
// Cipher direkt in die Datei. Alle Tabellen liegen in einem konsistenten Schnappschuss.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, mkdir, open, readdir, rename, stat, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable, Writable, pipeline } from 'node:stream';
import { pipeline as pipelineAsync } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createGunzip, createGzip } from 'node:zlib';
import mysql from 'mysql2';

export const KOPF = Buffer.from('SALDSICH1', 'ascii');
const IV_LAENGE = 12;
const TAG_LAENGE = 16;
const MUSTER = /^saldwell-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.sql\.gz\.enc$/;
const VERBOTEN = ['u351395996_surhay_admin'];
const STAPEL = 500;
const STAPEL_BYTES = 1 << 20; // ein INSERT bleibt weit unter max_allowed_packet (16 MB)
const TAG_MS = 864e5;
export const BEHALTEN_NEUESTE = 14;
export const BEHALTEN_MONATE = 12;
/** Standardordner: neben dem App-Ordner, damit ein Deploy ihn nicht überschreibt. */
export const STANDARD_ORDNER = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'saldwell-sicherungen');

/** Schlüssel aus base64 (SICHERUNG_SCHLUESSEL) oder Buffer; wirft ohne den Wert zu nennen. */
export function schluesselLesen(wert) {
  const buf = Buffer.isBuffer(wert) ? wert : Buffer.from(String(wert ?? ''), 'base64');
  if (buf.length !== 32) throw new Error('SICHERUNG_SCHLUESSEL muss 32 Byte (base64) lang sein.');
  return buf;
}

const zweistellig = (n) => String(n).padStart(2, '0');
/** Dateiname zur Zeit (UTC): saldwell-JJJJMMTT-HHMMSS.sql.gz.enc */
export function dateiname(zeit) {
  const d = zeit;
  return `saldwell-${d.getUTCFullYear()}${zweistellig(d.getUTCMonth() + 1)}${zweistellig(d.getUTCDate())}`
    + `-${zweistellig(d.getUTCHours())}${zweistellig(d.getUTCMinutes())}${zweistellig(d.getUTCSeconds())}.sql.gz.enc`;
}

function zeitAusName(name) {
  const m = MUSTER.exec(name);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null;
}

const name = (bezeichner) => `\`${String(bezeichner).replace(/`/g, '``')}\``;
// DEFINER weglassen: beim Zurückspielen gehört alles dem Nutzer, der zurückspielt (ohne SUPER sonst Fehler).
const ohneDefiner = (sql) => sql.replace(/\s+DEFINER\s*=\s*(`[^`]*`|'[^']*'|\S+)@(`[^`]*`|'[^']*'|\S+)/i, '');

// Werte kommen roh (typeCast: false) als Bytes: Binärspalten schreibt escape als X'hex', alles andere
// als Server-Text. DATETIME, DECIMAL und BIGINT bleiben so exakt, wie die Datenbank sie liefert.
const BINAER = /^(tiny|medium|long)?blob$|^(var)?binary$|^bit$|^(geometry|point|linestring|polygon|multi\w+|geometrycollection)$/i;

/** Erzeugt das SQL der Sicherung Stück für Stück (eine Verbindung, Schnappschuss). */
async function* sqlStuecke(conn, jetzt) {
  const kern = conn.connection;
  await conn.query("SET time_zone = '+00:00'");
  await conn.query('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');
  const [[{ db }]] = await conn.query('SELECT DATABASE() AS db');
  yield `-- Saldwell-Sicherung der Datenbank ${db}, ${jetzt.toISOString()}\n`
    + 'SET NAMES utf8mb4;\nSET time_zone = \'+00:00\';\nSET FOREIGN_KEY_CHECKS = 0;\nSET UNIQUE_CHECKS = 0;\n'
    + "SET SESSION sql_mode = 'NO_AUTO_VALUE_ON_ZERO';\n";

  const [objekte] = await conn.query('SHOW FULL TABLES');
  const spalteName = Object.keys(objekte[0] ?? {})[0];
  const tabellen = objekte.filter((o) => o.Table_type === 'BASE TABLE').map((o) => o[spalteName]).sort();
  const views = objekte.filter((o) => o.Table_type === 'VIEW').map((o) => o[spalteName]).sort();

  for (const t of tabellen) {
    const [[erstellt]] = await conn.query(`SHOW CREATE TABLE ${name(t)}`);
    yield `\n${erstellt['Create Table']};\n`;
    // Generierte Spalten berechnet die Datenbank selbst, sie dürfen nicht im INSERT stehen
    const [spalten] = await conn.query(
      `SELECT COLUMN_NAME AS n, EXTRA AS e, DATA_TYPE AS typ FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`, [t]);
    const eingabe = spalten.filter((s) => !/\b(VIRTUAL|STORED|PERSISTENT)\b/i.test(s.e));
    const liste = eingabe.map((s) => s.n);
    const binaer = eingabe.map((s) => BINAER.test(s.typ));
    const kopf = `INSERT INTO ${name(t)} (${liste.map(name).join(', ')}) VALUES `;
    let werte = [];
    let bytes = 0;
    const zeilen = kern.query({ sql: `SELECT ${liste.map(name).join(', ')} FROM ${name(t)}`, rowsAsArray: true, typeCast: false }).stream();
    for await (const zeile of zeilen) {
      const text = `(${zeile.map((w, i) => mysql.escape(w === null || binaer[i] ? w : w.toString('utf8'))).join(',')})`;
      werte.push(text);
      bytes += text.length;
      if (werte.length >= STAPEL || bytes >= STAPEL_BYTES) {
        yield `${kopf}${werte.join(',')};\n`;
        werte = [];
        bytes = 0;
      }
    }
    if (werte.length) yield `${kopf}${werte.join(',')};\n`;
  }

  // shortcut: Views in Namensreihenfolge; Views auf Views brauchen sonst eine Sortierung nach Abhängigkeit
  for (const v of views) {
    const [[erstellt]] = await conn.query(`SHOW CREATE VIEW ${name(v)}`);
    yield `\n${ohneDefiner(erstellt['Create View'])};\n`;
  }

  const [trigger] = await conn.query(
    `SELECT TRIGGER_NAME AS n FROM information_schema.TRIGGERS
      WHERE TRIGGER_SCHEMA = DATABASE() ORDER BY EVENT_OBJECT_TABLE, ACTION_TIMING, EVENT_MANIPULATION, ACTION_ORDER`);
  for (const { n } of trigger) {
    const [[t]] = await conn.query(`SHOW CREATE TRIGGER ${name(n)}`);
    // Trigger rechnen mit dem sql_mode ihrer Anlage
    yield `\nSET SESSION sql_mode = ${mysql.escape(t.sql_mode)};\nDELIMITER ;;\n${ohneDefiner(t['SQL Original Statement'])};;\nDELIMITER ;\n`;
  }
  yield '\nSET FOREIGN_KEY_CHECKS = 1;\nSET UNIQUE_CHECKS = 1;\n';
  await conn.query('COMMIT');
  return tabellen.length;
}

/**
 * Schreibt eine verschlüsselte Sicherung der aktuellen Datenbank in ordner (atomar über .tmp, Rechte 0600).
 * @param {import('mysql2/promise').Pool} pool
 * @param {{ schluessel: string|Buffer, ordner: string, jetzt?: Date }} o
 * @returns {Promise<{ datei: string, groesse: number, tabellen: number }>}
 */
export async function erstelleSicherung(pool, { schluessel, ordner, jetzt = new Date() }) {
  const key = schluesselLesen(schluessel);
  await mkdir(ordner, { recursive: true, mode: 0o700 });
  const datei = join(ordner, dateiname(jetzt));
  const tmp = `${datei}.tmp`;
  const iv = randomBytes(IV_LAENGE);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const conn = await pool.getConnection();
  let tabellen = 0;
  try {
    const quelle = sqlStuecke(conn, jetzt);
    const sql = Readable.from((async function* () { tabellen = yield* quelle; })());
    await pipelineAsync(sql, createGzip(), cipher, async function* (verschluesselt) {
      yield Buffer.concat([KOPF, iv]);
      for await (const stueck of verschluesselt) yield stueck;
      yield cipher.getAuthTag();
    }, createWriteStream(tmp, { mode: 0o600 }));
    await chmod(tmp, 0o600);
    await rename(tmp, datei);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    await conn.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
  const { size } = await stat(datei);
  return { datei, groesse: size, tabellen };
}

/** Neueste Sicherung im Ordner (nur Dateien mit Namensmuster) oder null. */
export async function neuesteSicherung(ordner) {
  const namen = await sicherungsNamen(ordner);
  if (!namen.length) return null;
  const neueste = namen.at(-1);
  const pfad = join(ordner, neueste);
  const { size } = await stat(pfad);
  return { pfad, name: neueste, zeit: zeitAusName(neueste), groesse: size };
}

async function sicherungsNamen(ordner) {
  try {
    return (await readdir(ordner)).filter((n) => MUSTER.test(n)).sort();
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

/**
 * Aufbewahrung: die 14 neuesten plus die älteste jedes Kalendermonats der letzten 12 Monate
 * (laufender Monat mitgezählt). Gibt die Namen zurück, die gelöscht werden dürfen.
 */
export function zuLoeschen(namen, jetzt) {
  const sortiert = namen.filter((n) => MUSTER.test(n)).sort();
  const behalten = new Set(sortiert.slice(-BEHALTEN_NEUESTE));
  const grenze = new Date(Date.UTC(jetzt.getUTCFullYear(), jetzt.getUTCMonth() - (BEHALTEN_MONATE - 1), 1));
  const monate = new Set();
  for (const n of sortiert) {
    const zeit = zeitAusName(n);
    const monat = n.slice(9, 15); // JJJJMM
    if (zeit >= grenze && !monate.has(monat)) {
      monate.add(monat);
      behalten.add(n);
    }
  }
  return sortiert.filter((n) => !behalten.has(n));
}

/**
 * Zeitplan-Job (server/plus/zeitplan.js): sichert, wenn die neueste Sicherung älter als 24 h ist,
 * und räumt danach nach der Aufbewahrungsregel auf. Ohne Schlüssel nur eine Warnung.
 * @returns {Promise<{ erstellt: boolean, geloescht: number, grund?: string, datei?: string }>}
 */
export async function sicherungLauf(pool, { jetzt = new Date(), log = console, env = process.env } = {}) {
  if (env.SICHERUNG_AUS === '1') return { erstellt: false, geloescht: 0, grund: 'aus' };
  if (!env.SICHERUNG_SCHLUESSEL) {
    log.warn?.('Sicherung: SICHERUNG_SCHLUESSEL fehlt, es wird keine Datenbank-Sicherung erstellt.');
    return { erstellt: false, geloescht: 0, grund: 'kein-schluessel' };
  }
  const ordner = env.SICHERUNG_ORDNER || STANDARD_ORDNER;
  const neueste = await neuesteSicherung(ordner);
  let ergebnis = { erstellt: false };
  if (!neueste || jetzt - neueste.zeit >= TAG_MS) {
    const s = await erstelleSicherung(pool, { schluessel: env.SICHERUNG_SCHLUESSEL, ordner, jetzt });
    log.info?.(`Sicherung erstellt: ${s.datei} (${s.groesse} Byte, ${s.tabellen} Tabellen).`);
    ergebnis = { erstellt: true, datei: s.datei };
  }
  let geloescht = 0;
  for (const n of zuLoeschen(await sicherungsNamen(ordner), jetzt)) {
    await unlink(join(ordner, n));
    geloescht++;
  }
  return { ...ergebnis, geloescht };
}

/**
 * Prüft Kopf und Auth-Tag (erster Durchlauf) und liefert dann einen Stream mit dem SQL-Text.
 * Erst nach bestandener Prüfung wird etwas entschlüsselt ausgegeben: ein veränderter Inhalt
 * kommt so nie bis zur Datenbank.
 * @param {string|Buffer} quelle Pfad oder Inhalt der Sicherung
 * @param {string|Buffer} schluessel
 * @returns {Promise<import('node:stream').Readable>} SQL als UTF-8-Bytes
 */
export async function entschluesseleZuSql(quelle, schluessel) {
  const key = schluesselLesen(schluessel);
  const mindest = KOPF.length + IV_LAENGE + TAG_LAENGE + 1;
  let kopf;
  let tag;
  let koerper;
  if (Buffer.isBuffer(quelle)) {
    if (quelle.length < mindest) throw new Error('Sicherung ist zu kurz oder beschädigt.');
    kopf = quelle.subarray(0, KOPF.length + IV_LAENGE);
    tag = quelle.subarray(quelle.length - TAG_LAENGE);
    koerper = () => Readable.from([quelle.subarray(kopf.length, quelle.length - TAG_LAENGE)]);
  } else {
    const fh = await open(quelle, 'r');
    try {
      const { size } = await fh.stat();
      if (size < mindest) throw new Error('Sicherung ist zu kurz oder beschädigt.');
      kopf = Buffer.alloc(KOPF.length + IV_LAENGE);
      tag = Buffer.alloc(TAG_LAENGE);
      await fh.read(kopf, 0, kopf.length, 0);
      await fh.read(tag, 0, TAG_LAENGE, size - TAG_LAENGE);
      koerper = () => createReadStream(quelle, { start: kopf.length, end: size - TAG_LAENGE - 1 });
    } finally {
      await fh.close();
    }
  }
  if (!kopf.subarray(0, KOPF.length).equals(KOPF)) throw new Error('Keine Saldwell-Sicherung (Kopf fehlt).');
  const iv = kopf.subarray(KOPF.length);
  const decipher = () => {
    const d = createDecipheriv('aes-256-gcm', key, iv);
    d.setAuthTag(tag);
    return d;
  };
  try {
    await pipelineAsync(koerper(), decipher(), new Writable({ write: (_c, _e, fertig) => fertig() }));
  } catch {
    throw new Error('Sicherung lässt sich nicht entschlüsseln: falscher Schlüssel oder Datei beschädigt.');
  }
  return pipeline(koerper(), decipher(), createGunzip(), () => {});
}

/**
 * Spielt eine Sicherung in die LEERE Datenbank des Pools zurück.
 * Trigger, die mangels Rechten nicht angelegt werden können, landen in warnungen
 * (der Server legt sie beim Start mit schutzEinrichten erneut an).
 * @returns {Promise<{ anweisungen: number, warnungen: string[] }>}
 */
export async function spieleZurueck(pool, quelle, { schluessel }) {
  const conn = await pool.getConnection();
  try {
    const [[{ db, anzahl }]] = await conn.query(
      'SELECT DATABASE() AS db, (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()) AS anzahl');
    if (!db || VERBOTEN.includes(db)) throw new Error('Zurückspielen in diese Datenbank ist nicht erlaubt.');
    if (Number(anzahl) > 0) throw new Error(`Die Datenbank ${db} ist nicht leer. Zurückspielen nur in eine leere Datenbank.`);
    const sql = await entschluesseleZuSql(quelle, schluessel);
    let trenner = ';';
    let anweisung = [];
    let anweisungen = 0;
    const warnungen = [];
    for await (const zeile of createInterface({ input: sql, crlfDelay: Infinity })) {
      if (!anweisung.length && (zeile === '' || zeile.startsWith('-- '))) continue;
      const d = /^DELIMITER (\S+)$/.exec(zeile);
      if (d && !anweisung.length) { trenner = d[1]; continue; }
      anweisung.push(zeile);
      if (!zeile.endsWith(trenner)) continue;
      const text = anweisung.join('\n').slice(0, -trenner.length);
      anweisung = [];
      try {
        await conn.query(text);
      } catch (err) {
        if (!/^CREATE\s+TRIGGER/i.test(text)) throw err;
        warnungen.push(`Trigger nicht angelegt (${err.code ?? err.message}).`);
      }
      anweisungen++;
    }
    if (anweisung.length) throw new Error('Sicherung endet mitten in einer Anweisung.');
    return { anweisungen, warnungen };
  } finally {
    // Sitzung hat FOREIGN_KEY_CHECKS und sql_mode verstellt: nie in den Pool zurück
    conn.destroy();
  }
}

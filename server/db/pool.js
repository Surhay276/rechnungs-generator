// Verbindungs-Pool zur MySQL/MariaDB-Datenbank (mysql2/promise).
// Zugangsdaten kommen ausschließlich aus Umgebungsvariablen:
//   DB_HOST, DB_PORT (Standard 3306), DB_USER, DB_PASSWORD, DB_NAME
//   optional DB_POOL_SIZE (Standard 5; Shared Hosting begrenzt Verbindungen),
//   DB_SSL=1 (TLS), DB_ALLOW_PUBLIC_KEY_RETRIEVAL=1 (siehe readDbConfig)
// Auf Hostinger aus der App heraus immer DB_HOST=127.0.0.1 (nicht "localhost":
// das kann auf ::1 auflösen, wofür der DB-Benutzer oft keine Rechte hat).
//
// Zeitzone: Alle DATETIME-Spalten speichern UTC. Der Treiber rechnet mit
// timezone 'Z', und jede neue Verbindung setzt time_zone = '+00:00', damit
// auch CURRENT_TIMESTAMP(3) in Standardwerten UTC liefert.
// DATE-Spalten (reine Kalendertage, z. B. Rechnungsdatum) kommen als
// 'YYYY-MM-DD'-Text zurück, damit nichts über Zeitzonen verrutscht;
// DATETIME/TIMESTAMP kommen als JS-Date (UTC).
import mysql from 'mysql2/promise';

const PFLICHT = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'];
// Fremde Datenbank auf demselben Hosting: nie verbinden, nie migrieren.
const VERBOTEN = ['u351395996_surhay_admin'];

/** true, wenn die nötigen Variablen gesetzt sind (DB_PASSWORD darf leer sein). */
export function isDbConfigured(env = process.env) {
  return PFLICHT.every((k) => env[k] !== undefined && (k === 'DB_PASSWORD' || env[k] !== ''));
}

/**
 * Liest die Verbindungsdaten aus env und prüft sie.
 * Fehlermeldungen nennen nur Variablennamen, nie Werte (kein Passwort im Log).
 */
export function readDbConfig(env = process.env) {
  const fehlend = PFLICHT.filter((k) => env[k] === undefined || (k !== 'DB_PASSWORD' && env[k] === ''));
  if (fehlend.length) {
    throw new Error(`Datenbank nicht konfiguriert: Umgebungsvariable(n) ${fehlend.join(', ')} fehlen. `
      + 'Benötigt werden DB_HOST, DB_PORT (optional, Standard 3306), DB_USER, DB_PASSWORD, DB_NAME.');
  }
  if (VERBOTEN.includes(env.DB_NAME)) {
    throw new Error(`Die Datenbank "${env.DB_NAME}" darf von Saldwell nicht benutzt werden.`);
  }
  const port = ganzzahl(env.DB_PORT, 3306, 'DB_PORT', 1, 65535);
  const poolSize = ganzzahl(env.DB_POOL_SIZE, 5, 'DB_POOL_SIZE', 1, 100);
  // caching_sha2_password (MySQL 8) holt ohne TLS den RSA-Schlüssel des
  // Servers. Über Loopback (127.0.0.1 auf Hostinger) gibt es keinen Netzweg
  // dazwischen, dort ist das unbedenklich und wird automatisch erlaubt.
  // Für entfernte Hosts: DB_SSL=1 (TLS) oder ausdrücklich DB_ALLOW_PUBLIC_KEY_RETRIEVAL=1.
  const loopback = ['127.0.0.1', '::1', 'localhost'].includes(env.DB_HOST);
  const ssl = env.DB_SSL === '1' || env.DB_SSL === 'true' ? { rejectUnauthorized: true } : undefined;
  return {
    host: env.DB_HOST,
    ...(ssl ? { ssl } : {}),
    allowPublicKeyRetrieval: loopback || env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === '1',
    port,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    connectionLimit: poolSize,
  };
}

function ganzzahl(wert, standard, name, min, max) {
  if (wert === undefined || wert === '') return standard;
  const n = Number(wert);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`Ungültiger Wert für ${name}: erwartet ganze Zahl von ${min} bis ${max}.`);
  }
  return n;
}

/**
 * Erzeugt einen mysql2-Promise-Pool.
 * @param {Record<string,string|undefined>} [env] Standard: process.env
 * @param {object} [extra] zusätzliche mysql2-Optionen (z. B. multipleStatements)
 * @returns {import('mysql2/promise').Pool}
 */
export function createPool(env = process.env, extra = {}) {
  const cfg = readDbConfig(env);
  const pool = mysql.createPool({
    ...cfg,
    charset: 'UTF8MB4_UNICODE_CI',
    timezone: 'Z',
    dateStrings: ['DATE'],
    supportBigNumbers: true,
    bigNumberStrings: true, // BIGINT (z. B. audit_log.id) als Text, ohne Genauigkeitsverlust
    decimalNumbers: false, // DECIMAL bleibt Text (Geldbeträge nie als Float)
    waitForConnections: true,
    queueLimit: 0,
    connectTimeout: 10_000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    namedPlaceholders: false,
    multipleStatements: false,
    ...extra,
  });
  // Jede neue Verbindung auf UTC stellen (Callback-API der Kernverbindung).
  pool.pool.on('connection', (conn) => {
    conn.query("SET time_zone = '+00:00'");
  });
  return pool;
}

/** Prüft die Verbindung mit einem einfachen SELECT 1. Wirft bei Fehler. */
export async function ping(pool) {
  const [rows] = await pool.query('SELECT 1 AS ok');
  if (!rows?.[0] || Number(rows[0].ok) !== 1) throw new Error('Datenbank-Ping lieferte kein Ergebnis.');
  return true;
}

/**
 * Bequemer Wrapper für den Server: { pool, ping(), close() }.
 * Passt zu server/app.js (opts.db.ping für /api/ready).
 */
export function createDb(env = process.env, extra = {}) {
  const pool = createPool(env, extra);
  return {
    pool,
    ping: () => ping(pool),
    close: () => pool.end(),
  };
}

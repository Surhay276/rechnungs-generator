#!/usr/bin/env node
// Spielt eine Sicherung (saldwell-…sql.gz.enc) in eine LEERE Datenbank zurück
// (Logik: server/betrieb/sicherung.js). Ziel aus DB_*, mit --db name nur der Datenbankname.
// Schlüssel aus SICHERUNG_SCHLUESSEL. Verweigert u351395996_surhay_admin und nicht leere Datenbanken.
// Liest optional .env im Repo.
//   node scripts/sicherung-zurueckspielen.mjs <datei> [--db name]
import { ladeEnvDatei } from '../server/config.js';
import { createPool } from '../server/db/pool.js';
import { spieleZurueck } from '../server/betrieb/sicherung.js';

ladeEnvDatei();
const datei = process.argv[2];
const i = process.argv.indexOf('--db');
const env = { ...process.env, ...(i > 0 ? { DB_NAME: process.argv[i + 1] ?? '' } : {}) };
if (!datei || datei.startsWith('--')) {
  console.error('Aufruf: node scripts/sicherung-zurueckspielen.mjs <datei> [--db name]');
  process.exit(1);
}
if (!env.SICHERUNG_SCHLUESSEL) {
  console.error('SICHERUNG_SCHLUESSEL fehlt.');
  process.exit(1);
}
let pool;
try {
  pool = createPool(env, { connectionLimit: 1 });
  const r = await spieleZurueck(pool, datei, { schluessel: env.SICHERUNG_SCHLUESSEL });
  for (const w of r.warnungen) console.warn(`Warnung: ${w}`);
  console.log(`Zurückgespielt in ${env.DB_NAME}: ${r.anweisungen} Anweisungen.`);
} catch (err) {
  console.error(`Zurückspielen fehlgeschlagen: ${err.message}`);
  process.exitCode = 1;
} finally {
  await pool?.end();
}

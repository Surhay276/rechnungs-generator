#!/usr/bin/env node
// Erstellt sofort eine verschlüsselte Datenbank-Sicherung (Logik: server/betrieb/sicherung.js).
// Datenbank aus DB_*, Schlüssel aus SICHERUNG_SCHLUESSEL, Ordner aus SICHERUNG_ORDNER oder Argument.
// Liest optional .env im Repo.
//   node scripts/sicherung-erstellen.mjs [ordner]
import { ladeEnvDatei } from '../server/config.js';
import { createPool } from '../server/db/pool.js';
import { erstelleSicherung, STANDARD_ORDNER } from '../server/betrieb/sicherung.js';

ladeEnvDatei();
const ordner = process.argv[2] || process.env.SICHERUNG_ORDNER || STANDARD_ORDNER;
if (!process.env.SICHERUNG_SCHLUESSEL) {
  console.error('SICHERUNG_SCHLUESSEL fehlt (erzeugen: openssl rand -base64 32).');
  process.exit(1);
}
const pool = createPool(process.env, { connectionLimit: 1 });
try {
  const s = await erstelleSicherung(pool, { schluessel: process.env.SICHERUNG_SCHLUESSEL, ordner });
  console.log(`Sicherung erstellt: ${s.datei} (${s.groesse} Byte, ${s.tabellen} Tabellen).`);
} catch (err) {
  console.error(`Sicherung fehlgeschlagen: ${err.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}

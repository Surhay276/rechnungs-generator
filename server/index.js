// Einstiegspunkt (Hostinger startet die Einstiegsdatei server/index.js, lokal `npm start`).
import { ladeEnvDatei, loadConfig } from './config.js';
import { buildApp } from './app.js';
import { createDb, isDbConfigured } from './db/pool.js';

ladeEnvDatei();
const config = loadConfig();
// Datenbank nur, wenn DB_* gesetzt sind; sonst meldet /api/ready "not-configured".
const db = isDbConfigured() ? createDb() : undefined;
const app = await buildApp({ production: config.production, db });
if (db) app.addHook('onClose', async () => { await db.close(); });

let beendet = false;
async function herunterfahren(signal) {
  if (beendet) return;
  beendet = true;
  app.log.info(`${signal} empfangen, fahre herunter …`);
  const notaus = setTimeout(() => process.exit(1), 10_000);
  notaus.unref();
  try {
    await app.close();
    process.exit(0);
  } catch (err) {
    app.log.error({ err }, 'Fehler beim Herunterfahren');
    process.exit(1);
  }
}
process.on('SIGTERM', () => herunterfahren('SIGTERM'));
process.on('SIGINT', () => herunterfahren('SIGINT'));

try {
  const adresse = await app.listen({ port: config.port, host: config.host });
  if (!config.production) console.log(`Saldwell-Server läuft auf ${adresse}`);
} catch (err) {
  app.log.error({ err }, 'Server konnte nicht starten');
  console.error(err.message);
  process.exit(1);
}

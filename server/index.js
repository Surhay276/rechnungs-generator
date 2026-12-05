// Einstiegspunkt (Hostinger startet die Einstiegsdatei server/index.js, lokal `npm start`).
// Wichtig: kein Top-Level-await. Hostinger (LiteSpeed lsnode) lädt die Datei per require(),
// und Node verweigert require() für ES-Module mit Top-Level-await (ERR_REQUIRE_ASYNC_MODULE).
import { ladeEnvDatei, loadConfig } from './config.js';
import { buildApp, plusVersenden } from './app.js';
import { createDb, isDbConfigured } from './db/pool.js';
import { migrate } from './db/migrate.js';
import { schutzEinrichten } from './archiv/schutz.js';
import { createMailer } from './mail/index.js';
import { erstelleZeitplan } from './plus/zeitplan.js';
import { erinnerungenLauf } from './zahlung/index.js';
import { serienLauf } from './serien/index.js';
import { mahnungenLauf } from './mahnung/index.js';
import { testphaseLauf } from './abo/testphase.js';
import { katalogBeimStart } from './abo/katalog-start.js';
import { basiszinsHinweis } from './mahnung/zinsen.js';
import { sicherungLauf, STANDARD_ORDNER } from './betrieb/sicherung.js';

async function main() {
  ladeEnvDatei();
  const config = loadConfig();

  // Datenbank nur, wenn DB_* gesetzt sind; sonst meldet /api/ready "not-configured".
  const db = isDbConfigured() ? createDb() : undefined;

  // Auf Hostinger gibt es keinen eigenen Migrationsschritt: mit DB_MIGRATE_ON_START=1
  // läuft vor dem Start `migrate` (idempotent, mit Sperre gegen parallele Läufe).
  if (db && process.env.DB_MIGRATE_ON_START === '1') {
    try {
      const r = await migrate(db.pool, { log: (m) => console.log(m) });
      console.log(`Migrationen: ${r.applied.length} neu, ${r.alreadyApplied} bereits angewandt.`);
    } catch (err) {
      console.error(`Migration beim Start fehlgeschlagen: ${err.message}`);
      process.exit(1);
    }
  }

  // GoBD-Archiv: Datenbank-Sperre per Trigger, wo der Hoster es erlaubt (sonst nur Warnung)
  const archivSchutz = db ? await schutzEinrichten(db.pool, { log: console }) : null;

  const mailer = createMailer(process.env);

  // Pflege: fehlt der Basiszinssatz für das laufende Halbjahr, rechnen Mahnungen mit dem letzten Wert weiter
  const zinsHinweis = basiszinsHinweis();
  if (zinsHinweis) console.warn(`Warnung: ${zinsHinweis}`);

  // Plus- und Pro-Funktionen: Erinnerungen, Mahnungen und wiederkehrende Rechnungen im Hintergrund (alle 15 Minuten,
  // nach Anfragen und per POST /api/intern/zeitplan mit ZEITPLAN_TOKEN). ZEITPLAN_AUS=1 schaltet ab.
  let zeitplan = null;
  if (db && process.env.ZEITPLAN_AUS !== '1') {
    const versenden = plusVersenden(db.pool, mailer);
    zeitplan = erstelleZeitplan({
      pool: db.pool,
      jobs: [
        { name: 'serien', lauf: (pool, ctx) => serienLauf(pool, { ...ctx, versenden, mailer, appOrigin: config.appOrigin }) },
        { name: 'erinnerungen', lauf: (pool, ctx) => erinnerungenLauf(pool, { ...ctx, mailer }) },
        { name: 'mahnungen', lauf: (pool, ctx) => mahnungenLauf(pool, { ...ctx, mailer }) },
        { name: 'testphase', lauf: (pool, ctx) => testphaseLauf(pool, { ...ctx, mailer, appOrigin: config.appOrigin }) },
        { name: 'sicherung', lauf: (pool, ctx) => sicherungLauf(pool, ctx) },
      ],
    });
  }

  const app = await buildApp({
    production: config.production, noindex: config.noindex, db, mailer, appOrigin: config.appOrigin, zweitdomains: config.zweitdomains, archivSchutz,
    zeitplan, zeitplanToken: process.env.ZEITPLAN_TOKEN ?? '',
    betrieb: {
      token: process.env.BETRIEB_TOKEN ?? '',
      ordner: process.env.SICHERUNG_ORDNER || STANDARD_ORDNER,
      sicherungErwartet: Boolean(process.env.SICHERUNG_SCHLUESSEL) && process.env.SICHERUNG_AUS !== '1',
    },
  });
  if (zeitplan) {
    zeitplan.start();
    app.addHook('onClose', async () => { await zeitplan.stop(); });
  }
  if (db) app.addHook('onClose', async () => { await db.close(); });

  // Stripe: Produkte und Preise selbst anlegen, sobald ein Schlüssel gesetzt ist (im Hintergrund, Fehler nur im Log)
  katalogBeimStart(process.env, { log: app.log });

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

  const adresse = await app.listen({ port: config.port, host: config.host });
  if (!config.production) console.log(`Saldwell-Server läuft auf ${adresse}`);
}

main().catch((err) => {
  console.error(`Server konnte nicht starten: ${err.message}`);
  process.exit(1);
});

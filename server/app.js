// Fastify-App: liefert die Oberfläche (web/) und die geteilte Logik (shared/) aus
// und stellt die API bereit. Wird von server/index.js und den Tests benutzt.
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, sperreSuchmaschinen } from './config.js';
import { kontoPlugin } from './auth/index.js';
import { datenPlugin } from './daten/index.js';
import { importPlugin } from './import/index.js';
import { archivPlugin } from './archiv/index.js';
import { kontoSeitenPlugin } from './konto-seiten.js';
import { ampelPlugin, ampel } from './ampel/index.js';
import { versandPlugin, versendeRechnung } from './versand/index.js';
import { nachrichtenvorlagenPlugin } from './versand/nachrichtenvorlagen.js';
import { zahlungPlugin } from './zahlung/index.js';
import { angebotePlugin } from './angebote/index.js';
import { serienPlugin } from './serien/index.js';
import { firmenPlugin, rollenPlugin } from './firmen/index.js';
import { teamPlugin } from './team/index.js';
import { datevPlugin } from './datev/index.js';
import { mahnungPlugin } from './mahnung/index.js';
import { einrichtungPlugin } from './einrichtung/index.js';
import { datenschutzPlugin } from './datenschutz/index.js';
import { dashboardPlugin } from './dashboard/index.js';
import { aboPlugin } from './abo/index.js';
import { betriebRouten } from './betrieb/routen.js';
import { timingSafeEqual } from 'node:crypto';
import { kompressionHook } from './kompression.js';
import { weiterleitungsZiel, STANDARD_ZWEITDOMAINS } from './lib/zweitdomain.js';

// Identisch mit der Meta-Zeile in web/index.html (Test prüft die Gleichheit).
export const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://photon.komoot.io https://openplzapi.org https://api.frankfurter.dev; object-src 'none'; base-uri 'self'; form-action 'self'; worker-src 'none'";

export const ROBOTS_TAG = 'noindex, nofollow';
export const ROBOTS_TXT_GESPERRT = 'User-agent: *\nDisallow: /\n';

export const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(self), payment=(), usb=(), interest-cohort=()';

/** Liest die App-Version aus web/version.json bzw. version.json; robust gegen Fehler. */
export function leseVersion(kandidaten) {
  for (const pfad of kandidaten) {
    try {
      if (!existsSync(pfad)) continue;
      const v = JSON.parse(readFileSync(pfad, 'utf8'))?.version;
      if (v !== undefined && v !== null && v !== '') return String(v);
    } catch { /* nächste Datei versuchen */ }
  }
  return 'unbekannt';
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.production]  Produktionsmodus (HSTS, Logger)
 * @param {boolean} [opts.noindex]   Suchmaschinen aussperren (X-Robots-Tag, robots.txt);
 *                                    Standard: aus APP_ENV, aktiv außer bei APP_ENV=production
 * @param {boolean|object} [opts.logger] Logger überschreiben (Tests: false)
 * @param {{ping: () => Promise<unknown>}} [opts.db] optionales DB-Objekt für /api/ready
 * @param {string} [opts.webRoot]    Standard: <repo>/web
 * @param {string} [opts.sharedRoot] Standard: <repo>/shared
 * @param {string} [opts.kontoRoot]  Standard: <repo>/konto (Konto-Seiten unter /konto/)
 * @param {string[]} [opts.zweitdomains] Hosts, die per 301 auf appOrigin weiterleiten (Standard: app.saldwell.de)
 * @param {object} [opts.mailer]     E-Mail-Versand (server/mail), für das Konto
 * @param {string} [opts.appOrigin]  öffentliche Adresse, z. B. https://test.saldwell.com
 * @param {{aktiv: boolean}} [opts.archivSchutz] Ergebnis von schutzEinrichten (Trigger aktiv?)
 * @param {object} [opts.zeitplan]  Zeitplan der Plus-Funktionen (server/plus/zeitplan.js), von index.js
 * @param {{token?: string, ordner?: string, sicherungErwartet?: boolean}} [opts.betrieb] für /api/intern/betrieb/* (server/betrieb/routen.js)
 * @param {string} [opts.zeitplanToken] Token für POST /api/intern/zeitplan (Cron von außen), aus ZEITPLAN_TOKEN
 * @param {boolean} [opts.konto]     false = Konto, Konto-Seiten, Daten und Import nicht registrieren
 *                                    (Tests, die ein einzelnes Plugin selbst registrieren)
 */
export async function buildApp(opts = {}) {
  const production = opts.production ?? process.env.NODE_ENV === 'production';
  const webRoot = opts.webRoot ?? join(REPO_ROOT, 'web');
  const sharedRoot = opts.sharedRoot ?? join(REPO_ROOT, 'shared');
  const db = opts.db ?? null;
  const pool = db?.pool ?? null;
  const kontoRoot = opts.kontoRoot ?? join(REPO_ROOT, 'konto');
  const noindex = opts.noindex ?? sperreSuchmaschinen(process.env);
  const version = leseVersion([join(webRoot, 'version.json'), join(REPO_ROOT, 'version.json')]);

  const app = Fastify({
    logger: opts.logger ?? (production ? { level: 'info' } : false),
    trustProxy: production, // hinter dem Proxy von Hostinger
  });
  app.decorateRequest('startZeit', null);

  // Einheitlicher Fehler-Handler: keine Stacktraces nach außen. Muss vor den Plugins stehen,
  // weil Fastify-Plugins den Handler beim Registrieren übernehmen (sonst greift Fastifys Standardformat).
  app.setErrorHandler((err, request, reply) => {
    const status = Number.isInteger(err.statusCode) && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode : 500;
    if (status >= 500) request.log.error({ err }, 'Unerwarteter Fehler');
    else request.log.info({ code: err.code, status: err.statusCode, pfad: request.routeOptions?.url }, 'Anfragefehler');
    const meldung = status >= 500 ? 'Interner Serverfehler' : (err.message || 'Fehlerhafte Anfrage');
    const antwort = { error: meldung, status };
    // Eigene Codes (siehe server/lib/fehler.js), keine internen Fastify-Codes (FST_…)
    if (status < 500 && typeof err.code === 'string' && !err.code.startsWith('FST_')) antwort.code = err.code;
    if (status < 500 && err.extra && typeof err.extra === 'object') Object.assign(antwort, err.extra, { error: meldung, status });
    return reply.code(status).type('application/json; charset=utf-8').send(antwort);
  });


  // Zweitdomains (app.saldwell.de) dauerhaft auf APP_ORIGIN, Pfad und Abfrage bleiben erhalten.
  // GET/HEAD mit 301, alles andere mit 308 (Methode und Inhalt bleiben).
  const zweitdomains = opts.zweitdomains ?? [...STANDARD_ZWEITDOMAINS];
  app.addHook('onRequest', async (request, reply) => {
    const ziel = weiterleitungsZiel({ host: request.host, url: request.url, appOrigin: opts.appOrigin ?? null, zweitdomains });
    if (!ziel) return;
    const methode = request.method === 'GET' || request.method === 'HEAD';
    return reply.code(methode ? 301 : 308).header('Location', ziel).header('Cache-Control', 'public, max-age=3600').send();
  });

  // Server-Timing für die API: nur die Dauer bis zum Senden (keine Daten), sichtbar in den Entwicklerwerkzeugen
  app.addHook('onRequest', async (request) => {
    if (request.url.startsWith('/api/')) request.startZeit = process.hrtime.bigint();
  });

  // Sicherheits-Header für jede Antwort (ohne Zusatzpaket)
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.startZeit) reply.header('Server-Timing', `app;dur=${(Number(process.hrtime.bigint() - request.startZeit) / 1e6).toFixed(1)}`);
    reply.header('Content-Security-Policy', CSP);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    reply.header('Permissions-Policy', PERMISSIONS_POLICY);
    reply.header('X-Frame-Options', 'DENY');
    // Einstellungen öffnen für „Daten mitbringen“ die Umzugsseite der alten App als Fenster und bekommen
    // die Sicherung per postMessage zurück (konto/js/umzug.js): dafür muss das Fenster seinen Opener behalten.
    // Nur diese Seite lockert, und nur für Fenster, die sie selbst öffnet.
    reply.header('Cross-Origin-Opener-Policy',
      String(request.url ?? '').split('?')[0] === '/konto/einstellungen.html' ? 'same-origin-allow-popups' : 'same-origin');
    if (production) reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    if (noindex) reply.header('X-Robots-Tag', ROBOTS_TAG);
    if (request.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  // Cache: HTML nie ungeprüft, Dateien mit ?v= (Versionsparameter) lange
  // @fastify/static ab v11 ruft setHeaders(reply, pfad, stat) mit der Fastify-Reply auf.
  const setHeaders = (reply, pfad) => {
    if (pfad.endsWith('.html')) {
      reply.header('Cache-Control', 'no-cache');
    } else if (/[?&]v=/.test(reply.request?.url ?? '')) {
      reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (pfad.endsWith('.woff2')) {
      // Schriften haben keinen Versionsparameter (CSS der Gratis-App bleibt byte-gleich): einen Tag frisch,
      // danach im Hintergrund prüfen. So blockiert die Schrift keinen Seitenwechsel mit einer Rückfrage.
      reply.header('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    } else {
      reply.header('Cache-Control', 'no-cache');
    }
  };

  // Test- und Entwicklungsserver: alles für Crawler sperren. Die Route steht vor web/,
  // die Dateien der Gratis-App bleiben unverändert (web/ enthält keine robots.txt).
  if (noindex) {
    app.get('/robots.txt', async (request, reply) => {
      reply.header('Cache-Control', 'no-cache');
      return reply.type('text/plain; charset=utf-8').send(ROBOTS_TXT_GESPERRT);
    });
  }

  await app.register(fastifyStatic, {
    root: webRoot,
    prefix: '/',
    index: ['index.html'],
    cacheControl: false,
    setHeaders,
  });
  await app.register(fastifyStatic, {
    root: sharedRoot,
    prefix: '/shared/',
    decorateReply: false,
    index: false,
    cacheControl: false,
    setHeaders,
  });

  if (opts.konto !== false) {
    // Konto (TP12) zuerst: setzt request.konto und prüft CSRF für alle schreibenden /api/-Anfragen.
    await app.register(kontoPlugin, {
      pool, mailer: opts.mailer ?? null, appOrigin: opts.appOrigin ?? null, production,
    });
    // Rollen (Phase G): Steuerberater nur lesend. Muss direkt nach dem Konto-Plugin stehen,
    // damit der Hook für alle danach registrierten Routen gilt.
    await app.register(rollenPlugin);
    // Konto-Seiten unter /konto/ und Cloud-Brücke im Editor (nur auf dem Server, web/ bleibt unverändert)
    await app.register(kontoSeitenPlugin, { kontoRoot, webRoot, sharedRoot, pool, production, webVersion: () => version });
    // Cloud-Daten (TP13) und Umzug (TP14) brauchen die Datenbank
    if (pool) {
      await app.register(datenPlugin, { pool });
      await app.register(importPlugin, { pool });
      // Einrichtung nach der Registrierung (Konto-Onboarding)
      await app.register(einrichtungPlugin, { pool });
      // GoBD-Archiv (TP15, TP16): Prüfung, Originale, Protokoll, Export
      await app.register(archivPlugin, { pool, schutz: opts.archivSchutz ?? null });
      // Plus-Funktionen (Phase F): Prüf-Ampel, Versand, Zahlstatus, Erinnerungen, Angebote, Serien
      const mailer = opts.mailer ?? null;
      await app.register(ampelPlugin, { pool });
      await app.register(versandPlugin, { pool, mailer, ampel });
      await app.register(nachrichtenvorlagenPlugin, { pool });
      await app.register(zahlungPlugin, { pool, mailer });
      await app.register(angebotePlugin, { pool, mailer });
      await app.register(serienPlugin, { pool, versenden: plusVersenden(pool, mailer) });
      // Pro-Funktionen (Phase G): Firmen, Team, DATEV-Export, Mahnungen
      await app.register(firmenPlugin, { pool });
      await app.register(teamPlugin, { pool, mailer, appOrigin: opts.appOrigin ?? null, production });
      await app.register(datevPlugin, { pool });
      await app.register(mahnungPlugin, { pool, mailer });
      // Datenschutz (DSGVO): Datenexport und Konto löschen unter /api/konto/
      await app.register(datenschutzPlugin, { pool, production, mailer });
      // Dashboard: nur lesend, für alle Tarife
      await app.register(dashboardPlugin, { pool });
      // Abo und Zahlung (Phase H): Stripe Checkout, Kundenportal, Webhook, Kündigungs- und Widerrufsknopf
      await app.register(aboPlugin, { pool, mailer, appOrigin: opts.appOrigin ?? null });
    }
  }

  // Zeitplan (Erinnerungen, Serien): nach Anfragen anstoßen, wenn fällig, und von außen per Token
  const zeitplan = opts.zeitplan ?? null;
  if (zeitplan) {
    app.addHook('onResponse', async () => { zeitplan.faelligAnstossen(); });
  }
  app.post('/api/intern/zeitplan', { bodyLimit: 1024 }, async (request, reply) => {
    const token = opts.zeitplanToken ?? '';
    const kopf = String(request.headers.authorization ?? '');
    const gegeben = Buffer.from(kopf.startsWith('Bearer ') ? kopf.slice(7) : '');
    const erwartet = Buffer.from(token);
    if (!zeitplan || token.length < 32 || gegeben.length !== erwartet.length || !timingSafeEqual(gegeben, erwartet)) {
      return reply.code(404).send({ error: 'Nicht gefunden', status: 404 });
    }
    const ergebnis = await zeitplan.anstossen();
    return { ok: true, ergebnis };
  });

  app.get('/api/health', async () => ({ status: 'ok', version }));

  // Überwachung von außen: Status und neueste Sicherung, nur mit BETRIEB_TOKEN (sonst 404)
  await app.register(betriebRouten, { db, version, ...(opts.betrieb ?? {}) });

  app.get('/api/ready', async (request, reply) => {
    if (!db || typeof db.ping !== 'function') return { status: 'ok', db: 'not-configured' };
    try {
      await db.ping();
      return { status: 'ok', db: 'ok' };
    } catch (err) {
      request.log.error({ err }, 'Datenbank nicht erreichbar');
      return reply.code(503).send({ status: 'error', db: 'unavailable' });
    }
  });

  // Zuletzt: Kompression (nach allen onSend-Hooks, die den Inhalt noch ändern, z. B. die Cloud-Brücke)
  app.addHook('onSend', kompressionHook);

  const seite404 = join(webRoot, '404.html');
  app.setNotFoundHandler((request, reply) => {
    if (request.url === '/api' || request.url.startsWith('/api/')) {
      return reply.code(404).send({ error: 'Nicht gefunden', status: 404 });
    }
    reply.code(404);
    if (existsSync(seite404)) return reply.type('text/html; charset=utf-8').send(readFileSync(seite404));
    return reply.type('text/plain; charset=utf-8').send('Seite nicht gefunden.');
  });

  return app;
}

/** Versand für Serien im Modus 'senden' (mit Prüf-Ampel). */
export function plusVersenden(pool, mailer) {
  if (!pool || !mailer) return null;
  return (o) => versendeRechnung(pool, mailer, { ...o, ampel });
}

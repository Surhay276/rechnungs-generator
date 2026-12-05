// Konto-Seiten: liefert den Ordner konto/ unter /konto/ aus und hängt die Cloud-Brücke
// an die vom Server ausgelieferte Gratis-App. web/index.html bleibt dabei unverändert,
// die Zeile wird nur in die Antwort eingefügt (nicht in die Datei, nicht in den statischen Build).
import fastifyStatic from '@fastify/static';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from './config.js';
import { kontoAssets, kontoAssetHandler } from './konto-assets.js';
import { einrichtungUmleitung } from './einrichtung/umleitung.js';

export const BRUECKE_ZEILE = '<script type="module" src="/konto/js/cloud-bruecke.js"></script>';

// Hinweis für die App, dass eine Sitzung mitkam. Mit Datenbank nur bei gültiger Sitzung, ohne Datenbank
// schon beim Cookie (dann nur ein Hinweis). Die App blendet damit Gast-Willkommen und Gast-Hinweise aus,
// bevor die Brücke /api/konto/ich kennt, und der Zurück-Knopf im Editor führt in die Übersicht (start.js).
// Ohne Sitzung kommt die App gar nicht mehr an (Umleitung zur Anmeldung, siehe zielAnmeldung).
export const SITZUNG_ZEILE = '<meta name="saldwell-sitzung" content="1">';

/** Kam ein (nicht leeres) Sitzungs-Cookie mit? Name in Test und Produktion siehe server/auth/index.js. */
export function hatSitzungsCookie(cookieKopf) {
  return /(?:^|;\s*)(?:__Host-)?sw_sitzung=[^;\s]/.test(String(cookieKopf ?? ''));
}

/** Fügt die Skriptzeile (und bei Sitzung den Hinweis) vor </head> ein (nur einmal, nur wenn </head> vorkommt). */
export function fuegeBrueckeEin(html, { sitzung = false } = {}) {
  if (html.includes(BRUECKE_ZEILE)) return html;
  const i = html.search(/<\/head>/i);
  if (i < 0) return html;
  const zeilen = sitzung ? `  ${SITZUNG_ZEILE}\n  ${BRUECKE_ZEILE}\n` : `  ${BRUECKE_ZEILE}\n`;
  return `${html.slice(0, i)}${zeilen}${html.slice(i)}`;
}

/** Liest einen Stream, Buffer oder String vollständig als Text. */
async function alsText(payload) {
  if (payload == null) return null;
  if (typeof payload === 'string') return payload;
  if (Buffer.isBuffer(payload)) return payload.toString('utf8');
  if (typeof payload.pipe === 'function' || typeof payload[Symbol.asyncIterator] === 'function') {
    const teile = [];
    for await (const teil of payload) teile.push(typeof teil === 'string' ? Buffer.from(teil) : teil);
    return Buffer.concat(teile).toString('utf8');
  }
  return null;
}

/** Rohpfad ohne Query genau / oder /index.html (so prüft auch server/auth/index.js, ob es die Sitzung lädt). */
function istKanonischerStart(request) {
  const pfad = String(request.url).split('?')[0];
  return pfad === '/' || pfad === '/index.html';
}

/**
 * Pfad ohne Query: nur / und /index.html bekommen die Brücke. Auch kodierte Schreibweisen wie
 * /%69ndex.html zählen, denn @fastify/static liefert dafür ebenfalls web/index.html aus.
 */
function istAppStart(request) {
  if (istKanonischerStart(request)) return true;
  let pfad;
  try { pfad = decodeURIComponent(String(request.url).split('?')[0]); } catch { return false; }
  return pfad === '/' || pfad === '/index.html';
}

/**
 * Konto-Seiten, die ausdrücklich ohne Anmeldung erreichbar bleiben müssen. Alle Seiten unter /konto/ liefert der
 * Server ohne Sitzung aus (die Seiten prüfen die Anmeldung selbst über die API). Diese hier dürfen nie eine
 * Umleitung bekommen: Kündigungsbutton (§ 312k BGB) und Widerrufsbutton (§ 356a BGB) müssen ohne Konto gehen.
 */
export const OEFFENTLICHE_KONTO_SEITEN = Object.freeze([
  '/konto/anmelden.html', '/konto/registrieren.html', '/konto/bestaetigen.html', '/konto/passwort-vergessen.html',
  '/konto/passwort-neu.html', '/konto/email-bestaetigen.html', '/konto/einladung.html', '/konto/kuendigen.html', '/konto/widerrufen.html',
  '/konto/email-zurueck.html',
]);

/** Ist das eine der öffentlichen Konto-Seiten (Pfad ohne Query)? */
export function istOeffentlicheKontoSeite(url) {
  return OEFFENTLICHE_KONTO_SEITEN.includes(String(url ?? '').split('?')[0].toLowerCase());
}

export const UEBERSICHT = '/konto/';
export const ANMELDUNG = '/konto/anmelden.html';

/**
 * Ist die Anfrage angemeldet? Mit Datenbank zählt die echt geprüfte Sitzung (request.konto aus
 * server/auth/index.js), ohne Datenbank nur das Cookie. Ausnahmen: HEAD und kodierte Schreibweisen
 * wie /%69ndex.html. Dafür lädt server/auth/index.js keine Sitzung (nur GET auf genau / oder /index.html),
 * also entscheidet auch mit Datenbank das Cookie. Sonst entstünde nach der Anmeldung eine Schleife.
 * Mehr als die öffentliche web/index.html gibt es so nicht zu sehen, die Daten prüft die API selbst.
 */
export function istAngemeldet(request, { sitzungGeprueft = false } = {}) {
  if (sitzungGeprueft && request.method === 'GET' && istKanonischerStart(request)) return Boolean(request.konto?.user?.id);
  return Boolean(request.konto?.user?.id) || hatSitzungsCookie(request.headers.cookie);
}

/**
 * Ziel der Umleitung zur Anmeldung, wenn diese Anfrage ohne Konto kam, sonst null.
 * Rechnungen gibt es nur noch mit Konto: GET und HEAD auf / oder /index.html (auch mit Query wie
 * /?neu=rechnung oder /?rechnung=…) ohne Sitzung gehen zu /konto/anmelden.html. Mit Query kommt der
 * ursprüngliche Pfad samt Query als ?weiter= mit (URL-kodiert), damit nach der Anmeldung der Editor
 * aufgeht. Ohne Query entfällt ?weiter=: dann führt die Anmeldung in die Übersicht wie bisher.
 * Konto-Seiten und alle übrigen Dateien (/js, /css, /shared, /fonts, /konto/…) bleiben öffentlich.
 * Kein offener Redirect: Location ist immer ein eigener Pfad, ?weiter= beginnt immer mit genau einem /.
 */
export function zielAnmeldung(request, opts = {}) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  if (!istAppStart(request) || istAngemeldet(request, opts)) return null;
  const url = String(request.url);
  if (!url.includes('?')) return ANMELDUNG;
  return `${ANMELDUNG}?weiter=${encodeURIComponent(url)}`;
}

/**
 * Soll diese Anfrage direkt in die Übersicht (/konto/) umgeleitet werden?
 * Ja nur, wenn alles zutrifft:
 *  - GET auf genau / oder /index.html, ohne Query. Mit Query (/?neu=rechnung, /?rechnung=…, /?angebot=…,
 *    /?kunde=…, /?editor nach einem Neuladen der Cloud-Brücke) öffnet die App den Editor wie bisher.
 *  - gültige Sitzung (request.konto aus server/auth/index.js, also echt aufgelöst, nicht nur ein Cookie).
 *    Abgelaufene oder unbekannte Sitzung: Umleitung zur Anmeldung (zielAnmeldung).
 *  - Einstieg von außen: Adresse getippt, Lesezeichen oder Link von einer anderen Seite
 *    (Sec-Fetch-Site none oder cross-site, ältere Browser ohne den Kopf ebenso). Ein Link innerhalb von
 *    Saldwell auf / (Sec-Fetch-Site same-origin, z. B. „Weiter“ bei offenen Entwürfen) öffnet den Editor.
 */
export function sollZurUebersicht(request) {
  if (request.method !== 'GET' || request.url.includes('?') || !istAppStart(request)) return false;
  if (!request.konto?.user?.id) return false;
  return String(request.headers['sec-fetch-site'] ?? '').toLowerCase() !== 'same-origin';
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {object} [opts]
 * @param {string} [opts.kontoRoot] Standard: <repo>/konto
 * @param {string} [opts.webRoot]   Standard: <repo>/web (nur zur Dokumentation: Quelle der Gratis-App)
 * @param {string} [opts.sharedRoot] Standard: <repo>/shared (für das Vorladen der Shared-Module)
 * @param {() => string} [opts.webVersion] Version der Gratis-App (?v= der Shared-Imports), Standard: web/version.json
 * @param {boolean} [opts.production] Produktion: Konto-Version nur einmal berechnen
 * @param {object|null} [opts.pool] Mit Datenbank prüft das Konto-Plugin die Sitzung am Einstieg echt:
 *   Angemeldete landen in der Übersicht, ohne gültige Sitzung geht es zur Anmeldung.
 *   Ohne Datenbank entscheidet das Cookie (Anmeldung ja oder nein), eine Umleitung in die Übersicht gibt es nicht.
 */
export async function kontoSeitenPlugin(app, opts = {}) {
  const kontoRoot = opts.kontoRoot ?? join(REPO_ROOT, 'konto');
  const sitzungGeprueft = Boolean(opts.pool);
  const webRoot = opts.webRoot ?? join(REPO_ROOT, 'web');
  let webVersionCache = null;
  const webVersion = opts.webVersion ?? (() => {
    if (webVersionCache == null) {
      try { webVersionCache = String(JSON.parse(readFileSync(join(webRoot, 'version.json'), 'utf8')).version); } catch { webVersionCache = '0'; }
    }
    return webVersionCache;
  });

  // HTML, JS und CSS unter /konto/ versioniert, vorkomprimiert und mit modulepreload (server/konto-assets.js).
  // Bilder und alles andere liefert weiter @fastify/static.
  const assets = kontoAssets({
    kontoRoot, sharedRoot: opts.sharedRoot ?? join(REPO_ROOT, 'shared'), webVersion, festeVersion: Boolean(opts.production),
  });
  app.decorate('kontoAssets', assets);
  // Erster Besuch der Übersicht mit offener Einrichtung: zuerst /konto/willkommen.html (vor dem Ausliefern)
  if (opts.pool) app.addHook('onRequest', einrichtungUmleitung(opts.pool));
  app.addHook('onRequest', kontoAssetHandler(assets));

  // Gleiche Cache-Regeln wie server/app.js: HTML immer prüfen, Dateien mit ?v= lange
  const setHeaders = (reply, pfad) => {
    if (pfad.endsWith('.html')) reply.header('Cache-Control', 'no-cache');
    else if (/[?&]v=/.test(reply.request?.url ?? '')) reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    else reply.header('Cache-Control', 'no-cache');
  };

  await app.register(fastifyStatic, {
    root: kontoRoot,
    prefix: '/konto/',
    decorateReply: false,
    index: ['index.html'],
    cacheControl: false,
    setHeaders,
  });

  // /konto ohne Schrägstrich → /konto/ (der Wildcard von web/ würde sonst 404 liefern)
  app.get('/konto', (request, reply) => reply.redirect('/konto/', 301));

  // Einstieg der App: ohne Konto zur Anmeldung (Rechnungen nur noch mit Konto), Angemeldete von außen
  // gleich in die Übersicht. Läuft nach dem Sitzungs-Hook von server/auth/index.js (früher registriert).
  app.addHook('onRequest', async (request, reply) => {
    if (istOeffentlicheKontoSeite(request.url)) return;
    const ziel = zielAnmeldung(request, { sitzungGeprueft })
      ?? (sitzungGeprueft && sollZurUebersicht(request) ? UEBERSICHT : null);
    if (!ziel) return;
    reply.header('Cache-Control', 'no-store');
    reply.header('Vary', 'Cookie');
    await reply.redirect(ziel, 302);
    return reply;
  });

  // Cloud-Brücke in die ausgelieferte Gratis-App einfügen (nur GET, nur HTML, nur / und /index.html)
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.method !== 'GET' || !istAppStart(request) || reply.statusCode !== 200) return payload;
    const typ = String(reply.getHeader('content-type') ?? '');
    if (!typ.startsWith('text/html')) return payload;
    const html = await alsText(payload);
    if (html == null) return payload;
    // Länge und Validatoren gehören zur Datei, nicht zur geänderten Antwort
    reply.removeHeader('content-length');
    reply.removeHeader('etag');
    reply.removeHeader('last-modified');
    // Die Antwort hängt vom Sitzungs-Cookie ab
    reply.header('Vary', 'Cookie');
    // Mit Datenbank zählt die echte Sitzung, ohne nur das Cookie (Ausnahmen siehe istAngemeldet)
    const sitzung = istAngemeldet(request, { sitzungGeprueft });
    return fuegeBrueckeEin(html, { sitzung });
  });
}

// Wirkt global (wie fastify-plugin), damit der onSend-Hook auch die Routen von web/ erreicht
kontoSeitenPlugin[Symbol.for('skip-override')] = true;

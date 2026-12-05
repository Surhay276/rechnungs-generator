// Konto-Seiten: liefert den Ordner konto/ unter /konto/ aus und hängt die Cloud-Brücke
// an die vom Server ausgelieferte Gratis-App. web/index.html bleibt dabei unverändert,
// die Zeile wird nur in die Antwort eingefügt (nicht in die Datei, nicht in den statischen Build).
import fastifyStatic from '@fastify/static';
import { join } from 'node:path';
import { REPO_ROOT } from './config.js';

export const BRUECKE_ZEILE = '<script type="module" src="/konto/js/cloud-bruecke.js"></script>';

// Hinweis für die App, dass ein Sitzungs-Cookie mitkam (nur ein Hinweis, keine Prüfung der Sitzung).
// Die App blendet damit Gast-Willkommen und Gast-Hinweise aus, bevor die Brücke /api/konto/ich kennt.
// Läuft die Sitzung ab, zeigt die Brücke „Anmelden“ und die App fällt auf den Gast-Zustand zurück.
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

/** Pfad ohne Query: nur / und /index.html bekommen die Brücke. */
function istAppStart(request) {
  const pfad = request.url.split('?')[0];
  return pfad === '/' || pfad === '/index.html';
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {object} [opts]
 * @param {string} [opts.kontoRoot] Standard: <repo>/konto
 * @param {string} [opts.webRoot]   Standard: <repo>/web (nur zur Dokumentation: Quelle der Gratis-App)
 */
export async function kontoSeitenPlugin(app, opts = {}) {
  const kontoRoot = opts.kontoRoot ?? join(REPO_ROOT, 'konto');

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
    return fuegeBrueckeEin(html, { sitzung: hatSitzungsCookie(request.headers.cookie) });
  });
}

// Wirkt global (wie fastify-plugin), damit der onSend-Hook auch die Routen von web/ erreicht
kontoSeitenPlugin[Symbol.for('skip-override')] = true;

// Konto-Assets: liefert HTML, JS und CSS unter /konto/ versioniert, vorkomprimiert und mit Vorladen aus.
//
// Die Dateien in konto/ bleiben unverändert (keine ?v= von Hand, nichts zu vergessen). Beim Ausliefern gilt:
//  - Version = SHA-256 über alle Dateien in konto/js, konto/css und konto/img (12 Zeichen). Jede Änderung
//    ergibt automatisch eine neue Version, ein Bump-Skript braucht es für konto/ nicht.
//  - JS: relative Imports ('./x.js', import('./x.js'), auch dynamische) bekommen ?v=<Konto-Version>,
//    '../../shared/x.js' bekommt ?v=<Version der Gratis-App> (web/version.json), damit es dieselben
//    Modulinstanzen und Cache-Einträge wie in der App sind. Feste Pfade '/konto/(js|css|img)/…' in
//    Zeichenketten ebenso. Alle Imports eines Moduls tragen dieselbe Query: keine doppelten Instanzen.
//  - HTML: src/href auf /konto/(js|css|img)/… bekommen ?v=, und vor dem ersten Modul-Skript stehen
//    <link rel="modulepreload"> für alle statischen Abhängigkeiten der Einstiegs-Module (flacher Wasserfall).
//    Die Modul-Skripte im Kopf bekommen blocking="render": der Browser zeigt die neue Seite erst, wenn
//    Navigation, Übersetzung und Inhalt (aus dem Zwischenspeicher) stehen. Bis dahin bleibt die alte Seite
//    stehen; der Seitenwechsel (View Transition) blendet so von fertig zu fertig statt über Skelett und Leere.
//  - Cache: HTML no-cache mit ETag (304), JS/CSS mit passender ?v= ein Jahr immutable, sonst no-cache.
//  - Kompression: Brotli bzw. gzip einmal je Datei und Version im Speicher (node:zlib, keine Abhängigkeit).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

const TYPEN = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
const ORDNER = ['js', 'css', 'img'];

/** /konto/, /konto/x.html, /konto/js/x.js, /konto/css/x.css (keine Unterordner, keine Punkte im Namen). */
const PFAD_RE = /^\/konto\/(?:(?:(js|css)\/)?([a-z0-9][a-z0-9-]*)\.(html|js|css))?$/i;

/** Ordnet eine Anfrage-URL einer Konto-Datei zu: { datei: 'js/x.js', typ: 'js', v } oder null. */
export function kontoAssetPfad(url) {
  const [pfad, query = ''] = String(url).split('?');
  const m = PFAD_RE.exec(pfad);
  if (!m) return null;
  const [, ordner, name, endung] = m;
  if (!name) return { datei: 'index.html', typ: 'html', v: null };
  const typ = endung.toLowerCase();
  // HTML nur direkt in konto/, JS nur in js/, CSS nur in css/
  if (typ === 'html' ? ordner : ordner?.toLowerCase() !== typ) return null;
  const v = new URLSearchParams(query).get('v');
  return { datei: ordner ? `${ordner.toLowerCase()}/${name}.${typ}` : `${name}.${typ}`, typ, v };
}

// Statische und dynamische Imports mit relativem Pfad ohne Query
const IMPORT_RE = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"?#\s]+\.m?js)\2/g;
// Feste Konto-Pfade in JS-Zeichenketten
// (eine von Hand gesetzte Zahl wie '?v=6' wird durch die Konto-Version ersetzt)
const KONTO_PFAD_RE = /(['"])(\/konto\/(?:js|css|img)\/[a-z0-9][a-z0-9.-]*\.(?:js|css|svg|png))(?:\?v=\d+)?\1/gi;

/** Schreibt die Imports eines Konto-Moduls auf versionierte Adressen um (rein, für Tests exportiert). */
export function versioniereJs(text, { version, webVersion }) {
  return text
    .replace(IMPORT_RE, (alles, vor, q, spez) => {
      const v = spez.startsWith('../../shared/') ? webVersion : spez.startsWith('./') ? version : null;
      return v ? `${vor}${q}${spez}?v=${v}${q}` : alles;
    })
    .replace(KONTO_PFAD_RE, (alles, q, pfad) => `${q}${pfad}?v=${version}${q}`);
}

/** Schreibt src/href in einer Konto-Seite auf versionierte Adressen um (rein, für Tests exportiert). */
export function versioniereHtml(text, { version }) {
  return text.replace(/(\s(?:src|href)=)(["'])(\/konto\/(?:js|css|img)\/[a-z0-9][a-z0-9.-]*\.(?:js|css|svg|png))\2/gi,
    (alles, attr, q, pfad) => `${attr}${q}${pfad}?v=${version}${q}`);
}

/** Statische Import-Angaben eines Moduls (ohne dynamische import()). */
export function statischeImports(text) {
  const ergebnis = [];
  const re = /(?:^|[;\n}])\s*(?:import|export)\b[^'"`;]*?\bfrom\s*(['"])([^'"]+)\1|(?:^|[;\n])\s*import\s*(['"])([^'"]+)\3/g;
  for (const m of text.matchAll(re)) ergebnis.push(m[2] ?? m[4]);
  return ergebnis;
}

/**
 * @param {object} o
 * @param {string} o.kontoRoot
 * @param {string} o.sharedRoot
 * @param {() => string} o.webVersion  liefert die Version der Gratis-App (für Imports aus shared/)
 * @param {boolean} [o.festeVersion]   true (Produktion): Version und Inhalte einmal berechnen;
 *                                      false: bei geänderten Dateien neu (Entwicklung, Tests)
 */
export function kontoAssets({ kontoRoot, sharedRoot, webVersion, festeVersion = false }) {
  let stand = null; // { schluessel, version }
  const cache = new Map(); // datei → { version, body, etag, br?, gz? }

  function dateien() {
    const liste = [];
    for (const o of ORDNER) {
      let namen = [];
      try { namen = readdirSync(join(kontoRoot, o)); } catch { continue; }
      for (const n of namen.sort()) liste.push(join(o, n));
    }
    return liste;
  }

  /** Aktuelle Konto-Version (in der Entwicklung über Größe und Änderungszeit aller Dateien geprüft). */
  function version() {
    if (stand && festeVersion) return stand.version;
    const liste = dateien();
    const schluessel = liste.map((d) => { const s = statSync(join(kontoRoot, d)); return `${d}:${s.size}:${s.mtimeMs}`; }).join('|');
    if (stand?.schluessel === schluessel) return stand.version;
    const h = createHash('sha256');
    for (const d of liste) { h.update(d); h.update('\0'); h.update(readFileSync(join(kontoRoot, d))); h.update('\0'); }
    stand = { schluessel, version: h.digest('hex').slice(0, 12) };
    cache.clear();
    return stand.version;
  }

  function leseRoh(pfad) {
    try { return readFileSync(pfad, 'utf8'); } catch { return null; }
  }

  /** Statische Abhängigkeiten (transitiv) der Einstiegs-Module als versionierte Adressen. */
  function abhaengigkeiten(einstiege, versionen) {
    const gesehen = new Set(einstiege);
    const vorladen = [];
    const offen = [...einstiege];
    while (offen.length) {
      const adresse = offen.shift();
      const url = new URL(adresse, 'http://x');
      let text = null;
      if (url.pathname.startsWith('/konto/js/')) {
        const roh = leseRoh(join(kontoRoot, 'js', url.pathname.slice('/konto/js/'.length)));
        text = roh == null ? null : versioniereJs(roh, versionen);
      } else if (url.pathname.startsWith('/shared/')) {
        text = leseRoh(join(sharedRoot, url.pathname.slice('/shared/'.length)));
      }
      if (text == null) continue;
      for (const spez of statischeImports(text)) {
        if (!/^\.{1,2}\//.test(spez) && !spez.startsWith('/')) continue;
        const ziel = new URL(spez, url);
        if (ziel.pathname.includes('..')) continue;
        const z = ziel.pathname + ziel.search;
        if (gesehen.has(z)) continue;
        gesehen.add(z);
        vorladen.push(z);
        offen.push(z);
      }
    }
    return vorladen;
  }

  function baueHtml(roh, versionen) {
    const html = renderBlockierend(versioniereHtml(roh, versionen));
    const kopfEnde = html.search(/<\/head>/i);
    if (kopfEnde < 0) return html;
    const kopf = html.slice(0, kopfEnde);
    const einstiege = [...kopf.matchAll(/<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["']([^"']+)["']/gi)].map((m) => m[1])
      .filter((s) => s.startsWith('/konto/js/'));
    const liste = abhaengigkeiten(einstiege, versionen);
    if (!liste.length) return html;
    const erstes = kopf.search(/<script\b[^>]*\btype=["']module["']/i);
    const stelle = erstes >= 0 ? erstes : kopfEnde;
    const zeilen = liste.map((a) => `<link rel="modulepreload" href="${a}">\n  `).join('');
    return `${html.slice(0, stelle)}${zeilen}${html.slice(stelle)}`;
  }

  /** Liefert den Eintrag für eine Datei (oder null, wenn es sie nicht gibt). */
  function lade(datei, typ) {
    const v = version();
    const wv = webVersion();
    const vorhanden = cache.get(datei);
    if (vorhanden && vorhanden.version === v && vorhanden.webVersion === wv) return vorhanden;
    const roh = leseRoh(join(kontoRoot, datei));
    if (roh == null) return null;
    const versionen = { version: v, webVersion: wv };
    const text = typ === 'js' ? versioniereJs(roh, versionen) : typ === 'html' ? baueHtml(roh, versionen) : roh;
    const body = Buffer.from(text, 'utf8');
    const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`;
    const eintrag = { version: v, webVersion: wv, body, etag, br: null, gz: null };
    cache.set(datei, eintrag);
    return eintrag;
  }

  /** Komprimierte Fassung (einmal je Eintrag berechnet). */
  async function komprimiert(eintrag, art) {
    if (art === 'br') {
      eintrag.br ??= brotli(eintrag.body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: eintrag.body.length } });
      return eintrag.br;
    }
    eintrag.gz ??= gzip(eintrag.body, { level: 9 });
    return eintrag.gz;
  }

  return { version, lade, komprimiert };
}

/**
 * Setzt blocking="render" an die Modul-Skripte unter /konto/js/ im <head> (nur dort, nur ohne eigenes blocking).
 * Ohne Netz (Module immutable im Cache, Daten im Zwischenspeicher) kostet das nur die Ausführungszeit.
 * Browser ohne Unterstützung (Safari, Firefox) ignorieren das Attribut.
 */
export function renderBlockierend(html) {
  const kopfEnde = html.search(/<\/head>/i);
  if (kopfEnde < 0) return html;
  const kopf = html.slice(0, kopfEnde).replace(/<script\b(?![^>]*\bblocking=)([^>]*\btype=["']module["'][^>]*\bsrc=["']\/konto\/js\/[^>]*)>/gi,
    '<script blocking="render"$1>');
  return kopf + html.slice(kopfEnde);
}

/** Bevorzugte Kodierung laut Accept-Encoding: 'br', 'gzip' oder null. */
export function waehleKodierung(kopf) {
  const angebot = String(kopf ?? '').toLowerCase().split(',').map((s) => {
    const [name, ...p] = s.trim().split(';');
    const q = p.map((x) => x.trim()).find((x) => x.startsWith('q='));
    return { name: name.trim(), q: q ? Number(q.slice(2)) : 1 };
  }).filter((a) => a.q > 0);
  if (angebot.some((a) => a.name === 'br')) return 'br';
  if (angebot.some((a) => a.name === 'gzip')) return 'gzip';
  return null;
}

/**
 * onRequest-Handler: beantwortet Konto-HTML/JS/CSS selbst; alles andere läuft weiter (@fastify/static).
 * @param {ReturnType<typeof kontoAssets>} assets
 */
export function kontoAssetHandler(assets) {
  return async function kontoAsset(request, reply) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return;
    const ziel = kontoAssetPfad(request.url);
    if (!ziel) return;
    const eintrag = assets.lade(ziel.datei, ziel.typ);
    if (!eintrag) return; // gibt es nicht: 404 von @fastify/static
    const passend = ziel.v != null && ziel.v === eintrag.version;
    reply.header('Content-Type', TYPEN[ziel.typ]);
    reply.header('Cache-Control', ziel.typ !== 'html' && passend ? 'public, max-age=31536000, immutable' : 'no-cache');
    reply.header('Vary', 'Accept-Encoding');
    reply.header('ETag', eintrag.etag);
    const wenn = request.headers['if-none-match'];
    if (wenn && String(wenn).split(',').some((e) => e.trim().replace(/^W\//, '') === eintrag.etag)) {
      reply.code(304);
      await reply.send();
      return reply;
    }
    const art = eintrag.body.length >= 512 ? waehleKodierung(request.headers['accept-encoding']) : null;
    const body = art ? await assets.komprimiert(eintrag, art) : eintrag.body;
    if (art) reply.header('Content-Encoding', art);
    reply.header('Content-Length', body.length);
    await reply.send(body);
    return reply;
  };
}

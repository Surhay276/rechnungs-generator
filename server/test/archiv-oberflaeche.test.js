// Archiv-Seite im Konto (konto/archiv.html): statische Prüfungen wie konto-oberflaeche.test.js
// und Logik-Tests für das Hochladen der Originale (konto/js/originale-upload.js) mit Fake-fetch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';

const KONTO = join(REPO_ROOT, 'konto');
const WEB = join(REPO_ROOT, 'web');
const lies = (pfad) => readFileSync(pfad, 'utf8');
const HTML = lies(join(KONTO, 'archiv.html'));
const JS = ['archiv.js', 'originale-upload.js'];

const cspMeta = (html) => html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/i)?.[1] ?? null;

function sichtbareTexte(html) {
  const ohne = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const attribute = [...ohne.matchAll(/\b(?:alt|title|aria-label|placeholder|content)="([^"]*)"/gi)].map((m) => m[1]);
  return [ohne.replace(/<[^>]*>/g, ' '), ...attribute].join('\n');
}

function dateiZu(url) {
  const pfad = url.split(/[?#]/)[0];
  if (pfad.startsWith('/konto/')) return join(KONTO, pfad.slice('/konto/'.length));
  return join(WEB, pfad.replace(/^\//, ''));
}

// ---------- statisch ----------
test('archiv.html: CSP-Meta identisch zu web/index.html und konto/index.html', () => {
  const soll = cspMeta(lies(join(WEB, 'index.html')));
  assert.ok(soll);
  assert.equal(cspMeta(HTML), soll);
  assert.equal(cspMeta(lies(join(KONTO, 'index.html'))), soll);
});

test('archiv.html: Grundgerüst, kein Inline-Skript, keine Inline-Handler', () => {
  assert.match(HTML, /<html lang="de">/);
  assert.match(HTML, /<meta name="robots" content="noindex">/);
  assert.match(HTML, /<title>Archiv · Saldwell<\/title>/);
  const skripte = [...HTML.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter((m) => !/\/konto\/js\/(?:thema|sprache)\.js/.test(m[1])) /* Thema: klassisches Skript vor den Stylesheets */;
  // Symbole, Seiten-Skript, Firmenwahl im Kopf (Phase G) und gemeinsame Navigation
  assert.equal(skripte.length, 4);
  assert.match(skripte[0][1], /\ssrc="\/konto\/js\/ikonen\.js"/);
  assert.match(skripte[1][1], /\ssrc="\/konto\/js\/archiv\.js"/);
  assert.match(skripte[2][1], /\ssrc="\/konto\/js\/firmenwahl\.js"/);
  assert.match(skripte[3][1], /\ssrc="\/konto\/js\/navigation\.js"/);
  for (const m of skripte) assert.equal(m[2].trim(), '');
  assert.equal(HTML.match(/<[a-z][^>]*\son[a-z]+\s*=/i), null);
  assert.doesNotMatch(HTML, /javascript:/i);
  assert.doesNotMatch(HTML, /\sstyle="/i, 'keine Inline-Styles');
});

test('archiv.html: Verweise existieren, gleiche Schrift und Stile wie die Übersicht', () => {
  const verweise = [
    ...[...HTML.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/gi)].map((m) => m[1]),
    ...[...HTML.matchAll(/<link\b[^>]*\srel="(?:stylesheet|preload)"[^>]*\shref="([^"]+)"/gi)].map((m) => m[1]),
  ];
  assert.ok(verweise.includes('/konto/css/konto.css'));
  assert.ok(verweise.includes('/konto/css/archiv.css'));
  assert.ok(verweise.includes('/fonts/inter-var.woff2'));
  for (const url of verweise) {
    assert.doesNotMatch(url, /^(?:https?:)?\/\//);
    assert.ok(existsSync(dateiZu(url)), `${url} fehlt`);
  }
  for (const name of JS) {
    for (const m of lies(join(KONTO, 'js', name)).matchAll(/\bfrom\s+['"](\.[^'"]+)['"]/g)) {
      assert.ok(existsSync(join(KONTO, 'js', m[1])), `${name}: Import ${m[1]} fehlt`);
    }
  }
});

test('archiv.html: alle API-Pfade und Export-Links da', () => {
  for (const pfad of ['/api/archiv/export.zip?lang=de', '/api/archiv/rechnungen.csv', '/api/archiv/protokoll.csv', '/api/archiv/verfahrensdokumentation?lang=de']) {
    assert.ok(HTML.includes(`href="${pfad}"`), pfad);
  }
  assert.doesNotMatch(HTML, /name="sprache"/, 'Sprache folgt dem Browser, keine Einstellung im Archiv');
  assert.match(HTML, /<details\b[^>]*id="protokoll"/);
  const js = lies(join(KONTO, 'js', 'archiv.js'));
  for (const pfad of ["'/api/archiv'", "'/api/archiv/pruefung'", "'/api/archiv/luecken'", '/api/archiv/protokoll?vor=', "'/api/konto/ich'", '/dateien/${art}']) {
    assert.ok(js.includes(pfad), pfad);
  }
  assert.match(js, /import \{ zurAnmeldung as geheZurAnmeldung \} from '\.\/anmelde-weg\.js'/, 'Rücksprung mit Query über anmelde-weg.js');
  assert.match(js, /timeZone: 'Europe\/Berlin'/);
});

test('keine Gedankenstriche in sichtbaren Texten und Meldungen', () => {
  assert.doesNotMatch(sichtbareTexte(HTML), /[–—]/);
  for (const name of JS) {
    const strings = [...lies(join(KONTO, 'js', name)).matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]);
    for (const s of strings) assert.doesNotMatch(s, /[–—]/, `${name}: Gedankenstrich in "${s}"`);
  }
});

test('kein innerHTML, outerHTML, insertAdjacentHTML oder document.write', () => {
  for (const name of JS) {
    assert.doesNotMatch(lies(join(KONTO, 'js', name)), /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write/, name);
  }
});

test('originale-upload.js schreibt nie in die IndexedDB der Gratis-App', () => {
  const js = lies(join(KONTO, 'js', 'originale-upload.js'));
  assert.doesNotMatch(js, /readwrite|\.put\(|\.add\(\s*[a-z]+\s*,|\.delete\(|createObjectStore|deleteDatabase/);
  assert.match(js, /'readonly'/);
});

// ---------- Logik: originaleHochladen ----------
const { originaleHochladen, MERKER_KEY } = await import('../../konto/js/originale-upload.js');
const sha = (b) => createHash('sha256').update(b).digest('hex');

function fakeSpeicher(start = {}) {
  const daten = new Map(Object.entries(start));
  return { getItem: (k) => (daten.has(k) ? daten.get(k) : null), setItem: (k, v) => daten.set(k, String(v)), daten };
}

function fakeFetch(antworten = {}) {
  const aufrufe = [];
  const fn = async (url, init) => {
    aufrufe.push({ url, init });
    const a = antworten[url] ?? { status: 201, body: { ok: true } };
    if (a === 'netz') throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status, headers: { 'content-type': 'application/json' } });
  };
  fn.aufrufe = aufrufe;
  return fn;
}

const PDF = new TextEncoder().encode('%PDF-1.7\nTest\n%%EOF');
const XML = '<?xml version="1.0"?><Invoice>ä</Invoice>';
const eintrag = (id, mehr = {}) => ({
  id, pdf: PDF, pdfName: `Rechnung ${id}.pdf`, pdfHash: sha(PDF), xml: XML, xmlName: `${id}.xml`, xmlHash: sha(Buffer.from(XML, 'utf8')), ...mehr,
});

test('lädt PDF und XML mit Rohbytes, Content-Type, x-sha256 und x-dateiname hoch', async () => {
  const fetchFn = fakeFetch();
  const speicher = fakeSpeicher();
  const r = await originaleHochladen({ apiBasis: 'https://x.test', fetchFn, lesen: async () => [eintrag('a/1')], speicher, sitzung: new Set() });
  assert.deepEqual(r.hochgeladen, ['a/1:pdf', 'a/1:xml']);
  assert.equal(fetchFn.aufrufe.length, 2);
  const [pdf, xml] = fetchFn.aufrufe;
  assert.equal(pdf.url, 'https://x.test/api/archiv/a%2F1/dateien/pdf');
  assert.equal(pdf.init.method, 'PUT');
  assert.equal(pdf.init.credentials, 'same-origin');
  assert.equal(pdf.init.headers['Content-Type'], 'application/pdf');
  assert.equal(pdf.init.headers['x-sha256'], sha(PDF));
  assert.equal(pdf.init.headers['x-dateiname'], encodeURIComponent('Rechnung a/1.pdf'));
  assert.deepEqual(Buffer.from(pdf.init.body), Buffer.from(PDF));
  assert.equal(xml.url, 'https://x.test/api/archiv/a%2F1/dateien/xml');
  assert.equal(xml.init.headers['Content-Type'], 'application/xml');
  assert.equal(xml.init.headers['x-sha256'], sha(Buffer.from(XML, 'utf8')));
  assert.equal(Buffer.from(xml.init.body).toString('utf8'), XML);
  // Merker: id → { pdf: hash, xml: hash }
  assert.deepEqual(JSON.parse(speicher.daten.get(MERKER_KEY)), { 'a/1': { pdf: sha(PDF), xml: sha(Buffer.from(XML, 'utf8')) } });
});

test('kein zweiter Upload, wenn der Merker den Hash kennt', async () => {
  const speicher = fakeSpeicher();
  const sitzung = new Set();
  await originaleHochladen({ fetchFn: fakeFetch(), lesen: async () => [eintrag('r1')], speicher, sitzung });
  const fetchFn = fakeFetch();
  const r = await originaleHochladen({ fetchFn, lesen: async () => [eintrag('r1')], speicher, sitzung });
  assert.equal(fetchFn.aufrufe.length, 0);
  assert.deepEqual(r.hochgeladen, []);
});

test('fehlender Hash wird per crypto.subtle berechnet, nur vorhandene Arten werden gesendet', async () => {
  const fetchFn = fakeFetch();
  const ohneHash = { id: 'r2', pdf: PDF.buffer.slice(PDF.byteOffset, PDF.byteOffset + PDF.byteLength) };
  const r = await originaleHochladen({ fetchFn, lesen: async () => [ohneHash], speicher: fakeSpeicher(), sitzung: new Set() });
  assert.deepEqual(r.hochgeladen, ['r2:pdf']);
  assert.equal(fetchFn.aufrufe[0].init.headers['x-sha256'], sha(PDF));
  assert.equal(fetchFn.aufrufe[0].init.headers['x-dateiname'], 'r2.pdf');
});

test('409 already_archived merken, 409 not_finalized später erneut, 404 überspringen', async () => {
  const speicher = fakeSpeicher();
  const sitzung = new Set();
  const antworten = {
    '/api/archiv/fest/dateien/pdf': { status: 409, body: { code: 'already_archived' } },
    '/api/archiv/fest/dateien/xml': { status: 200, body: {} },
    '/api/archiv/offen/dateien/pdf': { status: 409, body: { code: 'not_finalized' } },
    '/api/archiv/offen/dateien/xml': { status: 409, body: { code: 'not_finalized' } },
    '/api/archiv/weg/dateien/pdf': { status: 404, body: { code: 'not_found' } },
    '/api/archiv/weg/dateien/xml': { status: 404, body: { code: 'not_found' } },
  };
  const lesen = async () => [eintrag('fest'), eintrag('offen'), eintrag('weg')];
  const r = await originaleHochladen({ fetchFn: fakeFetch(antworten), lesen, speicher, sitzung });
  assert.deepEqual(r.vorhanden, ['fest:pdf']);
  assert.deepEqual(r.hochgeladen, ['fest:xml']);
  assert.deepEqual(r.spaeter, ['offen:pdf', 'offen:xml']);
  assert.deepEqual(r.uebersprungen, ['weg:pdf', 'weg:xml']);
  assert.deepEqual(r.fehler, []);
  assert.equal(r.abgebrochen, false);
  assert.deepEqual(Object.keys(JSON.parse(speicher.daten.get(MERKER_KEY))), ['fest']);

  // Zweiter Lauf: nur not_finalized wird erneut gesendet (jetzt abgeschlossen), 404 in dieser Sitzung nicht
  const zweiter = fakeFetch();
  const r2 = await originaleHochladen({ fetchFn: zweiter, lesen, speicher, sitzung });
  assert.deepEqual(zweiter.aufrufe.map((a) => a.url), ['/api/archiv/offen/dateien/pdf', '/api/archiv/offen/dateien/xml']);
  assert.deepEqual(r2.hochgeladen, ['offen:pdf', 'offen:xml']);
});

test('nur abgeschlossene ids, wenn eine Auswahl übergeben wird', async () => {
  const fetchFn = fakeFetch();
  await originaleHochladen({ fetchFn, lesen: async () => [eintrag('ja'), eintrag('nein')], abgeschlossen: ['ja'], speicher: fakeSpeicher(), sitzung: new Set() });
  assert.ok(fetchFn.aufrufe.every((a) => a.url.includes('/ja/')));
  assert.equal(fetchFn.aufrufe.length, 2);
});

test('401 und Netzwerkfehler brechen ab, 5xx wird beim nächsten Mal erneut versucht', async () => {
  const lesen = async () => [eintrag('a'), eintrag('b')];
  const ab = fakeFetch({ '/api/archiv/a/dateien/pdf': { status: 401, body: { code: 'auth_required' } } });
  const r = await originaleHochladen({ fetchFn: ab, lesen, speicher: fakeSpeicher(), sitzung: new Set() });
  assert.equal(r.abgebrochen, true);
  assert.equal(ab.aufrufe.length, 1);

  const netz = fakeFetch({ '/api/archiv/a/dateien/pdf': 'netz' });
  const rn = await originaleHochladen({ fetchFn: netz, lesen, speicher: fakeSpeicher(), sitzung: new Set() });
  assert.equal(rn.abgebrochen, true);
  assert.deepEqual(rn.fehler, ['a:pdf']);

  const speicher = fakeSpeicher();
  const sitzung = new Set();
  const kaputt = fakeFetch({ '/api/archiv/a/dateien/pdf': { status: 503, body: {} } });
  const r5 = await originaleHochladen({ fetchFn: kaputt, lesen, speicher, sitzung });
  assert.deepEqual(r5.fehler, ['a:pdf']);
  assert.equal(r5.hochgeladen.length, 3);
  const nochmal = fakeFetch();
  await originaleHochladen({ fetchFn: nochmal, lesen, speicher, sitzung });
  assert.deepEqual(nochmal.aufrufe.map((a) => a.url), ['/api/archiv/a/dateien/pdf']);
});

test('kaputter Merker, leere Datenbank und Lesefehler sind kein Fehler', async () => {
  const fetchFn = fakeFetch();
  const r = await originaleHochladen({ fetchFn, lesen: async () => [eintrag('x')], speicher: fakeSpeicher({ [MERKER_KEY]: '{kaputt' }), sitzung: new Set() });
  assert.equal(r.hochgeladen.length, 2);
  const leer = await originaleHochladen({ fetchFn, lesen: async () => [], speicher: fakeSpeicher() });
  assert.deepEqual(leer.hochgeladen, []);
  const wirft = await originaleHochladen({ fetchFn, lesen: async () => { throw new Error('x'); }, speicher: fakeSpeicher() });
  assert.equal(wirft.abgebrochen, false);
  // Ohne IndexedDB (Node) liefert der Standard-Leser einfach nichts
  const { leseOriginale } = await import('../../konto/js/originale-upload.js');
  assert.deepEqual(await leseOriginale(), []);
});

test('archiv.html: Seitenkopf mit Export rechts, Liste statt Tabelle, Symbole aus ikonen.js', () => {
  // Kein Kopf-Karte mit Text: Titel direkt als Seitenkopf, Export daneben, keine Export-Karte unten
  assert.match(HTML, /<div class="a-seitenkopf">[\s\S]*?<h1 class="k-titel" id="titel">Archiv<\/h1>[\s\S]*?<div class="a-export\b/);
  assert.doesNotMatch(HTML, /id="export-titel"/);
  assert.doesNotMatch(HTML, /<table\b/);
  assert.match(HTML, /<ul class="a-liste" id="rechnungen-liste"/);
  // Ein beschrifteter Export-Knopf („Exportieren“ mit Download-Symbol) öffnet das Menü mit allen Exporten
  assert.match(HTML, /id="export-mehr"[^>]*aria-haspopup="menu"[^>]*aria-controls="export-menue"[^>]*>\s*<span class="k-ikon-platz" data-ikon="download"><\/span><span>Exportieren<\/span>/);
  assert.match(HTML, /<div class="a-menue" id="export-menue" role="menu"/);
  const exportMenue = HTML.slice(HTML.indexOf('id="export-menue"'), HTML.indexOf('</div>', HTML.indexOf('id="export-menue"')));
  for (const id of ['export-zip', 'export-doku']) assert.match(exportMenue, new RegExp(`id="${id}" role="menuitem"`));
  assert.match(exportMenue, /rechnungen\.csv/);
  assert.match(exportMenue, /protokoll\.csv/);
  assert.doesNotMatch(HTML, /export-zip-handy|a-nur-handy|a-nur-gross/, 'kein unbeschrifteter Handy-Knopf mehr');
  // Prüfung nur bei Abweichungen sichtbar
  assert.match(HTML, /id="pruefung"[^>]*hidden/);
  const js = lies(join(KONTO, 'js', 'archiv.js'));
  assert.match(js, /\$\('pruefung'\)\.hidden = ok;/);
  assert.match(js, /from '\.\/ikonen\.js'/);
  assert.doesNotMatch(js, /createElementNS/, 'keine eigenen SVG-Pfade mehr');
  // Zeile in einer Zeile: Dateisymbol (lädt PDF), Nummer und Kunde, Betrag und Datum, Mehr-Menü (ellipsis, waagrecht) mit den Downloads
  assert.match(js, /ikon\('file-text'\)/);
  assert.match(js, /ikon\('download'\)/);
  assert.match(js, /ikon\('ellipsis'\)/);
  assert.doesNotMatch(js, /more-vertical/, 'Mehr ist überall waagrecht');
  // CSV-Downloads mit Tabellen-Symbol, ZIP mit Archiv-Symbol
  assert.match(exportMenue, /data-ikon="file-archive"><\/span><span>Alles als ZIP/);
  assert.match(exportMenue, /data-ikon="file-spreadsheet"><\/span><span>Rechnungen als CSV/);
  assert.match(exportMenue, /data-ikon="file-spreadsheet"><\/span><span>Protokoll als CSV/);
  assert.match(js, /'aria-haspopup': 'menu'/);
  assert.match(js, /\[symbol, text, rechts, aktion\]/);
  assert.doesNotMatch(js, /a-zeile-aktionen|a-datei/, 'keine zweite Aktionszeile');
  const css = lies(join(KONTO, 'css', 'archiv.css'));
  // Auch schmal bleibt die Zeile einzeilig: keine Regel schiebt Aktionen in eine zweite Grid-Zeile
  assert.doesNotMatch(css, /grid-row: 2; justify-content: flex-end/);
  assert.match(css, /@media \(max-width: 760px\), \(pointer: coarse\) \{[\s\S]*?\.a-mehr, \.a-platz \{ width: 44px; height: 44px; \}/);
});

// Tests für server/konto-assets.js und server/kompression.js: Konto-Dateien versioniert (alle Imports mit
// derselben ?v=), Vorladen der Import-Ketten, Cache-Regeln, ETag/304 und Kompression ohne Zusatzpaket.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import zlib from 'node:zlib';
import Fastify from 'fastify';
import { buildApp } from '../app.js';
import { REPO_ROOT } from '../config.js';
import {
  kontoAssetPfad, versioniereJs, versioniereHtml, statischeImports, waehleKodierung, renderBlockierend,
} from '../konto-assets.js';
import { kompressionHook } from '../kompression.js';

const KONTO = join(REPO_ROOT, 'konto');
const WEB_VERSION = JSON.parse(readFileSync(join(REPO_ROOT, 'web', 'version.json'), 'utf8')).version;
let app;
let version;

before(async () => {
  app = await buildApp({ logger: false, production: false });
  await app.ready();
  version = app.kontoAssets.version();
});
after(() => app.close());

// Relative Angaben in import/export … from, import '…' und import('…')
const ANGABEN_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]+)\1/g;

test('Konto-Version: 12 Hex-Zeichen, stabil', () => {
  assert.match(version, /^[0-9a-f]{12}$/);
  assert.equal(app.kontoAssets.version(), version);
});

test('alle relativen Imports in konto/js tragen die Konto- bzw. App-Version', async () => {
  const dateien = readdirSync(join(KONTO, 'js')).filter((d) => d.endsWith('.js'));
  assert.ok(dateien.length > 20);
  for (const d of dateien) {
    const res = await app.inject(`/konto/js/${d}?v=${version}`);
    assert.equal(res.statusCode, 200, d);
    for (const [, , spez] of res.body.matchAll(ANGABEN_RE)) {
      if (spez.includes('…')) continue; // Beispiel im Kommentar
      const [pfad, query] = spez.split('?');
      const soll = pfad.startsWith('../../shared/') ? WEB_VERSION : version;
      assert.equal(query, `v=${soll}`, `${d}: ${spez}`);
      // Ziel gibt es wirklich
      const ziel = pfad.startsWith('../../shared/') ? join(REPO_ROOT, 'shared', pfad.slice(13)) : join(KONTO, 'js', pfad.slice(2));
      assert.ok(existsSync(ziel), `${d}: ${spez} fehlt`);
    }
    // Feste Konto-Pfade in Zeichenketten ebenso
    for (const [, pfad] of res.body.matchAll(/['"](\/konto\/(?:js|css|img)\/[^'"]+)['"]/g)) {
      assert.ok(pfad.endsWith(`?v=${version}`), `${d}: ${pfad}`);
    }
  }
});

test('dynamischer Import bekommt dieselbe Query wie der statische (eine Modulinstanz)', () => {
  const v = { version: 'abc123abc123', webVersion: '9' };
  const js = versioniereJs([
    "import { a } from './x.js';",
    "import {\n  b,\n} from './y.js';",
    "export { c } from './z.js';",
    "import './seiteneffekt.js';",
    "const m = await import('./x.js');",
    "import { s } from '../../shared/firma-minimum.js';",
    "const css = '/konto/css/a.css'; const alt = '/konto/css/b.css?v=6';",
    "import(`/js/store.js?v=${version}`);",
  ].join('\n'), v);
  assert.match(js, /from '\.\/x\.js\?v=abc123abc123'/);
  assert.match(js, /import\('\.\/x\.js\?v=abc123abc123'\)/);
  assert.match(js, /from '\.\/y\.js\?v=abc123abc123'/);
  assert.match(js, /from '\.\/z\.js\?v=abc123abc123'/);
  assert.match(js, /import '\.\/seiteneffekt\.js\?v=abc123abc123'/);
  assert.match(js, /'\.\.\/\.\.\/shared\/firma-minimum\.js\?v=9'/);
  assert.match(js, /'\/konto\/css\/a\.css\?v=abc123abc123'/);
  assert.match(js, /'\/konto\/css\/b\.css\?v=abc123abc123'/);
  assert.match(js, /import\(`\/js\/store\.js\?v=\$\{version\}`\)/);
  // zweimal angewandt ändert nichts mehr
  assert.equal(versioniereJs(js, v), js);
});

test('renderBlockierend: nur Konto-Module im Kopf, klassische Skripte und der Körper bleiben', () => {
  const roh = '<head>\n<script src="/konto/js/thema.js"></script>\n<script type="module" src="/konto/js/a.js?v=1"></script>\n'
    + '<script blocking="render" type="module" src="/konto/js/b.js"></script>\n<script type="module" src="/shared/c.js"></script>\n</head>\n'
    + '<body><script type="module" src="/konto/js/d.js"></script></body>';
  const html = renderBlockierend(roh);
  assert.ok(html.includes('<script blocking="render" type="module" src="/konto/js/a.js?v=1">'));
  assert.equal(html.match(/blocking=/g).length, 2);
  assert.ok(html.includes('<script src="/konto/js/thema.js">'));
  assert.ok(html.includes('<script type="module" src="/shared/c.js">'));
  assert.ok(html.includes('<body><script type="module" src="/konto/js/d.js">'));
  assert.equal(renderBlockierend('<p>ohne Kopf</p>'), '<p>ohne Kopf</p>');
});

test('statischeImports: nur statische, keine dynamischen', () => {
  const liste = statischeImports("import a from './a.js';\nimport {\n x\n} from './b.js';\nimport './c.js';\nexport * from './d.js';\nawait import('./e.js');");
  assert.deepEqual(liste, ['./a.js', './b.js', './c.js', './d.js']);
});

test('Konto-Seiten: alle Verweise versioniert, modulepreload vor den Modulen, Ziele vorhanden', async () => {
  const seiten = readdirSync(KONTO).filter((d) => d.endsWith('.html'));
  for (const s of seiten) {
    const res = await app.inject(`/konto/${s}`);
    assert.equal(res.statusCode, 200, s);
    assert.equal(res.headers['cache-control'], 'no-cache', s);
    const html = res.body;
    // Datei ohne Versionen entspricht der Datei auf der Platte (bis auf das Vorladen)
    const ohne = html.replace(/\?v=[0-9a-f]{12}/g, '').replace(/<link rel="modulepreload" href="[^"]+">\n {2}/g, '')
      .replace(/<script blocking="render"/g, '<script');
    assert.equal(ohne, readFileSync(join(KONTO, s), 'utf8'), s);
    for (const [, pfad] of html.matchAll(/\s(?:src|href)="(\/konto\/(?:js|css|img)\/[^"]+)"/g)) {
      assert.ok(pfad.endsWith(`?v=${version}`), `${s}: ${pfad}`);
    }
    const vorladen = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
    const erstesModul = html.search(/<script (?:blocking="render" )?type="module"/);
    // Modul-Skripte im Kopf halten das erste Bild an (Seitenwechsel ohne Skelett und Platzhalter)
    const kopf = html.slice(0, html.search(/<\/head>/i));
    for (const [tag] of kopf.matchAll(/<script\b[^>]*type="module"[^>]*>/g)) assert.match(tag, /blocking="render"/, `${s}: ${tag}`);
    if (vorladen.length) assert.ok(html.indexOf('modulepreload') < erstesModul, s);
    for (const a of vorladen) {
      const r = await app.inject(a);
      assert.equal(r.statusCode, 200, `${s}: ${a}`);
      if (a.startsWith('/konto/')) assert.match(r.headers['cache-control'], /immutable/, `${s}: ${a}`);
    }
  }
});

test('Rechnungen: tiefe Import-Kette wird vorgeladen', async () => {
  const html = (await app.inject('/konto/rechnungen.html')).body;
  for (const m of ['api.js', 'rechnungen-logik.js', 'zustaende.js', 'formular.js']) {
    assert.ok(html.includes(`<link rel="modulepreload" href="/konto/js/${m}?v=${version}">`), m);
  }
});

test('ETag: 304 bei passendem If-None-Match', async () => {
  const eins = await app.inject('/konto/rechnungen.html');
  const etag = eins.headers.etag;
  assert.ok(etag);
  const zwei = await app.inject({ url: '/konto/rechnungen.html', headers: { 'if-none-match': etag } });
  assert.equal(zwei.statusCode, 304);
  assert.equal(zwei.rawPayload.length, 0);
});

test('Kompression: Brotli und gzip liefern denselben Inhalt', async () => {
  const roh = await app.inject(`/konto/js/rechnungen.js?v=${version}`);
  const br = await app.inject({ url: `/konto/js/rechnungen.js?v=${version}`, headers: { 'accept-encoding': 'gzip, deflate, br' } });
  assert.equal(br.headers['content-encoding'], 'br');
  assert.match(br.headers.vary, /Accept-Encoding/);
  assert.equal(zlib.brotliDecompressSync(br.rawPayload).toString(), roh.body);
  assert.ok(br.rawPayload.length < roh.rawPayload.length / 2);
  const gz = await app.inject({ url: `/konto/js/rechnungen.js?v=${version}`, headers: { 'accept-encoding': 'gzip' } });
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.equal(zlib.gunzipSync(gz.rawPayload).toString(), roh.body);
});

test('kontoAssetPfad: nur erlaubte Formen', () => {
  assert.deepEqual(kontoAssetPfad('/konto/'), { datei: 'index.html', typ: 'html', v: null });
  assert.deepEqual(kontoAssetPfad('/konto/js/api.js?v=abc'), { datei: 'js/api.js', typ: 'js', v: 'abc' });
  assert.deepEqual(kontoAssetPfad('/konto/css/konto.css'), { datei: 'css/konto.css', typ: 'css', v: null });
  assert.equal(kontoAssetPfad('/konto/js/x.css'), null);
  assert.equal(kontoAssetPfad('/konto/css/../js/api.js'), null);
  assert.equal(kontoAssetPfad('/konto/img/a.svg'), null);
  assert.equal(kontoAssetPfad('/konto/js/a.html'), null);
});

test('versioniereHtml: nur Konto-Pfade', () => {
  const html = '<link href="/konto/css/a.css"><script src="/konto/js/b.js"></script><link href="/fonts/x.woff2">';
  assert.equal(versioniereHtml(html, { version: 'v1' }),
    '<link href="/konto/css/a.css?v=v1"><script src="/konto/js/b.js?v=v1"></script><link href="/fonts/x.woff2">');
});

test('waehleKodierung', () => {
  assert.equal(waehleKodierung('gzip, deflate, br'), 'br');
  assert.equal(waehleKodierung('gzip'), 'gzip');
  assert.equal(waehleKodierung('br;q=0, gzip'), 'gzip');
  assert.equal(waehleKodierung(''), null);
});

test('Kompression der API: großes JSON komprimiert, kleines nicht, Server-Timing gesetzt', async () => {
  const f = Fastify({ logger: false });
  f.get('/gross', async () => ({ liste: Array.from({ length: 200 }, (_, i) => ({ i, name: `Eintrag ${i}` })) }));
  f.get('/klein', async () => ({ ok: true }));
  f.addHook('onSend', kompressionHook);
  await f.ready();
  const gross = await f.inject({ url: '/gross', headers: { 'accept-encoding': 'br' } });
  assert.equal(gross.headers['content-encoding'], 'br');
  assert.equal(JSON.parse(zlib.brotliDecompressSync(gross.rawPayload).toString()).liste.length, 200);
  const klein = await f.inject({ url: '/klein', headers: { 'accept-encoding': 'br' } });
  assert.equal(klein.headers['content-encoding'], undefined);
  await f.close();
  const h = await app.inject('/api/health');
  assert.match(h.headers['server-timing'], /^app;dur=\d+(\.\d)?$/);
});

test('Schriften: lange frisch ohne Rückfrage, Gratis-App-Dateien mit ?v= immutable', async () => {
  const s = await app.inject('/fonts/inter-var.woff2');
  assert.match(s.headers['cache-control'], /max-age=86400/);
  assert.match(s.headers['cache-control'], /stale-while-revalidate/);
});

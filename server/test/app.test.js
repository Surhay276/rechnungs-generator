// Tests für die Fastify-App (node:test + fastify.inject) mit den echten Ordnern web/ und shared/.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildApp, CSP, ROBOTS_TAG } from '../app.js';
import { REPO_ROOT, loadConfig, sperreSuchmaschinen } from '../config.js';

const WEB = join(REPO_ROOT, 'web');
let app;

before(async () => {
  app = await buildApp({ logger: false, production: false });
  // Testroute für den Fehler-Handler
  app.get('/api/__boom', async () => { throw new Error('geheime Interna /pfad/zu/datei.js'); });
  await app.ready();
});
after(() => app.close());

test('GET /api/health liefert Status und Version', async () => {
  const res = await app.inject('/api/health');
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.status, 'ok');
  assert.equal(typeof body.version, 'string');
  assert.notEqual(body.version, 'unbekannt');
  assert.match(res.headers['cache-control'], /no-store/);
});

test('GET /api/ready ohne DB meldet not-configured', async () => {
  const res = await app.inject('/api/ready');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { status: 'ok', db: 'not-configured' });
});

test('GET /api/ready mit DB: ok bzw. 503', async () => {
  const gut = await buildApp({ logger: false, db: { ping: async () => true } });
  const schlecht = await buildApp({ logger: false, db: { ping: async () => { throw new Error('weg'); } } });
  try {
    const a = await gut.inject('/api/ready');
    assert.equal(a.statusCode, 200);
    assert.equal(a.json().db, 'ok');
    const b = await schlecht.inject('/api/ready');
    assert.equal(b.statusCode, 503);
    assert.equal(b.json().db, 'unavailable');
    assert.doesNotMatch(b.body, /weg/);
  } finally {
    await gut.close();
    await schlecht.close();
  }
});

test('CSP-Header ist identisch mit der Meta-Zeile in web/index.html', async () => {
  const html = readFileSync(join(WEB, 'index.html'), 'utf8');
  const m = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
  assert.ok(m, 'CSP-Meta-Zeile fehlt in web/index.html');
  assert.equal(CSP, m[1]);
  const res = await app.inject({ url: '/', headers: { cookie: 'sw_sitzung=test' } });
  assert.equal(res.headers['content-security-policy'], m[1]);
});

test('Sicherheits-Header gesetzt, HSTS nur in Produktion', async () => {
  const res = await app.inject('/api/health');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
  assert.equal(res.headers['x-frame-options'], 'DENY');
  assert.ok(res.headers['permissions-policy']);
  assert.equal(res.headers['strict-transport-security'], undefined);

  const prod = await buildApp({ logger: false, production: true });
  try {
    const p = await prod.inject('/api/health');
    assert.match(p.headers['strict-transport-security'], /max-age=\d+/);
  } finally {
    await prod.close();
  }
});

test('GET / ohne Sitzung leitet zur Anmeldung um (Rechnungen nur mit Konto)', async () => {
  const res = await app.inject('/');
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.location, '/konto/anmelden.html');
  assert.equal(res.headers['cache-control'], 'no-store');
  const query = await app.inject('/?neu=rechnung');
  assert.equal(query.headers.location, '/konto/anmelden.html?weiter=%2F%3Fneu%3Drechnung');
});

test('GET / mit Sitzung liefert web/index.html (no-cache), auf dem Server nur ergänzt um die Cloud-Brücke', async () => {
  const res = await app.inject({ url: '/', headers: { cookie: 'sw_sitzung=test' } });
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /^text\/html/);
  const brueckenZeile = '  <script type="module" src="/konto/js/cloud-bruecke.js"></script>\n';
  const sitzungsZeile = '  <meta name="saldwell-sitzung" content="1">\n';
  assert.equal(res.body.replace(sitzungsZeile + brueckenZeile, ''), readFileSync(join(WEB, 'index.html'), 'utf8'));
  assert.equal(res.body.split(brueckenZeile).length, 2);
  assert.equal(res.headers['cache-control'], 'no-cache');
});

test('GET /shared/money.js liefert JavaScript aus shared/', async () => {
  const res = await app.inject('/shared/money.js');
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /^(application|text)\/javascript/);
  assert.equal(res.body, readFileSync(join(REPO_ROOT, 'shared', 'money.js'), 'utf8'));
});

test('GET /js/app.js liefert JavaScript aus web/js/, ?v= wird lange gecacht', async () => {
  const res = await app.inject('/js/app.js');
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /^(application|text)\/javascript/);
  const v = await app.inject('/js/app.js?v=1');
  assert.match(v.headers['cache-control'], /max-age=31536000/);
});

test('../../shared aus web/js/ klemmt am Root und landet bei /shared/', async () => {
  // Browser normalisiert /js/../../shared/money.js zu /shared/money.js
  const url = new URL('../../shared/money.js', 'http://x/js/app.js');
  assert.equal(url.pathname, '/shared/money.js');
  const res = await app.inject(url.pathname);
  assert.equal(res.statusCode, 200);
});

test('Unbekannte /api-Pfade: JSON-404', async () => {
  const res = await app.inject('/api/gibt-es-nicht');
  assert.equal(res.statusCode, 404);
  assert.match(res.headers['content-type'], /application\/json/);
  assert.equal(res.json().status, 404);
});

test('Unbekannte Seiten: web/404.html mit Status 404', async () => {
  const res = await app.inject('/gibt-es-nicht');
  assert.equal(res.statusCode, 404);
  assert.match(res.headers['content-type'], /^text\/html/);
  assert.equal(res.body, readFileSync(join(WEB, '404.html'), 'utf8'));
  const s = await app.inject('/shared/gibt-es-nicht.js');
  assert.equal(s.statusCode, 404);
});

test('Fehler-Handler gibt keine Interna oder Stacktraces heraus', async () => {
  const res = await app.inject('/api/__boom');
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.json(), { error: 'Interner Serverfehler', status: 500 });
  assert.doesNotMatch(res.body, /geheime|stack|\.js/);
});

test('Konfiguration: Standardwerte und kein Secret-Standard', () => {
  const dev = loadConfig({});
  assert.equal(dev.port, 3000);
  assert.equal(dev.host, '127.0.0.1');
  assert.equal(dev.db.password, null);
  const prod = loadConfig({ NODE_ENV: 'production', PORT: '8080' });
  assert.equal(prod.host, '0.0.0.0');
  assert.equal(prod.port, 8080);
  assert.equal(loadConfig({ HOST: '::1' }).host, '::1');
  assert.throws(() => loadConfig({ PORT: 'abc' }));
});

test('Suchmaschinen-Sperre: nur APP_ENV=production erlaubt Indexierung', () => {
  assert.equal(sperreSuchmaschinen({}), true);
  assert.equal(sperreSuchmaschinen({ NODE_ENV: 'production' }), true);
  assert.equal(sperreSuchmaschinen({ APP_ENV: 'test' }), true);
  assert.equal(sperreSuchmaschinen({ APP_ENV: 'production' }), false);
  assert.equal(sperreSuchmaschinen({ APP_ENV: ' Production ' }), false);
  assert.equal(loadConfig({ NODE_ENV: 'production' }).noindex, true);
  assert.equal(loadConfig({ NODE_ENV: 'production', APP_ENV: 'production' }).noindex, false);
});

test('Nicht-Produktion: X-Robots-Tag auf allen Antworten und robots.txt sperrt alles', async () => {
  const t = await buildApp({ logger: false, production: true, noindex: true });
  try {
    for (const url of ['/', '/js/app.js', '/shared/money.js', '/api/health', '/api/gibtsnicht', '/gibtsnicht']) {
      const res = await t.inject(url);
      assert.equal(res.headers['x-robots-tag'], ROBOTS_TAG, url);
      assert.equal(ROBOTS_TAG, 'noindex, nofollow');
    }
    const r = await t.inject('/robots.txt');
    assert.equal(r.statusCode, 200);
    assert.match(r.headers['content-type'], /^text\/plain/);
    assert.equal(r.body, 'User-agent: *\nDisallow: /\n');
    assert.equal(r.headers['x-robots-tag'], ROBOTS_TAG);
  } finally {
    await t.close();
  }
});

test('Produktion (APP_ENV=production): kein X-Robots-Tag, keine robots.txt-Sperre', async () => {
  const p = await buildApp({ logger: false, production: true, noindex: false });
  try {
    const res = await p.inject({ url: '/', headers: { cookie: 'sw_sitzung=test' } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['x-robots-tag'], undefined);
    const r = await p.inject('/robots.txt');
    assert.equal(r.statusCode, 404);
    assert.doesNotMatch(r.body, /Disallow/);
  } finally {
    await p.close();
  }
});

test('Standard ohne opts.noindex folgt APP_ENV', async () => {
  const vorher = process.env.APP_ENV;
  try {
    delete process.env.APP_ENV;
    const a = await buildApp({ logger: false });
    assert.equal((await a.inject('/api/health')).headers['x-robots-tag'], ROBOTS_TAG);
    await a.close();
    process.env.APP_ENV = 'production';
    const b = await buildApp({ logger: false });
    assert.equal((await b.inject('/api/health')).headers['x-robots-tag'], undefined);
    await b.close();
  } finally {
    if (vorher === undefined) delete process.env.APP_ENV; else process.env.APP_ENV = vorher;
  }
});

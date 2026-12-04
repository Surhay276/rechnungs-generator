// Tests für die Fastify-App (node:test + fastify.inject) mit den echten Ordnern web/ und shared/.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildApp, CSP } from '../app.js';
import { REPO_ROOT, loadConfig } from '../config.js';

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
  const res = await app.inject('/');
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

test('GET / liefert web/index.html (no-cache)', async () => {
  const res = await app.inject('/');
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /^text\/html/);
  assert.equal(res.body, readFileSync(join(WEB, 'index.html'), 'utf8'));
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

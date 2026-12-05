// Unit-Tests für das Konto (ohne Datenbank): Passwort, Cookies, Drosselung, E-Mail, CSRF.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.js';
import { kontoPlugin, normalisiereEmail, cookieName } from '../auth/index.js';
import { hashPasswort, pruefePasswort, leseHash, brauchtNeuenHash, passwortLaengeOk } from '../auth/passwort.js';
import { leseCookies, baueCookie } from '../auth/cookies.js';
import { erstelleDrossel } from '../auth/drossel.js';
import { createMemoryMailer } from '../mail/index.js';

test('Passwort: Hash-Format und Prüfung', async () => {
  const h = await hashPasswort('richtig-geheim-123');
  assert.match(h, /^scrypt\$32768\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  assert.equal(leseHash(h).hash.length, 64);
  assert.equal(await pruefePasswort('richtig-geheim-123', h), true);
  assert.equal(await pruefePasswort('falsch-geheim-123', h), false);
  assert.equal(brauchtNeuenHash(h), false);
  // gleiches Passwort, anderes Salz
  assert.notEqual(await hashPasswort('richtig-geheim-123'), h);
});

test('Passwort: kaputte oder manipulierte Hashes werden abgelehnt', async () => {
  assert.equal(await pruefePasswort('x', ''), false);
  assert.equal(await pruefePasswort('x', 'bcrypt$abc'), false);
  assert.equal(leseHash('scrypt$1073741824$8$1$AAAAAAAAAAA=$' + 'A'.repeat(88)), null); // N zu groß
  assert.equal(leseHash('scrypt$30000$8$1$AAAAAAAAAAA=$' + 'A'.repeat(88)), null); // keine Zweierpotenz
});

test('Passwort: Länge 10 bis 200 Zeichen', () => {
  assert.equal(passwortLaengeOk('123456789'), false);
  assert.equal(passwortLaengeOk('1234567890'), true);
  assert.equal(passwortLaengeOk('ä'.repeat(200)), true);
  assert.equal(passwortLaengeOk('a'.repeat(201)), false);
  assert.equal(passwortLaengeOk(undefined), false);
});

test('E-Mail normalisieren und prüfen', () => {
  assert.equal(normalisiereEmail('  Max.Muster@Example.DE '), 'max.muster@example.de');
  assert.equal(normalisiereEmail('ohne-at.de'), null);
  assert.equal(normalisiereEmail('a@b'), null);
  assert.equal(normalisiereEmail('a b@c.de'), null);
  assert.equal(normalisiereEmail(`${'a'.repeat(250)}@b.de`), null);
  assert.equal(normalisiereEmail(42), null);
});

test('Cookies lesen und schreiben', () => {
  assert.deepEqual({ ...leseCookies('a=1; sw_sitzung=abc-_; b="x%20y"') }, { a: '1', sw_sitzung: 'abc-_', b: 'x y' });
  assert.deepEqual({ ...leseCookies(undefined) }, {});
  assert.equal(leseCookies('a=1; a=2').a, '1');
  const c = baueCookie('__Host-sw_sitzung', 'tok', { maxAge: 60, secure: true });
  assert.equal(c, '__Host-sw_sitzung=tok; Path=/; Max-Age=60; HttpOnly; Secure; SameSite=Lax');
  assert.match(baueCookie('sw_sitzung', '', { maxAge: 0 }), /Max-Age=0; Expires=Thu, 01 Jan 1970/);
  assert.throws(() => baueCookie('a b', 'x'));
  assert.throws(() => baueCookie('a', 'x;y'));
  assert.equal(cookieName(true), '__Host-sw_sitzung');
  assert.equal(cookieName(false), 'sw_sitzung');
});

test('Drosselung: Limit, Fenster, Aufräumen', () => {
  let jetzt = 1000;
  const d = erstelleDrossel({ limit: 2, fensterMs: 1000, jetzt: () => jetzt });
  assert.equal(d.versuch('a'), true);
  assert.equal(d.versuch('a'), true);
  assert.equal(d.versuch('a'), false);
  assert.equal(d.versuch('b'), true);
  assert.equal(d.wartezeit('a'), 1);
  jetzt += 1000;
  assert.equal(d.versuch('a'), true);
  assert.equal(d.groesse, 1); // b wurde aufgeräumt
  const klein = erstelleDrossel({ limit: 1, fensterMs: 1000, maxEintraege: 3, jetzt: () => jetzt });
  for (const k of ['1', '2', '3', '4', '5']) klein.versuch(k);
  assert.equal(klein.groesse, 3);
});

async function appOhneDb(extra = {}) {
  const app = await buildApp({ logger: false, production: false, konto: false });
  await app.register(kontoPlugin, { pool: null, mailer: createMemoryMailer(), appOrigin: 'http://localhost:3101', ...extra });
  app.post('/api/__schreiben', async () => ({ ok: true }));
  await app.ready();
  return app;
}

test('CSRF: schreibende API-Anfragen nur vom eigenen Origin', async (t) => {
  const app = await appOhneDb();
  t.after(() => app.close());
  const post = (headers) => app.inject({ method: 'POST', url: '/api/__schreiben', headers, payload: {} });

  let res = await post({});
  assert.equal(res.statusCode, 403);
  assert.equal(res.json().code, 'csrf');
  res = await post({ origin: 'https://boese.example' });
  assert.equal(res.statusCode, 403);
  res = await post({ origin: 'null' });
  assert.equal(res.statusCode, 403);
  res = await post({ referer: 'https://boese.example/seite' });
  assert.equal(res.statusCode, 403);

  assert.equal((await post({ origin: 'http://localhost:3101' })).statusCode, 200);
  assert.equal((await post({ referer: 'http://localhost:3101/konto/' })).statusCode, 200);
  assert.equal((await post({ origin: 'http://localhost:80' })).statusCode, 200); // eigener Host
  // Kodierter Pfad erreicht dieselbe Route und darf die Prüfung nicht umgehen
  for (const url of ['/%61pi/__schreiben', '/%61%70%69/__schreiben']) {
    res = await app.inject({ method: 'POST', url, payload: {} });
    assert.equal(res.statusCode, 403, url);
    assert.equal(res.json().code, 'csrf');
  }
  // GET bleibt frei
  assert.equal((await app.inject('/api/health')).statusCode, 200);
});

test('Ohne Datenbank: Konto-Routen antworten 503, ich ohne Sitzung 401', async (t) => {
  const app = await appOhneDb();
  t.after(() => app.close());
  const res = await app.inject({
    method: 'POST', url: '/api/konto/anmelden', headers: { origin: 'http://localhost:3101' },
    payload: { email: 'a@b.de', passwort: 'zehn-zeichen-ok' },
  });
  assert.equal(res.statusCode, 503);
  const ich = await app.inject({ url: '/api/konto/ich', headers: { cookie: 'sw_sitzung=irgendwas-langes-token-123' } });
  assert.equal(ich.statusCode, 401);
  assert.equal(ich.json().code, 'auth_required');
});

test('Schema: Zusatzfelder und zu lange Werte werden abgelehnt', async (t) => {
  const app = await appOhneDb();
  t.after(() => app.close());
  const post = (payload) => app.inject({
    method: 'POST', url: '/api/konto/anmelden', headers: { origin: 'http://localhost:3101' }, payload,
  });
  let res = await post({ email: 'a@b.de', passwort: 'zehn-zeichen-ok', admin: true });
  assert.equal(res.statusCode, 400);
  assert.equal(res.json().code, 'invalid_request');
  res = await post({ email: 'a'.repeat(400), passwort: 'zehn-zeichen-ok' });
  assert.equal(res.json().code, 'invalid_request');
  res = await post({ email: 'a@b.de' });
  assert.equal(res.json().code, 'invalid_request');
});

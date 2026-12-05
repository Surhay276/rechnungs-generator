// Angemeldete, die die App-Adresse öffnen, landen direkt in der Übersicht (server/konto-seiten.js).
// Ohne gültige Sitzung geht es zur Anmeldung (Rechnungen nur noch mit Konto).
// Mit echter Sitzung gegen die Test-Datenbank. Läuft nur, wenn DB_HOST gesetzt ist und DB_NAME "test" enthält.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { buildApp } from '../app.js';
import { REPO_ROOT } from '../config.js';
import { createPool } from '../db/pool.js';
import { kontoPlugin } from '../auth/index.js';
import { kontoSeitenPlugin, SITZUNG_ZEILE, BRUECKE_ZEILE } from '../konto-seiten.js';
import { erstelleSitzung } from '../auth/sitzungen.js';
import { ulid, sha256 } from '../lib/ids.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)' : null);

let pool;
let app;
const nutzer = [];

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 4 });
  app = await buildApp({ logger: false, production: false, konto: false });
  await app.register(kontoPlugin, { pool, mailer: null, appOrigin: null, production: false, aufraeumen: false });
  await app.register(kontoSeitenPlugin, { kontoRoot: join(REPO_ROOT, 'konto'), webRoot: join(REPO_ROOT, 'web'), pool });
  await app.ready();
});
after(async () => {
  if (app) await app.close();
  if (!pool) return;
  if (nutzer.length) {
    await pool.query('DELETE FROM sessions WHERE user_id IN (?)', [nutzer]);
    await pool.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
  }
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

async function neueSitzung() {
  const userId = ulid();
  nutzer.push(userId);
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, `weiter-${userId.toLowerCase()}@example.test`, new Date(), 'x']);
  const token = await erstelleSitzung(pool, userId);
  return { userId, token, cookie: `sw_sitzung=${token}` };
}

const get = (url, headers = {}) => app.inject({ method: 'GET', url, headers });

dbTest('gültige Sitzung: / und /index.html leiten auf /konto/ um', async () => {
  const { cookie } = await neueSitzung();
  for (const url of ['/', '/index.html']) {
    for (const site of [undefined, 'none', 'cross-site']) {
      const res = await get(url, { cookie, ...(site ? { 'sec-fetch-site': site } : {}) });
      assert.equal(res.statusCode, 302, `${url} ${site}`);
      assert.equal(res.headers.location, '/konto/');
      assert.equal(res.headers['cache-control'], 'no-store');
      assert.match(String(res.headers.vary ?? ''), /cookie/i);
    }
  }
});

dbTest('mit Query keine Umleitung: der Editor bleibt erreichbar', async () => {
  const { cookie } = await neueSitzung();
  for (const url of ['/?neu=rechnung', '/?neu=angebot', '/?neu=serie', '/?rechnung=abc', '/?angebot=abc', '/?kunde=abc', '/?editor', '/index.html?editor']) {
    const res = await get(url, { cookie });
    assert.equal(res.statusCode, 200, url);
    assert.ok(res.body.includes(BRUECKE_ZEILE), url);
    assert.equal(res.body.split(SITZUNG_ZEILE).length - 1, 1, url);
  }
});

dbTest('Link innerhalb von Saldwell (Sec-Fetch-Site same-origin): keine Umleitung', async () => {
  const { cookie } = await neueSitzung();
  const res = await get('/', { cookie, 'sec-fetch-site': 'same-origin' });
  assert.equal(res.statusCode, 200);
  assert.ok(res.body.includes(SITZUNG_ZEILE));
});

dbTest('ohne, mit unbekannter oder abgelaufener Sitzung: Umleitung zur Anmeldung, Query als ?weiter=', async () => {
  const zurAnmeldung = (res, ort = '/konto/anmelden.html') => {
    assert.equal(res.statusCode, 302);
    assert.equal(res.headers.location, ort);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.match(String(res.headers.vary ?? ''), /cookie/i);
  };
  zurAnmeldung(await get('/'));
  zurAnmeldung(await get('/?neu=rechnung'), '/konto/anmelden.html?weiter=%2F%3Fneu%3Drechnung');

  const unbekannt = await get('/', { cookie: 'sw_sitzung=gibt-es-nicht-1234567890abcdef' });
  zurAnmeldung(unbekannt);
  assert.match(String(unbekannt.headers['set-cookie'] ?? ''), /^sw_sitzung=; /); // Cookie wird gelöscht

  const { token, cookie } = await neueSitzung();
  await pool.query('UPDATE sessions SET expires_at = ? WHERE id = ?', [new Date(Date.now() - 1000), sha256(token)]);
  zurAnmeldung(await get('/?rechnung=abc', { cookie }), '/konto/anmelden.html?weiter=%2F%3Frechnung%3Dabc');
});

dbTest('Konto-Seiten bleiben ohne Sitzung erreichbar', async () => {
  for (const url of ['/konto/anmelden.html', '/konto/registrieren.html', '/konto/bestaetigen.html', '/konto/passwort-vergessen.html']) {
    const res = await get(url);
    assert.equal(res.statusCode, 200, url);
  }
});

dbTest('Übersicht nur bei GET: HEAD mit Cookie liefert die App, ohne Cookie geht es zur Anmeldung', async () => {
  const { cookie } = await neueSitzung();
  const kopf = await app.inject({ method: 'HEAD', url: '/', headers: { cookie } });
  assert.equal(kopf.statusCode, 200);
  const gast = await app.inject({ method: 'HEAD', url: '/' });
  assert.equal(gast.statusCode, 302);
  const js = await get('/js/boot.js', { cookie });
  assert.equal(js.statusCode, 200);
});

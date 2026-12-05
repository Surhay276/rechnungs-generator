// Aufräumen unbestätigter Konten (server/auth/aufraeumen.js) und globale Registrierungsgrenze.
// Zeitgeber-Tests laufen ohne Datenbank (Attrappe), die übrigen nur mit eigener Test-DB:
//   DB_HOST=127.0.0.1 DB_USER=saldwell_dev DB_PASSWORD=... DB_NAME=saldwell_test_a4 npm run test:server
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as warte } from 'node:timers/promises';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { kontoPlugin } from '../auth/index.js';
import { unbestaetigteLoeschen } from '../auth/aufraeumen.js';
import { ulid, sha256 } from '../lib/ids.js';
import { createMemoryMailer } from '../mail/index.js';
import { archivAufraeumen } from './archiv-aufraeumen.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)' : null);

const ORIGIN = 'http://localhost:3124';
const TAG = 24 * 60 * 60 * 1000;
let pool;
const nutzerIds = new Set();
const emails = new Set();

before(() => { if (!SKIP) pool = createPool(env, { connectionLimit: 4 }); });
after(async () => {
  if (!pool) return;
  for (const email of emails) {
    const [u] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
    if (u[0]) nutzerIds.add(u[0].id);
  }
  for (const id of nutzerIds) {
    const [firmen] = await pool.query('SELECT id FROM companies WHERE owner_user_id = ?', [id]);
    await archivAufraeumen(pool, firmen.map((f) => f.id));
    await pool.query('DELETE FROM companies WHERE owner_user_id = ?', [id]);
    await pool.query('DELETE FROM users WHERE id = ?', [id]);
  }
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

/** Legt Nutzer mit Firma, Sitzung und Token direkt in der DB an. */
async function nutzer({ alterTage, bestaetigt = false }) {
  const id = ulid();
  const companyId = ulid();
  nutzerIds.add(id);
  const erstellt = new Date(Date.now() - alterTage * TAG);
  await pool.query(
    'INSERT INTO users (id, email, email_verified_at, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
    [id, `aufr-${randomBytes(6).toString('hex')}@test.example`, bestaetigt ? erstellt : null, 'x', erstellt],
  );
  await pool.query('INSERT INTO companies (id, owner_user_id, name) VALUES (?, ?, ?)', [companyId, id, 'Testfirma']);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, id]);
  await pool.query('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)',
    [sha256(randomBytes(16).toString('hex')), id, new Date(Date.now() + 30 * TAG)]);
  await pool.query("INSERT INTO email_tokens (token_hash, user_id, purpose, created_at, expires_at) VALUES (?, ?, 'verify', ?, ?)",
    [sha256(randomBytes(16).toString('hex')), id, erstellt, new Date(Date.now() + TAG)]);
  return { id, companyId };
}

async function anzahl(sql, werte) {
  const [z] = await pool.query(sql, werte);
  return Number(z[0].n);
}
const gibtNutzer = async (id) => (await anzahl('SELECT COUNT(*) AS n FROM users WHERE id = ?', [id])) === 1;
const gibtFirma = async (id) => (await anzahl('SELECT COUNT(*) AS n FROM companies WHERE id = ?', [id])) === 1;

dbTest('Alte unbestätigte Konten werden samt Firma, Sitzungen und Token gelöscht', async () => {
  const alt = await nutzer({ alterTage: 10 });
  const jung = await nutzer({ alterTage: 2 });
  const bestaetigt = await nutzer({ alterTage: 30, bestaetigt: true });
  const mitRechnung = await nutzer({ alterTage: 30 });
  await pool.query("INSERT INTO invoices (id, company_id, client_id, data) VALUES (?, ?, ?, '{}')",
    [ulid(), mitRechnung.companyId, `c-${randomBytes(4).toString('hex')}`]);
  const mitKunde = await nutzer({ alterTage: 30 });
  await pool.query("INSERT INTO customers (id, company_id, name, data) VALUES (?, ?, 'Kunde', '{}')",
    [ulid(), mitKunde.companyId]);

  const z = await unbestaetigteLoeschen(pool, { aelterAlsTage: 7 });
  assert.ok(z.nutzer >= 1 && z.firmen >= 1 && z.sitzungen >= 1 && z.tokens >= 1, JSON.stringify(z));

  assert.equal(await gibtNutzer(alt.id), false);
  assert.equal(await gibtFirma(alt.companyId), false);
  assert.equal(await anzahl('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', [alt.id]), 0);
  assert.equal(await anzahl('SELECT COUNT(*) AS n FROM email_tokens WHERE user_id = ?', [alt.id]), 0);
  assert.equal(await anzahl('SELECT COUNT(*) AS n FROM company_members WHERE user_id = ?', [alt.id]), 0);

  for (const bleibt of [jung, bestaetigt, mitRechnung, mitKunde]) {
    assert.equal(await gibtNutzer(bleibt.id), true);
    assert.equal(await gibtFirma(bleibt.companyId), true);
  }
  // Protokoll-Eintrag
  assert.ok(await anzahl("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'konto.unbestaetigt_geloescht'", []) >= 1);
});

dbTest('Firma mit weiterem Mitglied bleibt, ebenso ihr Eigentümer', async () => {
  const alt = await nutzer({ alterTage: 10 });
  const kollege = await nutzer({ alterTage: 1, bestaetigt: true });
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'member')", [alt.companyId, kollege.id]);
  await unbestaetigteLoeschen(pool, { aelterAlsTage: 7 });
  assert.equal(await gibtNutzer(alt.id), true);
  assert.equal(await gibtFirma(alt.companyId), true);
});

dbTest('Abgelaufene Sitzungen sowie alte benutzte oder abgelaufene Token werden gelöscht', async () => {
  const n = await nutzer({ alterTage: 1, bestaetigt: true });
  const abgelaufen = sha256(randomBytes(16).toString('hex'));
  await pool.query('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)', [abgelaufen, n.id, new Date(Date.now() - 1000)]);
  const benutztAlt = sha256(randomBytes(16).toString('hex'));
  const benutztJung = sha256(randomBytes(16).toString('hex'));
  const abgelaufenAlt = sha256(randomBytes(16).toString('hex'));
  const vor5 = new Date(Date.now() - 5 * TAG);
  await pool.query("INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at, used_at) VALUES (?, ?, 'reset', ?, ?)",
    [benutztAlt, n.id, new Date(Date.now() + TAG), vor5]);
  await pool.query("INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at, used_at) VALUES (?, ?, 'reset', ?, ?)",
    [benutztJung, n.id, new Date(Date.now() + TAG), new Date()]);
  await pool.query("INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, 'reset', ?)",
    [abgelaufenAlt, n.id, vor5]);

  await unbestaetigteLoeschen(pool, { aelterAlsTage: 7, tokenTage: 3 });
  assert.equal(await anzahl('SELECT COUNT(*) AS n FROM sessions WHERE id = ?', [abgelaufen]), 0);
  assert.equal(await anzahl('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', [n.id]), 1);
  assert.equal(await anzahl('SELECT COUNT(*) AS n FROM email_tokens WHERE token_hash IN (?)', [[benutztAlt, abgelaufenAlt]]), 0);
  assert.equal(await anzahl('SELECT COUNT(*) AS n FROM email_tokens WHERE token_hash = ?', [benutztJung]), 1);
  assert.equal(await gibtNutzer(n.id), true);
});

dbTest('Stapel: kleine Stapelgröße löscht trotzdem alle Kandidaten', async () => {
  const alte = [];
  for (let i = 0; i < 5; i += 1) alte.push(await nutzer({ alterTage: 20 }));
  const z = await unbestaetigteLoeschen(pool, { aelterAlsTage: 7, stapel: 2 });
  assert.ok(z.nutzer >= 5);
  for (const a of alte) assert.equal(await gibtNutzer(a.id), false);
});

dbTest('Globale Grenze für Registrierungen: 429 rate_limited', async (t) => {
  const app = await buildApp({ logger: false, konto: false });
  const hoch = { limit: 1000, fensterMs: 60_000 };
  await app.register(kontoPlugin, {
    pool, mailer: createMemoryMailer(), appOrigin: ORIGIN, aufraeumen: false,
    drossel: { registrieren: hoch, registrierenGesamt: { limit: 2, fensterMs: 60_000 } },
  });
  await app.ready();
  t.after(() => app.close());
  const reg = (ip) => {
    const email = `aufr-${randomBytes(6).toString('hex')}@test.example`;
    emails.add(email);
    return app.inject({
      method: 'POST', url: '/api/konto/registrieren', remoteAddress: ip,
      headers: { origin: ORIGIN }, payload: { email, passwort: 'sehr-geheimes-passwort', zustimmung: true, datenschutz: true },
    });
  };
  assert.equal((await reg('10.0.0.1')).statusCode, 201);
  assert.equal((await reg('10.0.0.2')).statusCode, 201);
  const r = await reg('10.0.0.3');
  assert.equal(r.statusCode, 429);
  assert.equal(r.json().code, 'rate_limited');
  await app.kontoMailsAbwarten();
});

dbTest('Drosselung je E-Mail: dieselbe Adresse von vielen IPs', async (t) => {
  const app = await buildApp({ logger: false, konto: false });
  await app.register(kontoPlugin, {
    pool, mailer: createMemoryMailer(), appOrigin: ORIGIN, aufraeumen: false,
    drossel: { registrieren: { limit: 2, fensterMs: 60_000 } },
  });
  await app.ready();
  t.after(() => app.close());
  const email = `aufr-${randomBytes(6).toString('hex')}@test.example`;
  emails.add(email);
  const reg = (ip) => app.inject({
    method: 'POST', url: '/api/konto/registrieren', remoteAddress: ip,
    headers: { origin: ORIGIN }, payload: { email, passwort: 'sehr-geheimes-passwort', zustimmung: true, datenschutz: true },
  });
  assert.equal((await reg('10.0.1.1')).statusCode, 201);
  // Zweiter Versuch: Konto existiert schon (409), zählt aber für die Drosselung
  assert.equal((await reg('10.0.1.2')).statusCode, 409);
  assert.equal((await reg('10.0.1.3')).statusCode, 429);
  await app.kontoMailsAbwarten();
});

// --- Zeitgeber im Plugin, ohne Datenbank (Attrappe zählt die Aufrufe) ---

function attrappe() {
  const aufrufe = [];
  const query = async (sql) => { aufrufe.push(sql); return sql.startsWith('SELECT') ? [[]] : [{ affectedRows: 0 }]; };
  const conn = { query, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {} };
  return { aufrufe, pool: { query, getConnection: async () => conn } };
}

test('Zeitgeber: läuft nach ersterLaufMs und stoppt bei app.close()', async () => {
  const { aufrufe, pool: p } = attrappe();
  const app = await buildApp({ logger: false, konto: false });
  await app.register(kontoPlugin, { pool: p, mailer: createMemoryMailer(), aufraeumen: { ersterLaufMs: 5, intervallMs: 20 } });
  await app.ready();
  await warte(80);
  assert.ok(aufrufe.some((s) => s.includes('FROM users')), 'Aufräumen ist gelaufen');
  assert.ok(aufrufe.some((s) => s.startsWith('DELETE FROM sessions WHERE expires_at')));
  await app.close();
  const danach = aufrufe.length;
  await warte(60);
  assert.equal(aufrufe.length, danach, 'nach close keine weiteren Läufe');
});

test('Zeitgeber: aufraeumen: false startet nichts, Standard wartet 60 s', async () => {
  const aus = attrappe();
  const app1 = await buildApp({ logger: false, konto: false });
  await app1.register(kontoPlugin, { pool: aus.pool, mailer: createMemoryMailer(), aufraeumen: false });
  await app1.ready();
  assert.equal(app1.hasDecorator('kontoAufraeumen'), false);

  const std = attrappe();
  const app2 = await buildApp({ logger: false, konto: false });
  await app2.register(kontoPlugin, { pool: std.pool, mailer: createMemoryMailer() });
  await app2.ready();
  await warte(30);
  await app1.close();
  await app2.close();
  assert.equal(aus.aufrufe.length, 0);
  assert.equal(std.aufrufe.filter((s) => s.includes('FROM users u')).length, 0, 'erster Lauf erst nach 60 s');
});

test('Zeitgeber: Fehler werden nur geloggt', async () => {
  const fehlerPool = { query: async () => { throw new Error('DB weg'); }, getConnection: async () => { throw new Error('DB weg'); } };
  const app = await buildApp({ logger: false, konto: false });
  await app.register(kontoPlugin, { pool: fehlerPool, mailer: createMemoryMailer(), aufraeumen: { ersterLaufMs: 60_000 } });
  await app.ready();
  assert.equal(await app.kontoAufraeumen(), null);
  await app.close();
});

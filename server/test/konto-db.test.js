// Konto gegen eine echte Datenbank (eigene Test-DB, z. B. saldwell_test_a1).
// Läuft nur, wenn DB_HOST gesetzt ist und DB_NAME "test" enthält.
// Beispiel: DB_HOST=127.0.0.1 DB_USER=saldwell_dev DB_PASSWORD=... DB_NAME=saldwell_test_a1 npm run test:server
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { kontoPlugin } from '../auth/index.js';
import { requireKonto } from '../auth/guard.js';
import { erstelleSitzung } from '../auth/sitzungen.js';
import { sha256 } from '../lib/ids.js';
import { createMemoryMailer } from '../mail/index.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)' : null);

const ORIGIN = 'http://localhost:3101';
const PW = 'sehr-geheimes-passwort';
let pool;
const emails = new Set();

before(() => { if (!SKIP) pool = createPool(env, { connectionLimit: 4 }); });
after(async () => {
  if (!pool) return;
  // Aufräumen: alle Testnutzer samt Firmen (audit_log bleibt: nur INSERT)
  for (const email of emails) {
    const [u] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
    if (!u[0]) continue;
    await pool.query('DELETE FROM companies WHERE owner_user_id = ?', [u[0].id]);
    await pool.query('DELETE FROM users WHERE id = ?', [u[0].id]);
  }
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

const neueEmail = () => {
  const e = `konto-${randomBytes(6).toString('hex')}@test.example`;
  emails.add(e);
  return e;
};

async function neueApp(t, { production = false, drossel, appOrigin = ORIGIN } = {}) {
  const mailer = createMemoryMailer();
  const app = await buildApp({ logger: false, production, konto: false });
  const hoch = { limit: 1000, fensterMs: 60_000 };
  await app.register(kontoPlugin, {
    pool, mailer, appOrigin, production,
    drossel: drossel ?? {
      anmelden: hoch, registrieren: hoch, passwortVergessen: hoch, bestaetigungErneut: hoch, bestaetigungAnfordern: hoch,
    },
  });
  app.get('/api/__geschuetzt', { preHandler: requireKonto }, async (request) => ({ firma: request.konto.company.id }));
  await app.ready();
  t.after(() => app.close());
  return { app, mailer, ...hilfen(app, appOrigin) };
}

function hilfen(app, origin) {
  const cookieAus = (res) => {
    const sc = res.headers['set-cookie'];
    const zeile = Array.isArray(sc) ? sc[0] : sc;
    return zeile ? zeile.split(';')[0] : null;
  };
  return {
    cookieAus,
    post: (url, payload, { cookie, headers = {} } = {}) => app.inject({
      method: 'POST', url, payload,
      headers: { origin, ...(cookie ? { cookie } : {}), ...headers },
    }),
    get: (url, cookie) => app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} }),
  };
}

const tokenAus = (mail) => /#token=([A-Za-z0-9_-]+)/.exec(mail.text)?.[1];

async function registriereUndBestaetige(h, email, extra = {}) {
  const r = await h.post('/api/konto/registrieren', { email, passwort: PW, zustimmung: true, datenschutz: true, ...extra });
  assert.equal(r.statusCode, 201);
  await h.app.kontoMailsAbwarten();
  const mail = h.mailer.outbox.findLast((m) => m.to === email);
  const b = await h.post('/api/konto/bestaetigen', { token: tokenAus(mail) });
  assert.equal(b.statusCode, 200);
  assert.deepEqual(b.json(), { ok: true, email, angemeldet: true });
  // Bestätigen meldet direkt an; die Helfer melden sich trotzdem noch einmal an (eigene Sitzung)
  const an = await h.post('/api/konto/anmelden', { email, passwort: PW });
  assert.equal(an.statusCode, 200);
  return { cookie: h.cookieAus(an), body: an.json() };
}

async function audit(userId) {
  const [z] = await pool.query('SELECT action, details FROM audit_log WHERE user_id = ? ORDER BY id', [userId]);
  return z;
}

dbTest('Registrieren, Mail im Postfach, Bestätigen, ich', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  const r = await h.post('/api/konto/registrieren', { email: `  ${email.toUpperCase()} `, passwort: PW, firma: 'Muster GmbH', locale: 'en', zustimmung: true, datenschutz: true, datenschutz: true });
  assert.equal(r.statusCode, 201);
  assert.deepEqual(r.json(), { ok: true });
  assert.equal(r.headers['set-cookie'], undefined); // Registrierung meldet nicht an
  await h.app.kontoMailsAbwarten();
  assert.equal(h.mailer.outbox.length, 1);
  const mail = h.mailer.outbox[0];
  assert.equal(mail.to, email);
  assert.match(mail.text, new RegExp(`${ORIGIN}/konto/bestaetigen\\.html#token=`));
  const token = tokenAus(mail);

  // In der DB: nur Hashes, Firma free, Mitglied owner
  const [[u]] = await pool.query('SELECT id, email, locale, password_hash, email_verified_at FROM users WHERE email = ?', [email]);
  assert.equal(u.locale, 'en');
  assert.match(u.password_hash, /^scrypt\$32768\$8\$1\$/);
  assert.equal(u.email_verified_at, null);
  const [[tok]] = await pool.query('SELECT token_hash, purpose, expires_at FROM email_tokens WHERE user_id = ?', [u.id]);
  assert.deepEqual(tok.token_hash, sha256(token));
  assert.equal(tok.purpose, 'verify');
  const stunden = (new Date(tok.expires_at) - Date.now()) / 3_600_000;
  assert.ok(stunden > 47.9 && stunden <= 48);
  const [[firma]] = await pool.query(
    'SELECT c.name, c.plan, m.role FROM companies c JOIN company_members m ON m.company_id = c.id WHERE m.user_id = ?', [u.id]);
  assert.deepEqual({ ...firma }, { name: 'Muster GmbH', plan: 'free', role: 'owner' });

  const b = await h.post('/api/konto/bestaetigen', { token });
  assert.equal(b.statusCode, 200);
  assert.deepEqual(b.json(), { ok: true, email, angemeldet: true });
  // Bestätigen meldet direkt an (Sitzung wie bei der Anmeldung, 30 Tage)
  const bc = h.cookieAus(b);
  assert.match(bc, /^sw_sitzung=/);
  assert.match(b.headers['set-cookie'], /HttpOnly; SameSite=Lax/);
  assert.match(b.headers['set-cookie'], /Max-Age=2592000/);
  const ichNachBestaetigung = await h.get('/api/konto/ich', bc);
  assert.equal(ichNachBestaetigung.statusCode, 200);
  assert.equal(ichNachBestaetigung.json().user.emailVerified, true);
  const [proto] = await pool.query("SELECT details FROM audit_log WHERE user_id = ? AND action = 'konto.angemeldet'", [u.id]);
  assert.equal(proto.length, 1);
  const an = await h.post('/api/konto/anmelden', { email, passwort: PW });
  assert.equal(an.statusCode, 200);
  const cookie = h.cookieAus(an);
  assert.match(cookie, /^sw_sitzung=/);
  assert.match(an.headers['set-cookie'], /HttpOnly; SameSite=Lax/);
  assert.doesNotMatch(an.headers['set-cookie'], /Secure/);
  assert.equal(an.json().user.emailVerified, true);

  const ich = await h.get('/api/konto/ich', cookie);
  assert.equal(ich.statusCode, 200);
  const body = ich.json();
  assert.deepEqual(body.user, { id: u.id, email, name: null, emailAusstehend: null, locale: 'en', emailVerified: true });
  assert.equal(body.company.name, 'Muster GmbH');
  assert.equal(body.company.plan, 'free');
  assert.equal(body.company.role, 'owner');
  assert.equal((await h.get('/api/__geschuetzt', cookie)).statusCode, 200);

  // Sitzung: nur Hash gespeichert, IP gehasht
  const [[s]] = await pool.query('SELECT id, ip_hash FROM sessions WHERE user_id = ? AND id = ?', [u.id, sha256(cookie.split('=')[1])]);
  assert.deepEqual(s.id, sha256(cookie.split('=')[1]));
  assert.deepEqual(s.ip_hash, sha256('127.0.0.1'));

  const eintraege = await audit(u.id);
  assert.deepEqual(eintraege.map((z) => z.action), ['konto.registriert', 'konto.bestaetigt', 'konto.angemeldet', 'konto.angemeldet']);
  // Zustimmung mit Zeitpunkt und Version protokolliert
  const details = typeof eintraege[0].details === 'string' ? JSON.parse(eintraege[0].details) : eintraege[0].details;
  assert.equal(details.locale, 'en');
  assert.equal(details.agb_akzeptiert.version, '2026-12-05');
  assert.ok(Math.abs(Date.parse(details.agb_akzeptiert.zeitpunkt) - Date.now()) < 60_000);
  assert.equal(details.avv_akzeptiert.version, '2026-12-05');
  assert.ok(Math.abs(Date.parse(details.avv_akzeptiert.zeitpunkt) - Date.now()) < 60_000);
  assert.equal(details.datenschutz_gelesen.version, '2026-12-05');
  assert.ok(Math.abs(Date.parse(details.datenschutz_gelesen.zeitpunkt) - Date.now()) < 60_000);
});

dbTest('Registrierung ohne Datenschutz-Haken: 400 privacy_required, kein Konto', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  for (const datenschutz of [undefined, false, 'true']) {
    const r = await h.post('/api/konto/registrieren', { email, passwort: PW, zustimmung: true, ...(datenschutz === undefined ? {} : { datenschutz }) });
    assert.equal(r.statusCode, 400);
    assert.equal(r.json().code, 'privacy_required');
  }
  await h.app.kontoMailsAbwarten();
  assert.equal(h.mailer.outbox.length, 0);
  const [z] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  assert.equal(z.length, 0);
});

dbTest('Registrierung ohne Zustimmung: 400 consent_required, kein Konto, keine Mail', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  for (const zustimmung of [undefined, false]) {
    const r = await h.post('/api/konto/registrieren', { email, passwort: PW, ...(zustimmung === undefined ? {} : { zustimmung }) });
    assert.equal(r.statusCode, 400);
    assert.equal(r.json().code, 'consent_required');
  }
  // Nur echtes true zählt (kein "true" als Text)
  assert.equal((await h.post('/api/konto/registrieren', { email, passwort: PW, zustimmung: 'true' })).statusCode, 400);
  await h.app.kontoMailsAbwarten();
  assert.equal(h.mailer.outbox.length, 0);
  const [z] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  assert.equal(z.length, 0);
});

dbTest('weiter: sicherer Pfad landet im Bestätigungslink, unsichere werden ignoriert', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  const ziel = '/konto/einrichtung.html?schritt=2#x';
  assert.equal((await h.post('/api/konto/registrieren', { email, passwort: PW, zustimmung: true, datenschutz: true, weiter: ziel })).statusCode, 201);
  await h.app.kontoMailsAbwarten();
  const text = h.mailer.outbox.at(-1).text;
  assert.ok(text.includes(`${ORIGIN}/konto/bestaetigen.html#token=`));
  const m = /#token=([A-Za-z0-9_-]+)&weiter=(\S+)/.exec(text);
  assert.ok(m, 'weiter hängt am Link');
  assert.equal(decodeURIComponent(m[2]), ziel);
  assert.equal((await h.post('/api/konto/bestaetigen', { token: m[1] })).statusCode, 200);

  for (const boese of ['//evil.example', 'https://evil.example', '/\\evil.example', 'konto/x', '/a b', '/x\ny']) {
    const e = neueEmail();
    const r = await h.post('/api/konto/registrieren', { email: e, passwort: PW, zustimmung: true, datenschutz: true, weiter: boese });
    assert.equal(r.statusCode, 201, boese);
    await h.app.kontoMailsAbwarten();
    const mail = h.mailer.outbox.findLast((x) => x.to === e);
    assert.doesNotMatch(mail.text, /weiter=/, boese);
  }
  // Zu lang: Schema lehnt ab
  const lang = await h.post('/api/konto/registrieren', { email: neueEmail(), passwort: PW, zustimmung: true, datenschutz: true, weiter: `/${'a'.repeat(300)}` });
  assert.equal(lang.statusCode, 400);
  assert.equal(lang.json().code, 'invalid_request');
});

dbTest('Firmenname ohne Angabe: Teil vor dem @', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  const { body } = await registriereUndBestaetige(h, email);
  assert.equal(body.company.name, email.split('@')[0]);
});

dbTest('Vorhandene E-Mail: 409 email_taken, kein zweites Konto, Hinweis-Mail an den Inhaber', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  await registriereUndBestaetige(h, email);
  await h.app.kontoMailsAbwarten();
  const vorher = h.mailer.outbox.length;
  const r = await h.post('/api/konto/registrieren', { email: ` ${email.toUpperCase()}`, passwort: 'anderes-passwort-1', zustimmung: true, datenschutz: true });
  assert.equal(r.statusCode, 409);
  assert.equal(r.json().code, 'email_taken');
  assert.equal(r.json().error, 'Mit dieser E-Mail gibt es schon ein Konto.');
  assert.equal(r.headers['set-cookie'], undefined);
  await h.app.kontoMailsAbwarten();
  assert.equal(h.mailer.outbox.length, vorher + 1);
  const hinweis = h.mailer.outbox.at(-1);
  assert.equal(hinweis.to, email);
  assert.match(hinweis.text, /\/konto\/anmelden\.html\?email=/);
  assert.doesNotMatch(hinweis.text, /passwort-vergessen\.html/);
  const [n] = await pool.query('SELECT COUNT(*) AS n FROM users WHERE email = ?', [email]);
  assert.equal(Number(n[0].n), 1);
  // Noch unbestätigtes Konto: 409 email_pending, neuer Bestätigungslink statt „melde dich an“
  const offen = neueEmail();
  assert.equal((await h.post('/api/konto/registrieren', { email: offen, passwort: PW, zustimmung: true, datenschutz: true })).statusCode, 201);
  await h.app.kontoMailsAbwarten();
  const ersterLink = tokenAus(h.mailer.outbox.at(-1));
  const nochmal = await h.post('/api/konto/registrieren', { email: offen, passwort: 'anderes-passwort-1', zustimmung: true, datenschutz: true });
  assert.equal(nochmal.statusCode, 409);
  assert.equal(nochmal.json().code, 'email_pending');
  await h.app.kontoMailsAbwarten();
  const neu = h.mailer.outbox.at(-1);
  assert.equal(neu.to, offen);
  assert.match(neu.text, /\/konto\/bestaetigen\.html#token=/);
  const [n2] = await pool.query('SELECT COUNT(*) AS n FROM users WHERE email = ?', [offen]);
  assert.equal(Number(n2[0].n), 1);
  // Beide Links bestätigen, das erste Passwort gilt
  assert.equal((await h.post('/api/konto/bestaetigen', { token: ersterLink })).statusCode, 200);
  assert.equal((await h.post('/api/konto/bestaetigen', { token: tokenAus(neu) })).statusCode, 200);
  assert.equal((await h.post('/api/konto/anmelden', { email: offen, passwort: PW })).statusCode, 200);
  // Das alte Passwort gilt weiter
  assert.equal((await h.post('/api/konto/anmelden', { email, passwort: PW })).statusCode, 200);
});

dbTest('Drosselung zählt auch bei vorhandener E-Mail (vor der Existenzprüfung)', async (t) => {
  const h = await neueApp(t, { drossel: { registrieren: { limit: 2, fensterMs: 60_000 } } });
  const email = neueEmail();
  assert.equal((await h.post('/api/konto/registrieren', { email, passwort: PW, zustimmung: true, datenschutz: true })).statusCode, 201);
  assert.equal((await h.post('/api/konto/registrieren', { email, passwort: PW, zustimmung: true, datenschutz: true })).statusCode, 409);
  assert.equal((await h.post('/api/konto/registrieren', { email, passwort: PW, zustimmung: true, datenschutz: true })).statusCode, 429);
  await h.app.kontoMailsAbwarten();
});

dbTest('Registrierung: ungültige E-Mail und schwaches Passwort', async (t) => {
  const h = await neueApp(t);
  let r = await h.post('/api/konto/registrieren', { email: 'keine-mail', passwort: PW, zustimmung: true, datenschutz: true });
  assert.equal(r.statusCode, 400);
  assert.equal(r.json().code, 'invalid_email');
  r = await h.post('/api/konto/registrieren', { email: neueEmail(), passwort: 'kurz', zustimmung: true, datenschutz: true });
  assert.equal(r.json().code, 'weak_password');
  r = await h.post('/api/konto/registrieren', { email: neueEmail(), passwort: 'x'.repeat(201), zustimmung: true, datenschutz: true });
  assert.equal(r.json().code, 'weak_password');
});

dbTest('Mailfehler: gleiche Antwort, Registrierung bleibt bestehen', async (t) => {
  const app = await buildApp({ logger: false, konto: false });
  const mailer = { async send() { throw new Error('SMTP kaputt'); } };
  await app.register(kontoPlugin, { pool, mailer, appOrigin: ORIGIN });
  await app.ready();
  t.after(() => app.close());
  const email = neueEmail();
  const r = await app.inject({ method: 'POST', url: '/api/konto/registrieren', headers: { origin: ORIGIN }, payload: { email, passwort: PW, zustimmung: true, datenschutz: true } });
  assert.equal(r.statusCode, 201);
  await app.kontoMailsAbwarten();
  const [z] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  assert.equal(z.length, 1);
});

dbTest('Anmelden: falsch und richtig, Abmelden', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  const { body } = await registriereUndBestaetige(h, email);

  const falsch = await h.post('/api/konto/anmelden', { email, passwort: 'falsches-passwort' });
  assert.equal(falsch.statusCode, 401);
  assert.equal(falsch.json().code, 'login_failed');
  // Unbekannte E-Mail: klarer Hinweis „kein Konto“ (Surhay 05.12.)
  const unbekannt = await h.post('/api/konto/anmelden', { email: neueEmail(), passwort: PW });
  assert.equal(unbekannt.statusCode, 404);
  assert.equal(unbekannt.json().code, 'no_account');

  const ok = await h.post('/api/konto/anmelden', { email: email.toUpperCase(), passwort: PW, });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json().user.id, body.user.id);
  const cookie = h.cookieAus(ok);
  assert.equal((await h.get('/api/konto/ich', cookie)).statusCode, 200);

  const ab = await h.post('/api/konto/abmelden', {}, { cookie });
  assert.equal(ab.statusCode, 200);
  assert.match(ab.headers['set-cookie'], /Max-Age=0/);
  const ich = await h.get('/api/konto/ich', cookie);
  assert.equal(ich.statusCode, 401);
  assert.equal(ich.json().code, 'auth_required');

  const aktionen = (await audit(body.user.id)).map((z) => z.action);
  assert.ok(aktionen.includes('konto.angemeldet'));
  assert.ok(aktionen.includes('konto.abgemeldet'));
  for (const z of await audit(body.user.id)) assert.doesNotMatch(JSON.stringify(z.details ?? {}), /passwort|token/i);
});

dbTest('Unbestätigt: anmelden gibt 403 email_unverified ohne Sitzung, falsches Passwort bleibt login_failed', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  await h.post('/api/konto/registrieren', { email, passwort: PW, zustimmung: true, datenschutz: true });
  await h.app.kontoMailsAbwarten();
  const an = await h.post('/api/konto/anmelden', { email, passwort: PW });
  assert.equal(an.statusCode, 403);
  assert.equal(an.json().code, 'email_unverified');
  assert.match(an.json().error, /Bestätige zuerst deine E-Mail/);
  assert.equal(an.headers['set-cookie'], undefined);
  const [u] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  const [s] = await pool.query('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', [u[0].id]);
  assert.equal(Number(s[0].n), 0);
  assert.ok(!(await audit(u[0].id)).some((z) => z.action === 'konto.angemeldet'));
  // Falsches Passwort verrät nichts über den Bestätigungsstand
  const falsch = await h.post('/api/konto/anmelden', { email, passwort: 'falsches-passwort-123' });
  assert.equal(falsch.statusCode, 401);
  assert.equal(falsch.json().code, 'login_failed');
  // Nach der Bestätigung geht es
  await h.app.kontoMailsAbwarten();
  const token = tokenAus(h.mailer.outbox.findLast((m) => m.to === email));
  assert.equal((await h.post('/api/konto/bestaetigen', { token })).statusCode, 200);
  const danach = await h.post('/api/konto/anmelden', { email, passwort: PW });
  assert.equal(danach.statusCode, 200);
  assert.equal(danach.json().user.emailVerified, true);
});

dbTest('Alte Sitzung eines unbestätigten Kontos: requireKonto 403, Bestätigung erneut senden geht', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  await h.post('/api/konto/registrieren', { email, passwort: PW, zustimmung: true, datenschutz: true });
  await h.app.kontoMailsAbwarten();
  const alterToken = tokenAus(h.mailer.outbox.at(-1));
  // Sitzung von vor der Bestätigungspflicht (heute legt anmelden keine mehr an)
  const [u] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  const cookie = `sw_sitzung=${await erstelleSitzung(pool, u[0].id)}`;
  const ich = await h.get('/api/konto/ich', cookie);
  assert.equal(ich.statusCode, 200);
  assert.equal(ich.json().user.emailVerified, false);
  const g = await h.get('/api/__geschuetzt', cookie);
  assert.equal(g.statusCode, 403);
  assert.equal(g.json().code, 'email_unverified');

  const erneut = await h.post('/api/konto/bestaetigung-erneut', {}, { cookie });
  assert.equal(erneut.statusCode, 200);
  await h.app.kontoMailsAbwarten();
  const neuerToken = tokenAus(h.mailer.outbox.at(-1));
  assert.notEqual(neuerToken, alterToken);
  // Auch der Link aus der ersten Mail bestätigt noch (langsame Mail, dann „erneut senden“)
  assert.equal((await h.post('/api/konto/bestaetigen', { token: alterToken })).statusCode, 200);
  // Danach: neuer Link führt ebenfalls zur Anmeldung statt zu einem Fehler
  assert.equal((await h.post('/api/konto/bestaetigen', { token: neuerToken })).statusCode, 200);
  assert.equal((await h.get('/api/__geschuetzt', cookie)).statusCode, 200);
  // ohne Anmeldung: 401
  assert.equal((await h.post('/api/konto/bestaetigung-erneut', {})).statusCode, 401);
});

dbTest('bestaetigung-anfordern: immer 200, Mail nur für unbestätigte Konten, weiter am Link, alter Link bleibt gültig', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  await h.post('/api/konto/registrieren', { email, passwort: PW, zustimmung: true, datenschutz: true });
  await h.app.kontoMailsAbwarten();
  const alterToken = tokenAus(h.mailer.outbox.at(-1));
  const vorher = h.mailer.outbox.length;

  // Unbekannte und ungültige Adresse: 200, keine Mail
  for (const e of [neueEmail(), 'kein-mail']) {
    const r = await h.post('/api/konto/bestaetigung-anfordern', { email: e });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.json(), { ok: true });
  }
  await h.app.kontoMailsAbwarten();
  assert.equal(h.mailer.outbox.length, vorher);

  // Unbestätigt: neue Mail (auch mit anderer Schreibweise), sicheres weiter hängt am Link
  const r = await h.post('/api/konto/bestaetigung-anfordern', { email: ` ${email.toUpperCase()} `, weiter: '/konto/einrichtung.html' });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.json(), { ok: true });
  await h.app.kontoMailsAbwarten();
  assert.equal(h.mailer.outbox.length, vorher + 1);
  const mail = h.mailer.outbox.at(-1);
  assert.equal(mail.to, email);
  assert.match(mail.text, new RegExp(`${ORIGIN}/konto/bestaetigen\\.html#token=[A-Za-z0-9_-]+&weiter=%2Fkonto%2Feinrichtung\\.html`));
  const neuerToken = tokenAus(mail);
  // Unsicheres weiter wird still ignoriert
  await h.post('/api/konto/bestaetigung-anfordern', { email, weiter: '//boese.example' });
  await h.app.kontoMailsAbwarten();
  assert.doesNotMatch(h.mailer.outbox.at(-1).text, /weiter=/);
  const letzterToken = tokenAus(h.mailer.outbox.at(-1));
  assert.equal((await h.post('/api/konto/bestaetigen', { token: letzterToken })).statusCode, 200);
  // Ältere Links: kein Fehler, das Konto ist ja bestätigt
  for (const tk of [alterToken, neuerToken]) {
    const b = await h.post('/api/konto/bestaetigen', { token: tk });
    assert.equal(b.statusCode, 200);
    assert.equal(b.json().email, email);
  }

  // Bestätigt: 200, keine Mail mehr
  const anzahl = h.mailer.outbox.length;
  assert.equal((await h.post('/api/konto/bestaetigung-anfordern', { email })).statusCode, 200);
  await h.app.kontoMailsAbwarten();
  assert.equal(h.mailer.outbox.length, anzahl);

  // Zusatzfelder werden abgelehnt
  const zusatz = await h.post('/api/konto/bestaetigung-anfordern', { email, passwort: PW });
  assert.equal(zusatz.statusCode, 400);
  assert.equal(zusatz.json().code, 'invalid_request');
});

dbTest('bestaetigung-anfordern: gelöschtes Konto bekommt keine Mail, Drossel pro E-Mail und pro IP', async (t) => {
  const h = await neueApp(t, {
    drossel: { registrieren: { limit: 1000, fensterMs: 60_000 }, bestaetigungAnfordern: { limit: 3, fensterMs: 60_000 } },
  });
  const email = neueEmail();
  await h.post('/api/konto/registrieren', { email, passwort: PW, zustimmung: true, datenschutz: true });
  await h.app.kontoMailsAbwarten();
  const [u] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  await pool.query('UPDATE users SET deleted_at = ? WHERE id = ?', [new Date(), u[0].id]);
  const vorher = h.mailer.outbox.length;
  for (let i = 0; i < 3; i += 1) {
    assert.equal((await h.post('/api/konto/bestaetigung-anfordern', { email })).statusCode, 200);
  }
  await h.app.kontoMailsAbwarten();
  assert.equal(h.mailer.outbox.length, vorher);
  const zuViel = await h.post('/api/konto/bestaetigung-anfordern', { email });
  assert.equal(zuViel.statusCode, 429);
  assert.equal(zuViel.json().code, 'rate_limited');
  // gleiche IP, andere Adresse: IP-Grenze ist auch erreicht
  assert.equal((await h.post('/api/konto/bestaetigung-anfordern', { email: neueEmail() })).statusCode, 429);
});

dbTest('Token doppelt benutzt: weiter ok (schon bestätigt), unbekannt und abgelaufen: invalid_token', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  await h.post('/api/konto/registrieren', { email, passwort: PW, zustimmung: true, datenschutz: true });
  await h.app.kontoMailsAbwarten();
  const token = tokenAus(h.mailer.outbox.at(-1));
  assert.equal((await h.post('/api/konto/bestaetigen', { token })).statusCode, 200);
  // Zweiter Klick (oder Vorschau des Mailprogramms): kein Fehler, das Konto bleibt bestätigt
  const zweit = await h.post('/api/konto/bestaetigen', { token });
  assert.equal(zweit.statusCode, 200);
  // Zweiter Klick: keine zweite Sitzung, sondern Hinweis „schon bestätigt“ (Weg zur Anmeldung)
  assert.deepEqual(zweit.json(), { ok: true, email, schonBestaetigt: true });
  assert.equal(zweit.headers['set-cookie'], undefined);
  assert.equal((await h.post('/api/konto/bestaetigen', { token: 'gibt-es-nicht' })).json().code, 'invalid_token');
  // Richtige Länge, aber unbekannt: ebenfalls invalid_token
  assert.equal((await h.post('/api/konto/bestaetigen', { token: 'a'.repeat(43) })).json().code, 'invalid_token');

  await h.post('/api/konto/passwort-vergessen', { email });
  await h.app.kontoMailsAbwarten();
  const reset = tokenAus(h.mailer.outbox.at(-1));
  await pool.query('UPDATE email_tokens SET expires_at = ? WHERE token_hash = ?', [new Date(Date.now() - 1000), sha256(reset)]);
  const abgelaufen = await h.post('/api/konto/passwort-neu', { token: reset, passwort: 'neues-passwort-123' });
  assert.equal(abgelaufen.statusCode, 400);
  assert.equal(abgelaufen.json().code, 'invalid_token');
  // Reset-Token taugt nicht zur Bestätigung (Zweck geprüft)
  assert.equal((await h.post('/api/konto/bestaetigen', { token: reset })).json().code, 'invalid_token');
});

dbTest('Passwort-Reset: alte Sitzungen ungültig, neues Passwort gilt, ältere Reset-Token entwertet', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  const { cookie: alt, body } = await registriereUndBestaetige(h, email);
  const zweite = h.cookieAus(await h.post('/api/konto/anmelden', { email, passwort: PW }));
  assert.equal((await h.get('/api/konto/ich', alt)).statusCode, 200);

  const vorher = h.mailer.outbox.length;
  const unbekannt = await h.post('/api/konto/passwort-vergessen', { email: neueEmail() });
  assert.equal(unbekannt.statusCode, 200);
  assert.deepEqual(unbekannt.json(), { ok: true });
  await h.app.kontoMailsAbwarten();
  assert.equal(h.mailer.outbox.length, vorher); // keine Mail an unbekannte Adressen

  await h.post('/api/konto/passwort-vergessen', { email });
  await h.app.kontoMailsAbwarten();
  const ersterReset = tokenAus(h.mailer.outbox.at(-1));
  const r = await h.post('/api/konto/passwort-vergessen', { email: ` ${email.toUpperCase()}` });
  assert.deepEqual(r.json(), { ok: true });
  await h.app.kontoMailsAbwarten();
  const mail = h.mailer.outbox.at(-1);
  assert.match(mail.text, new RegExp(`${ORIGIN}/konto/passwort-neu\\.html#token=`));
  const reset = tokenAus(mail);
  assert.notEqual(reset, ersterReset);
  const [[tok]] = await pool.query('SELECT expires_at FROM email_tokens WHERE token_hash = ?', [sha256(reset)]);
  const minuten = (new Date(tok.expires_at) - Date.now()) / 60_000;
  assert.ok(minuten > 59 && minuten <= 60);

  assert.equal((await h.post('/api/konto/passwort-neu', { token: ersterReset, passwort: 'neues-passwort-123' })).json().code, 'invalid_token');
  assert.equal((await h.post('/api/konto/passwort-neu', { token: reset, passwort: 'kurz' })).json().code, 'weak_password');

  const neu = await h.post('/api/konto/passwort-neu', { token: reset, passwort: 'neues-passwort-123' });
  assert.equal(neu.statusCode, 200);
  assert.equal(neu.json().user.id, body.user.id);
  // Hinweis-Mail wie nach dem Ändern in den Einstellungen
  await h.app.kontoMailsAbwarten();
  const info = h.mailer.outbox.at(-1);
  assert.equal(info.to, email);
  assert.equal(info.subject, 'Dein Passwort wurde geändert');
  assert.match(info.text, new RegExp(`${ORIGIN}/konto/passwort-vergessen\\.html`));
  const neuCookie = h.cookieAus(neu);
  assert.equal((await h.get('/api/konto/ich', alt)).statusCode, 401);
  assert.equal((await h.get('/api/konto/ich', zweite)).statusCode, 401);
  assert.equal((await h.get('/api/konto/ich', neuCookie)).statusCode, 200);
  assert.equal((await h.post('/api/konto/anmelden', { email, passwort: PW })).statusCode, 401);
  assert.equal((await h.post('/api/konto/anmelden', { email, passwort: 'neues-passwort-123' })).statusCode, 200);
  assert.equal((await h.post('/api/konto/passwort-neu', { token: reset, passwort: 'noch-ein-passwort' })).json().code, 'invalid_token');

  const aktionen = (await audit(body.user.id)).map((z) => z.action);
  assert.ok(aktionen.includes('konto.passwort_vergessen'));
  assert.ok(aktionen.includes('konto.passwort_neu'));
});

dbTest('Anmelden mit unbekannter E-Mail: no_account, gedrosselt (5 je Stunde)', async (t) => {
  const h = await neueApp(t, { drossel: { anmelden: { limit: 1000, fensterMs: 60_000 } } });
  for (let i = 0; i < 5; i++) {
    const r = await h.post('/api/konto/anmelden', { email: neueEmail(), passwort: PW });
    assert.equal(r.statusCode, 404);
  }
  const zuViel = await h.post('/api/konto/anmelden', { email: neueEmail(), passwort: PW });
  assert.equal(zuViel.statusCode, 429);
  // Bestehende Konten melden sich weiter normal an (Drossel zählt nur unbekannte Adressen)
  const email = neueEmail();
  await registriereUndBestaetige(h, email);
  assert.equal((await h.post('/api/konto/anmelden', { email, passwort: PW })).statusCode, 200);
});

dbTest('Gelöschte Nutzer können sich nicht anmelden, Sitzung endet', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  const { cookie, body } = await registriereUndBestaetige(h, email);
  await pool.query('UPDATE users SET deleted_at = ? WHERE id = ?', [new Date(), body.user.id]);
  const r = await h.post('/api/konto/anmelden', { email, passwort: PW });
  assert.equal(r.statusCode, 404);
  assert.equal(r.json().code, 'no_account');
  const ich = await h.get('/api/konto/ich', cookie);
  assert.equal(ich.statusCode, 401);
  assert.match(ich.headers['set-cookie'], /Max-Age=0/);
});

dbTest('Sitzung: abgelaufen löscht Cookie, last_seen höchstens alle 10 Minuten', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  const { cookie } = await registriereUndBestaetige(h, email);
  const id = sha256(cookie.split('=')[1]);

  // frisch: kein Schreiben, kein neues Cookie
  const frisch = await h.get('/api/konto/ich', cookie);
  assert.equal(frisch.headers['set-cookie'], undefined);

  // vor 11 Minuten zuletzt gesehen: Ablauf wird verschoben, Cookie erneuert
  const alt = new Date(Date.now() - 11 * 60_000);
  await pool.query('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?', [alt, new Date(Date.now() + 86_400_000), id]);
  const erneuert = await h.get('/api/konto/ich', cookie);
  assert.equal(erneuert.statusCode, 200);
  assert.match(erneuert.headers['set-cookie'], /Max-Age=2592000/);
  const [[s]] = await pool.query('SELECT last_seen_at, expires_at FROM sessions WHERE id = ?', [id]);
  assert.ok(new Date(s.last_seen_at) > alt);
  assert.ok((new Date(s.expires_at) - Date.now()) / 86_400_000 > 29.9);

  await pool.query('UPDATE sessions SET expires_at = ? WHERE id = ?', [new Date(Date.now() - 1000), id]);
  const weg = await h.get('/api/konto/ich', cookie);
  assert.equal(weg.statusCode, 401);
  assert.match(weg.headers['set-cookie'], /^sw_sitzung=; Path=\/; Max-Age=0/);
  const [rest] = await pool.query('SELECT id FROM sessions WHERE id = ?', [id]);
  assert.equal(rest.length, 0);
});

dbTest('CSRF: Konto-Routen ohne oder mit falschem Origin 403', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  const ohne = await h.app.inject({ method: 'POST', url: '/api/konto/anmelden', payload: { email, passwort: PW, zustimmung: true, datenschutz: true } });
  assert.equal(ohne.statusCode, 403);
  assert.equal(ohne.json().code, 'csrf');
  const falsch = await h.post('/api/konto/registrieren', { email, passwort: PW, zustimmung: true, datenschutz: true }, { headers: { origin: 'https://angreifer.example' } });
  assert.equal(falsch.statusCode, 403);
  assert.equal(falsch.json().code, 'csrf');
  const [z] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  assert.equal(z.length, 0);
});

dbTest('Drosselung: 429 rate_limited', async (t) => {
  const klein = { limit: 2, fensterMs: 60_000 };
  const h = await neueApp(t, { drossel: { anmelden: klein, passwortVergessen: klein, registrieren: klein } });
  const email = neueEmail();
  for (let i = 0; i < 2; i++) assert.equal((await h.post('/api/konto/anmelden', { email, passwort: 'falsch-falsch' })).statusCode, 404);
  const r = await h.post('/api/konto/anmelden', { email, passwort: 'falsch-falsch' });
  assert.equal(r.statusCode, 429);
  assert.equal(r.json().code, 'rate_limited');
  for (let i = 0; i < 2; i++) await h.post('/api/konto/passwort-vergessen', { email });
  assert.equal((await h.post('/api/konto/passwort-vergessen', { email })).statusCode, 429);
  for (let i = 0; i < 2; i++) await h.post('/api/konto/registrieren', { email: neueEmail(), passwort: PW, zustimmung: true, datenschutz: true });
  assert.equal((await h.post('/api/konto/registrieren', { email: neueEmail(), passwort: PW, zustimmung: true, datenschutz: true })).statusCode, 429);
  await h.app.kontoMailsAbwarten();
});

dbTest('Production: Cookie __Host- mit Secure, User-Agent gekürzt', async (t) => {
  const origin = 'https://test.saldwell.com';
  const h = await neueApp(t, { production: true, appOrigin: origin });
  const email = neueEmail();
  await h.post('/api/konto/registrieren', { email, passwort: PW, zustimmung: true, datenschutz: true });
  await h.app.kontoMailsAbwarten();
  assert.match(h.mailer.outbox.at(-1).text, /https:\/\/test\.saldwell\.com\/konto\/bestaetigen\.html#token=/);
  const b = await h.post('/api/konto/bestaetigen', { token: tokenAus(h.mailer.outbox.at(-1)) });
  assert.equal(b.statusCode, 200);
  // Bestätigen meldet an: gleiches Cookie wie bei der Anmeldung
  assert.match(b.headers['set-cookie'], /^__Host-sw_sitzung=[A-Za-z0-9_-]+; Path=\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax$/);
  const an = await h.post('/api/konto/anmelden', { email, passwort: PW }, { headers: { 'user-agent': 'U'.repeat(400) } });
  assert.equal(an.statusCode, 200);
  const sc = an.headers['set-cookie'];
  assert.match(sc, /^__Host-sw_sitzung=[A-Za-z0-9_-]+; Path=\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax$/);
  assert.doesNotMatch(sc, /Domain=/);
  const cookie = h.cookieAus(an);
  assert.equal((await h.get('/api/konto/ich', cookie)).statusCode, 200);
  // Cookie ohne Präfix wird in production nicht gelesen
  assert.equal((await h.get('/api/konto/ich', cookie.replace('__Host-', ''))).statusCode, 401);
  const [[s]] = await pool.query('SELECT user_agent FROM sessions WHERE id = ?', [sha256(cookie.split('=')[1])]);
  assert.equal(s.user_agent.length, 255);
});

dbTest('Sehr häufige Passwörter lehnt die Registrierung ab (common_password)', async (t) => {
  const h = await neueApp(t);
  for (const passwort of ['Passwort2026!', '1234567890', 'deutschland']) {
    const r = await h.post('/api/konto/registrieren', { email: neueEmail(), passwort, zustimmung: true, datenschutz: true });
    assert.equal(r.statusCode, 400, passwort);
    assert.equal(r.json().code, 'common_password');
  }
});

dbTest('Passwort-neu: Token-Form geprüft (ohne Hashen), gedrosselt pro IP', async (t) => {
  const h = await neueApp(t, {
    drossel: { anmelden: { limit: 1000, fensterMs: 60_000 }, registrieren: { limit: 1000, fensterMs: 60_000 },
      passwortNeu: { limit: 3, fensterMs: 60_000 } },
  });
  for (const token of ['kurz', 'x'.repeat(42), `${'a'.repeat(42)}!`]) {
    const r = await h.post('/api/konto/passwort-neu', { token, passwort: 'neues-passwort-123' });
    assert.equal(r.json().code, 'invalid_token');
  }
  const zuViel = await h.post('/api/konto/passwort-neu', { token: 'a'.repeat(43), passwort: 'neues-passwort-123' });
  assert.equal(zuViel.statusCode, 429);
  assert.equal(zuViel.json().code, 'rate_limited');
});

dbTest('Registrieren mit Website-Merkern: plan und von gehen in den Bestätigungslink, Unbekanntes nicht', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  const r = await h.post('/api/konto/registrieren', {
    email, passwort: PW, zustimmung: true, datenschutz: true, plan: 'pro', von: 'umzug', weiter: '/konto/kunden.html',
  });
  assert.equal(r.statusCode, 201);
  await h.app.kontoMailsAbwarten();
  assert.match(h.mailer.outbox.at(-1).text,
    /\/konto\/bestaetigen\.html#token=[A-Za-z0-9_-]+&weiter=%2Fkonto%2Fkunden\.html&plan=pro&von=umzug/);
  // Löschhinweis in der Bestätigungsmail
  assert.match(h.mailer.outbox.at(-1).text, /Ohne Bestätigung löschen wir das Konto nach 7 Tagen\./);
  const email2 = neueEmail();
  await h.post('/api/konto/registrieren', { email: email2, passwort: PW, zustimmung: true, datenschutz: true, plan: 'gold', von: '<x>' });
  await h.app.kontoMailsAbwarten();
  const text = h.mailer.outbox.at(-1).text;
  assert.doesNotMatch(text, /plan=|von=/);
});

dbTest('AVV: Registrierung schließt ihn ab, Altkonten per POST /api/konto/avv (einmalig, CSRF, nur Inhaber)', async (t) => {
  const h = await neueApp(t);
  const email = neueEmail();
  const { cookie } = await registriereUndBestaetige(h, email);
  const stand = (await h.get('/api/konto/avv', cookie)).json();
  assert.equal(stand.inhaber, true);
  assert.equal(stand.avv.version, '2026-12-05');
  assert.ok(Math.abs(Date.parse(stand.avv.zeitpunkt) - Date.now()) < 60_000);

  // Altkonto nachstellen: Registrierung ohne avv_akzeptiert
  const [[u]] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  await pool.query("UPDATE audit_log SET details = JSON_REMOVE(details, '$.avv_akzeptiert') WHERE user_id = ?", [u.id]);
  assert.deepEqual((await h.get('/api/konto/avv', cookie)).json(), { inhaber: true, avv: null });

  const ohneOrigin = await h.app.inject({ method: 'POST', url: '/api/konto/avv', headers: { cookie } });
  assert.equal(ohneOrigin.statusCode, 403);
  assert.equal(ohneOrigin.json().code, 'csrf');
  const r = await h.post('/api/konto/avv', undefined, { cookie });
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().avv.version, '2026-12-05');
  assert.deepEqual((await h.post('/api/konto/avv', undefined, { cookie })).json(), r.json());
  assert.deepEqual((await h.get('/api/konto/avv', cookie)).json(), r.json());
  const [n] = await pool.query("SELECT COUNT(*) AS n FROM audit_log WHERE user_id = ? AND action = 'konto.avv_akzeptiert'", [u.id]);
  assert.equal(Number(n[0].n), 1);

  // Ohne eigene Firma (nur Mitglied): kein AVV nötig
  await pool.query("UPDATE company_members SET role = 'member' WHERE user_id = ?", [u.id]);
  assert.equal((await h.get('/api/konto/avv', cookie)).json().inhaber, false);
  const fremd = await h.post('/api/konto/avv', undefined, { cookie });
  assert.equal(fremd.statusCode, 403);
  assert.equal(fremd.json().code, 'owner_only');
  assert.equal((await h.app.inject({ method: 'GET', url: '/api/konto/avv' })).statusCode, 401);
});

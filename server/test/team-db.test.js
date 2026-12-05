// Team und Einladungen (Phase G, Teil 2) gegen eine echte MySQL/MariaDB.
// Läuft nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
// Ganzer Ablauf mit echtem Konto-Plugin (Cookies, CSRF): einladen → Mail in der Outbox →
// Token aus dem Link → ansehen → registrieren bzw. annehmen → Mitglied.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { kontoPlugin } from '../auth/index.js';
import { hashPasswort } from '../auth/passwort.js';
import { ulid, sha256 } from '../lib/ids.js';
import { createMemoryMailer } from '../mail/index.js';
import { teamPlugin } from '../team/index.js';
import { PRO_MAX_NUTZER, PRO_MAX_STEUERBERATER } from '../plus/tarif.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)' : null);

const ORIGIN = 'http://localhost:3102';
const PW = 'sehr-geheimes-passwort';
let pool;
let app;
let pwHash;
const mailer = createMemoryMailer();
const nutzer = new Set();
const firmen = new Set();

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 6 });
  pwHash = await hashPasswort(PW);
  app = await buildApp({ logger: false, konto: false });
  const hoch = { limit: 1000, fensterMs: 60_000 };
  await app.register(kontoPlugin, {
    pool, mailer, appOrigin: ORIGIN, aufraeumen: false,
    drossel: { anmelden: hoch, registrieren: hoch, passwortVergessen: hoch, bestaetigungErneut: hoch },
  });
  await app.register(teamPlugin, {
    pool, mailer, appOrigin: ORIGIN, production: false,
    drossel: { ansehen: hoch, annehmen: hoch, registrieren: hoch, einladen: hoch },
  });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  // Neu registrierte Personen (Einladung) finden
  for (const m of mailer.outbox) {
    const [u] = await pool.query('SELECT id FROM users WHERE email = ?', [m.to]);
    if (u[0]) nutzer.add(u[0].id);
  }
  if (firmen.size) await pool.query('DELETE FROM companies WHERE id IN (?)', [[...firmen]]);
  if (nutzer.size) {
    await pool.query('DELETE FROM companies WHERE owner_user_id IN (?)', [[...nutzer]]);
    await pool.query('DELETE FROM users WHERE id IN (?)', [[...nutzer]]);
  }
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

const neueEmail = (vor = 'team') => `${vor}-${randomBytes(6).toString('hex')}@test.example`;

/** Person per SQL (bestätigt), optional mit eigener Firma; meldet sie an und liefert Helfer. */
async function person({ email = neueEmail(), firma = true, plan = 'pro' } = {}) {
  const userId = ulid();
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, email, new Date(), pwHash]);
  nutzer.add(userId);
  let companyId = null;
  if (firma) {
    companyId = ulid();
    await pool.query('INSERT INTO companies (id, owner_user_id, name, plan) VALUES (?, ?, ?, ?)',
      [companyId, userId, `Firma ${email.slice(5, 11)}`, plan]);
    await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
    firmen.add(companyId);
  }
  const cookie = await anmelden(email);
  return { userId, email, companyId, cookie, ...anfragen(cookie) };
}

async function anmelden(email) {
  const res = await app.inject({ method: 'POST', url: '/api/konto/anmelden', payload: { email, passwort: PW }, headers: { origin: ORIGIN } });
  assert.equal(res.statusCode, 200, res.body);
  return cookieAus(res);
}

function cookieAus(res) {
  const sc = res.headers['set-cookie'];
  const zeile = Array.isArray(sc) ? sc[0] : sc;
  return zeile ? zeile.split(';')[0] : null;
}

function anfragen(cookie) {
  const kopf = { origin: ORIGIN, ...(cookie ? { cookie } : {}) };
  return {
    get: (url) => app.inject({ method: 'GET', url, headers: kopf }),
    post: (url, payload) => app.inject({ method: 'POST', url, payload, headers: kopf }),
    put: (url, payload) => app.inject({ method: 'PUT', url, payload, headers: kopf }),
    del: (url) => app.inject({ method: 'DELETE', url, headers: kopf }),
  };
}
const offen = anfragen(null);

const letzteMailAn = (to) => mailer.outbox.filter((m) => m.to === to).at(-1);
const tokenAus = (mail) => /\/konto\/einladung\.html#token=([A-Za-z0-9_-]+)/.exec(mail.text)?.[1];

async function einladen(inhaber, email, role = 'member', sprache) {
  const res = await inhaber.post('/api/team/einladungen', { email, role, ...(sprache ? { sprache } : {}) });
  assert.equal(res.statusCode, 201, res.body);
  const token = tokenAus(letzteMailAn(email.toLowerCase()));
  assert.ok(token, 'Token im Link');
  return { einladung: res.json().einladung, token };
}

async function audit(companyId, action) {
  const [z] = await pool.query('SELECT * FROM audit_log WHERE company_id = ? AND action = ? ORDER BY id', [companyId, action]);
  return z;
}

// ---------- Ablauf ----------

dbTest('ganzer Ablauf mit neuem Konto: einladen, Mail, ansehen, registrieren, Mitglied, Firma aktiv', async () => {
  const chef = await person();
  const email = neueEmail('neu');
  const { einladung, token } = await einladen(chef, email, 'member', 'en');
  assert.equal(einladung.email, email);
  assert.equal(einladung.role, 'member');
  assert.equal(einladung.mailGesendet, true);
  const tage = (new Date(einladung.laeuftAb) - new Date(einladung.erstelltAm)) / 86_400_000;
  assert.equal(tage, 7);

  const mail = letzteMailAn(email);
  assert.ok(mail.text.startsWith('Hello,'));
  assert.ok(mail.text.includes(chef.email));
  assert.ok(mail.text.includes(`${ORIGIN}/konto/einladung.html#token=`));

  // Nur der Hash steht in der Datenbank
  const [[zeile]] = await pool.query('SELECT token_hash, locale FROM company_invites WHERE id = ?', [einladung.id]);
  assert.deepEqual(Buffer.from(zeile.token_hash), sha256(token));
  assert.equal(zeile.locale, 'en');

  const ansicht = await offen.get(`/api/team/einladung/${token}`);
  assert.equal(ansicht.statusCode, 200, ansicht.body);
  const a = ansicht.json();
  assert.equal(a.rolle, 'member');
  assert.equal(a.email, email);
  assert.equal(a.kontoVorhanden, false);
  assert.match(a.firma, /^Firma /);

  // Zu kurzes Passwort
  const schwach = await offen.post('/api/team/einladung/registrieren', { token, passwort: 'kurz', zustimmung: true, datenschutz: true });
  assert.equal(schwach.statusCode, 400);
  assert.equal(schwach.json().code, 'weak_password');

  // Ohne Datenschutz-Haken kein Konto
  const ohneHaken = await offen.post('/api/team/einladung/registrieren', { token, passwort: PW, zustimmung: true });
  assert.equal(ohneHaken.statusCode, 400);
  assert.equal(ohneHaken.json().code, 'privacy_required');

  const reg = await offen.post('/api/team/einladung/registrieren', { token, passwort: PW, zustimmung: true, datenschutz: true });
  assert.equal(reg.statusCode, 201, reg.body);
  const { konto } = reg.json();
  assert.equal(konto.user.email, email);
  assert.equal(konto.user.emailVerified, true);
  assert.equal(konto.user.locale, 'en');
  assert.equal(konto.company.id, chef.companyId);
  assert.equal(konto.company.role, 'member');
  const cookie = cookieAus(reg);
  assert.ok(cookie);

  // Sitzung funktioniert, Firma ist in der Sitzung aktiv, keine eigene Firma
  const neu = anfragen(cookie);
  const ich = await neu.get('/api/konto/ich');
  assert.equal(ich.statusCode, 200);
  assert.equal(ich.json().company.id, chef.companyId);
  const [[s]] = await pool.query('SELECT active_company_id FROM sessions WHERE id = ?', [sha256(cookie.split('=')[1])]);
  assert.equal(s.active_company_id, chef.companyId);
  const [eigene] = await pool.query('SELECT id FROM companies WHERE owner_user_id = ?', [konto.user.id]);
  assert.equal(eigene.length, 0);

  // Team-Liste aus Sicht beider
  const liste = (await chef.get('/api/team')).json();
  assert.equal(liste.mitglieder.length, 2);
  assert.equal(liste.mitglieder[0].role, 'owner');
  assert.equal(liste.mitglieder[0].ich, true);
  assert.equal(liste.mitglieder[1].email, email);
  assert.equal(liste.einladungen.length, 0);
  assert.deepEqual(liste.grenzen.nutzer, { belegt: 2, max: PRO_MAX_NUTZER });
  const sicht = (await neu.get('/api/team')).json();
  assert.equal(sicht.mitglieder.find((m) => m.ich).role, 'member');
  assert.deepEqual(sicht.einladungen, []);

  // Token ist verbraucht
  assert.equal((await offen.get(`/api/team/einladung/${token}`)).json().code, 'invite_invalid');
  const nochmal = await offen.post('/api/team/einladung/registrieren', { token, passwort: PW, zustimmung: true, datenschutz: true });
  assert.equal(nochmal.statusCode, 404);

  assert.equal((await audit(chef.companyId, 'team.eingeladen')).length, 1);
  const beitritt = await audit(chef.companyId, 'team.beigetreten');
  assert.equal(beitritt.length, 1);
  assert.equal(beitritt[0].user_id, konto.user.id);
});

dbTest('Annehmen mit bestehendem Konto: E-Mail muss passen, Firma wird aktiv', async () => {
  const chef = await person();
  const gast = await person(); // hat eine eigene Firma
  const fremd = await person({ firma: false });
  const { token } = await einladen(chef, gast.email.toUpperCase(), 'accountant');

  const ansicht = (await offen.get(`/api/team/einladung/${token}`)).json();
  assert.equal(ansicht.kontoVorhanden, true);
  assert.equal(ansicht.email, gast.email);

  // Registrieren mit vorhandener Adresse geht nicht
  const reg = await offen.post('/api/team/einladung/registrieren', { token, passwort: PW, zustimmung: true, datenschutz: true });
  assert.equal(reg.statusCode, 409);
  assert.equal(reg.json().code, 'account_exists');

  // Ohne Anmeldung
  assert.equal((await offen.post('/api/team/einladung/annehmen', { token })).statusCode, 401);
  // Falsche Person
  const falsch = await fremd.post('/api/team/einladung/annehmen', { token });
  assert.equal(falsch.statusCode, 403);
  assert.equal(falsch.json().code, 'invite_email_mismatch');

  const ok = await gast.post('/api/team/einladung/annehmen', { token });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal(ok.json().konto.company.id, chef.companyId);
  assert.equal(ok.json().konto.company.role, 'accountant');
  const [[s]] = await pool.query('SELECT active_company_id FROM sessions WHERE id = ?', [sha256(gast.cookie.split('=')[1])]);
  assert.equal(s.active_company_id, chef.companyId);
  const [[m]] = await pool.query('SELECT role FROM company_members WHERE company_id = ? AND user_id = ?', [chef.companyId, gast.userId]);
  assert.equal(m.role, 'accountant');

  // Zweites Mal: Einladung verbraucht
  const zwei = await gast.post('/api/team/einladung/annehmen', { token });
  assert.equal(zwei.statusCode, 404);
  assert.equal(zwei.json().code, 'invite_invalid');

  // Schon Mitglied: neue Einladung geht nicht
  const dopp = await chef.post('/api/team/einladungen', { email: gast.email, role: 'member' });
  assert.equal(dopp.statusCode, 409);
  assert.equal(dopp.json().code, 'already_member');
  // Sich selbst einladen geht auch nicht
  assert.equal((await chef.post('/api/team/einladungen', { email: chef.email, role: 'member' })).json().code, 'already_member');
});

dbTest('abgelaufen, zurückgezogen, ersetzt und unbekannt: invite_invalid', async () => {
  const chef = await person();
  const email = neueEmail('alt');
  const erst = await einladen(chef, email);
  // Neue Einladung an dieselbe Adresse ersetzt die alte
  const zweit = await einladen(chef, email, 'accountant');
  assert.equal((await offen.get(`/api/team/einladung/${erst.token}`)).statusCode, 404);
  assert.equal((await offen.get(`/api/team/einladung/${zweit.token}`)).json().rolle, 'accountant');
  const liste = (await chef.get('/api/team')).json();
  assert.equal(liste.einladungen.length, 1);
  assert.deepEqual(liste.grenzen.steuerberater, { belegt: 1, max: PRO_MAX_STEUERBERATER });
  assert.deepEqual(liste.grenzen.nutzer, { belegt: 1, max: PRO_MAX_NUTZER });

  // Zurückziehen
  const weg = await chef.del(`/api/team/einladungen/${zweit.einladung.id}`);
  assert.equal(weg.statusCode, 200);
  assert.equal((await offen.get(`/api/team/einladung/${zweit.token}`)).json().code, 'invite_invalid');
  assert.equal((await chef.del(`/api/team/einladungen/${zweit.einladung.id}`)).statusCode, 404);
  assert.equal((await chef.get('/api/team')).json().einladungen.length, 0);

  // Abgelaufen
  const dritt = await einladen(chef, neueEmail('ablauf'));
  await pool.query('UPDATE company_invites SET expires_at = ? WHERE id = ?', [new Date(Date.now() - 1000), dritt.einladung.id]);
  assert.equal((await offen.get(`/api/team/einladung/${dritt.token}`)).json().code, 'invite_invalid');
  assert.equal((await offen.post('/api/team/einladung/registrieren', { token: dritt.token, passwort: PW, zustimmung: true, datenschutz: true })).statusCode, 404);

  // Erneut senden: neuer Token, alter gilt nicht mehr, neue Frist
  const erneut = await chef.post(`/api/team/einladungen/${dritt.einladung.id}/erneut`);
  assert.equal(erneut.statusCode, 200, erneut.body);
  assert.ok(new Date(erneut.json().einladung.laeuftAb) > new Date());
  const neuerToken = tokenAus(letzteMailAn(dritt.einladung.email));
  assert.notEqual(neuerToken, dritt.token);
  assert.equal((await offen.get(`/api/team/einladung/${dritt.token}`)).statusCode, 404);
  assert.equal((await offen.get(`/api/team/einladung/${neuerToken}`)).statusCode, 200);

  // Unbekannt und kaputt
  assert.equal((await offen.get(`/api/team/einladung/${'A'.repeat(43)}`)).json().code, 'invite_invalid');
  assert.equal((await offen.get('/api/team/einladung/kurz')).statusCode, 404);
  // Fremde Firma kann die Einladung nicht zurückziehen
  const anderer = await person();
  assert.equal((await anderer.del(`/api/team/einladungen/${dritt.einladung.id}`)).statusCode, 404);
});

dbTest('Grenzen: offene Einladungen zählen mit, Steuerberater getrennt', async () => {
  const chef = await person();
  for (let i = 1; i < PRO_MAX_NUTZER; i++) await einladen(chef, neueEmail('platz'));
  const voll = await chef.post('/api/team/einladungen', { email: neueEmail('zuviel'), role: 'member' });
  assert.equal(voll.statusCode, 409);
  assert.equal(voll.json().code, 'limit_reached');
  assert.equal(voll.json().max, PRO_MAX_NUTZER);

  for (let i = 0; i < PRO_MAX_STEUERBERATER; i++) await einladen(chef, neueEmail('stb'), 'accountant');
  const stbVoll = await chef.post('/api/team/einladungen', { email: neueEmail('stb'), role: 'accountant' });
  assert.equal(stbVoll.json().code, 'limit_reached');

  // Ersetzen der eigenen offenen Einladung an dieselbe Adresse zählt nicht doppelt
  const liste = (await chef.get('/api/team')).json();
  const e = liste.einladungen.find((x) => x.role === 'member');
  const ersetzen = await chef.post('/api/team/einladungen', { email: e.email, role: 'member' });
  assert.equal(ersetzen.statusCode, 201, ersetzen.body);

  // Zurückziehen gibt den Platz frei
  await chef.del(`/api/team/einladungen/${ersetzen.json().einladung.id}`);
  assert.equal((await chef.post('/api/team/einladungen', { email: neueEmail('frei'), role: 'member' })).statusCode, 201);

  // Ungültige Eingaben
  assert.equal((await chef.post('/api/team/einladungen', { email: 'kaputt', role: 'member' })).json().code, 'invalid_email');
  assert.equal((await chef.post('/api/team/einladungen', { email: neueEmail(), role: 'owner' })).json().code, 'invalid_request');
  assert.equal((await chef.post('/api/team/einladungen', { email: neueEmail(), role: 'member', mehr: 1 })).json().code, 'invalid_request');
});

dbTest('Tarif: mit TARIFE_DURCHSETZEN braucht Einladen Pro (402 plan_required)', async () => {
  const chef = await person({ plan: 'plus' });
  const vorher = process.env.TARIFE_DURCHSETZEN;
  process.env.TARIFE_DURCHSETZEN = '1';
  try {
    const res = await chef.post('/api/team/einladungen', { email: neueEmail(), role: 'accountant' });
    assert.equal(res.statusCode, 402);
    assert.equal(res.json().code, 'plan_required');
    assert.equal(res.json().funktion, 'steuerberater');
  } finally {
    if (vorher === undefined) delete process.env.TARIFE_DURCHSETZEN; else process.env.TARIFE_DURCHSETZEN = vorher;
  }
});

dbTest('Rollen: member darf nicht einladen und nicht verwalten, Inhaber ändert Rollen und entfernt', async () => {
  const chef = await person();
  // Ohne eigene Firma, damit die Rolle im Team gilt, auch solange ladeKonto die aktive Firma nicht kennt
  const mit = await person({ firma: false });
  const stb = await person({ firma: false });
  await mit.post('/api/team/einladung/annehmen', { token: (await einladen(chef, mit.email)).token });
  await stb.post('/api/team/einladung/annehmen', { token: (await einladen(chef, stb.email, 'accountant')).token });
  // mit ist jetzt in der Firma des Chefs aktiv (Sitzung)

  const verboten = await mit.post('/api/team/einladungen', { email: neueEmail(), role: 'member' });
  assert.equal(verboten.statusCode, 403);
  assert.equal(verboten.json().code, 'owner_only');
  assert.equal((await mit.put(`/api/team/mitglieder/${stb.userId}`, { role: 'member' })).json().code, 'owner_only');
  assert.equal((await mit.del(`/api/team/mitglieder/${stb.userId}`)).json().code, 'owner_only');
  assert.equal((await stb.post('/api/team/einladungen', { email: neueEmail(), role: 'member' })).json().code, 'owner_only');

  // Inhaber: nicht sich selbst, nicht den Inhaber
  assert.equal((await chef.put(`/api/team/mitglieder/${chef.userId}`, { role: 'member' })).json().code, 'not_self');
  assert.equal((await chef.del(`/api/team/mitglieder/${chef.userId}`)).json().code, 'owner_cannot_leave');
  assert.equal((await chef.put(`/api/team/mitglieder/${ulid()}`, { role: 'member' })).statusCode, 404);

  // Rolle ändern
  const r = await chef.put(`/api/team/mitglieder/${stb.userId}`, { role: 'member' });
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json().mitglied, { userId: stb.userId, role: 'member' });
  const rolle = await audit(chef.companyId, 'team.rolle');
  assert.equal(rolle.length, 1);
  // Jetzt 3 Nutzer: noch ein member geht nicht mehr
  if (PRO_MAX_NUTZER === 3) {
    await chef.put(`/api/team/mitglieder/${stb.userId}`, { role: 'accountant' });
    const [[n]] = await pool.query("SELECT COUNT(*) AS n FROM company_members WHERE company_id = ? AND role IN ('owner','member')", [chef.companyId]);
    assert.equal(Number(n.n), 2);
    await einladen(chef, neueEmail('dritte'));
    const zuviel = await chef.put(`/api/team/mitglieder/${stb.userId}`, { role: 'member' });
    assert.equal(zuviel.json().code, 'limit_reached');
  }

  // Entfernen: Sitzung der Person verliert die aktive Firma
  const [[vorher]] = await pool.query('SELECT active_company_id FROM sessions WHERE id = ?', [sha256(mit.cookie.split('=')[1])]);
  assert.equal(vorher.active_company_id, chef.companyId);
  const weg = await chef.del(`/api/team/mitglieder/${mit.userId}`);
  assert.equal(weg.statusCode, 200, weg.body);
  const [[nachher]] = await pool.query('SELECT active_company_id FROM sessions WHERE id = ?', [sha256(mit.cookie.split('=')[1])]);
  assert.equal(nachher.active_company_id, null);
  const [mm] = await pool.query('SELECT 1 FROM company_members WHERE company_id = ? AND user_id = ?', [chef.companyId, mit.userId]);
  assert.equal(mm.length, 0);
  // mit hat keine Firma mehr
  assert.equal((await mit.get('/api/konto/ich')).json().company, null);
  assert.equal((await chef.del(`/api/team/mitglieder/${mit.userId}`)).statusCode, 404);

  // Steuerberater verlässt die Firma selbst
  const geht = await stb.del(`/api/team/mitglieder/${stb.userId}`);
  assert.equal(geht.statusCode, 200, geht.body);
  const entfernt = await audit(chef.companyId, 'team.entfernt');
  assert.equal(entfernt.length, 2);
  assert.deepEqual(entfernt.map((e) => (typeof e.details === 'string' ? JSON.parse(e.details) : e.details).selbst), [false, true]);
  // Ohne Firma: kein Team
  assert.equal((await stb.get('/api/team')).json().code, 'no_company');
});

dbTest('CSRF und Anmeldung: ohne Origin 403, ohne Anmeldung 401', async () => {
  const chef = await person();
  const ohneOrigin = await app.inject({ method: 'POST', url: '/api/team/einladungen', payload: { email: neueEmail(), role: 'member' }, headers: { cookie: chef.cookie } });
  assert.equal(ohneOrigin.statusCode, 403);
  assert.equal(ohneOrigin.json().code, 'csrf');
  assert.equal((await offen.get('/api/team')).statusCode, 401);
  assert.equal((await offen.post('/api/team/einladungen', { email: neueEmail(), role: 'member' })).statusCode, 401);
});

dbTest('Drossel: öffentliches Ansehen ist begrenzt', async () => {
  const eigene = await buildApp({ logger: false, konto: false });
  await eigene.register(kontoPlugin, { pool, mailer, appOrigin: ORIGIN, aufraeumen: false });
  await eigene.register(teamPlugin, { pool, mailer, appOrigin: ORIGIN, drossel: { ansehen: { limit: 2, fensterMs: 60_000 } } });
  await eigene.ready();
  try {
    const codes = [];
    for (let i = 0; i < 3; i++) codes.push((await eigene.inject({ method: 'GET', url: `/api/team/einladung/${'B'.repeat(43)}` })).statusCode);
    assert.deepEqual(codes, [404, 404, 429]);
  } finally {
    await eigene.close();
  }
});

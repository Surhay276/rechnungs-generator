// Kontodaten ändern (server/auth/kontodaten.js) gegen eine echte Datenbank.
// Läuft nur, wenn DB_HOST gesetzt ist und DB_NAME "test" enthält (Migration 009 nötig).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { kontoPlugin } from '../auth/index.js';
import { normalisiereName } from '../auth/kontodaten.js';
import { unbestaetigteLoeschen } from '../auth/aufraeumen.js';
import { sammleDaten } from '../datenschutz/daten.js';
import { sha256 } from '../lib/ids.js';
import { createMemoryMailer } from '../mail/index.js';
import { emailAendernMail, emailGeaendertMail, passwortGeaendertMail } from '../mail/vorlagen.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)' : null);

const ORIGIN = 'http://localhost:3102';
const PW = 'sehr-geheimes-passwort';
const PW2 = 'ein-ganz-neues-passwort';
let pool;
const emails = new Set();

before(() => { if (!SKIP) pool = createPool(env, { connectionLimit: 4 }); });
after(async () => {
  if (!pool) return;
  for (const email of emails) {
    const [u] = await pool.query('SELECT id FROM users WHERE email = ? OR pending_email = ?', [email, email]);
    for (const z of u) {
      await pool.query('DELETE FROM companies WHERE owner_user_id = ?', [z.id]);
      await pool.query('DELETE FROM users WHERE id = ?', [z.id]);
    }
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
  const e = `kd-${randomBytes(6).toString('hex')}@test.example`;
  emails.add(e);
  return e;
};

async function neueApp(t, { drossel } = {}) {
  const mailer = createMemoryMailer();
  const app = await buildApp({ logger: false, production: false, konto: false });
  const hoch = { limit: 1000, fensterMs: 60_000 };
  await app.register(kontoPlugin, {
    pool, mailer, appOrigin: ORIGIN, production: false, aufraeumen: false,
    drossel: drossel ?? { anmelden: hoch, registrieren: hoch, passwortVergessen: hoch, bestaetigungErneut: hoch },
  });
  await app.ready();
  t.after(() => app.close());
  const cookieAus = (res) => {
    const sc = res.headers['set-cookie'];
    const zeile = Array.isArray(sc) ? sc[0] : sc;
    return zeile ? zeile.split(';')[0] : null;
  };
  const anfrage = (method, url, payload, cookie) => app.inject({
    method, url, ...(payload === undefined ? {} : { payload }),
    headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
  });
  return { app, mailer, cookieAus, anfrage };
}

const tokenAus = (mail) => /#token=([A-Za-z0-9_-]+)/.exec(mail.text)?.[1];

/** Registriert, bestätigt und meldet an; liefert { cookie, userId }. */
async function konto(h, email = neueEmail()) {
  const r = await h.anfrage('POST', '/api/konto/registrieren', { email, passwort: PW, zustimmung: true, datenschutz: true });
  if (r.statusCode === 400 && r.json().code === 'invalid_request') {
    // Stand ohne Zustimmungsfeld (Vertrag von Agent 1 noch nicht da)
    const r2 = await h.anfrage('POST', '/api/konto/registrieren', { email, passwort: PW });
    assert.equal(r2.statusCode, 201);
  } else {
    assert.equal(r.statusCode, 201);
  }
  await h.app.kontoMailsAbwarten();
  const mail = h.mailer.outbox.findLast((m) => m.to === email);
  assert.equal((await h.anfrage('POST', '/api/konto/bestaetigen', { token: tokenAus(mail) })).statusCode, 200);
  return anmelden(h, email, PW);
}

async function anmelden(h, email, passwort) {
  const a = await h.anfrage('POST', '/api/konto/anmelden', { email, passwort });
  assert.equal(a.statusCode, 200, a.body);
  return { cookie: h.cookieAus(a), userId: a.json().user.id, email };
}

async function aktionen(userId) {
  const [z] = await pool.query('SELECT action FROM audit_log WHERE user_id = ? ORDER BY id', [userId]);
  return z.map((x) => x.action);
}

test('normalisiereName: trimmen, leer → null, Länge und Steuerzeichen', () => {
  assert.deepEqual(normalisiereName('  Ada Lovelace  '), { ok: true, name: 'Ada Lovelace' });
  assert.deepEqual(normalisiereName('   '), { ok: true, name: null });
  assert.deepEqual(normalisiereName(null), { ok: true, name: null });
  assert.deepEqual(normalisiereName('x'.repeat(120)), { ok: true, name: 'x'.repeat(120) });
  assert.equal(normalisiereName('x'.repeat(121)).ok, false);
  assert.equal(normalisiereName('a\nb').ok, false);
  assert.equal(normalisiereName(5).ok, false);
});

test('Mailvorlagen Kontodaten: drei Sprachen, Du-Form, ohne Gedankenstriche, Hinweis ohne Link', () => {
  const LINK = 'https://test.saldwell.com/konto/email-bestaetigen.html#token=abc';
  for (const locale of ['de', 'en', 'tr']) {
    for (const m of [emailAendernMail({ locale, link: LINK }), passwortGeaendertMail({ locale, link: LINK })]) {
      assert.ok(m.text.includes(LINK));
      assert.ok(m.html.includes(`href="${LINK}"`));
    }
    const g = emailGeaendertMail({ locale });
    assert.doesNotMatch(g.html, /href=/);
    assert.match(g.html, new RegExp(`<html lang="${locale}">`));
  }
  for (const m of [emailAendernMail({ locale: 'de', link: LINK }), emailGeaendertMail({ locale: 'de' }),
    passwortGeaendertMail({ locale: 'de', link: LINK })]) {
    for (const teil of [m.subject, m.text, m.html]) assert.ok(!/[–—]| - /.test(teil));
    assert.doesNotMatch(m.text, /\b(Sie|Ihr|Ihre)\b/);
  }
  assert.equal(emailGeaendertMail({ locale: 'de' }).subject, 'Deine E-Mail-Adresse wurde geändert');
  assert.match(emailGeaendertMail({ locale: 'de' }).text, /Antworte auf diese E-Mail/);
  assert.equal(passwortGeaendertMail({ locale: 'de', link: LINK }).subject, 'Dein Passwort wurde geändert');
});

dbTest('ich: name, emailAusstehend und locale; PUT profil ändert Name und Sprache', async (t) => {
  const h = await neueApp(t);
  const k = await konto(h);
  const ich = (await h.anfrage('GET', '/api/konto/ich', undefined, k.cookie)).json();
  assert.equal(ich.user.name, null);
  assert.equal(ich.user.emailAusstehend, null);
  assert.equal(ich.user.locale, 'de');

  const p = await h.anfrage('PUT', '/api/konto/profil', { name: '  Ada Lovelace ', locale: 'tr' }, k.cookie);
  assert.equal(p.statusCode, 200);
  const body = p.json();
  assert.equal(body.user.name, 'Ada Lovelace');
  assert.equal(body.user.locale, 'tr');
  assert.equal(body.company.role, 'owner');
  assert.ok(Array.isArray(body.firmen));
  assert.equal(typeof body.rechte.schreiben, 'boolean');
  assert.equal((await h.anfrage('GET', '/api/konto/ich', undefined, k.cookie)).json().user.name, 'Ada Lovelace');

  // Nur Sprache, Name bleibt; leerer Name → null
  assert.equal((await h.anfrage('PUT', '/api/konto/profil', { locale: 'en' }, k.cookie)).json().user.name, 'Ada Lovelace');
  const leer = (await h.anfrage('PUT', '/api/konto/profil', { name: '' }, k.cookie)).json();
  assert.equal(leer.user.name, null);
  assert.equal(leer.user.locale, 'en');
  // Anmeldung liefert die Felder ebenfalls
  await h.anfrage('PUT', '/api/konto/profil', { name: 'Ada' }, k.cookie);
  const a = await h.anfrage('POST', '/api/konto/anmelden', { email: k.email, passwort: PW });
  assert.equal(a.json().user.name, 'Ada');
  assert.equal(a.json().user.emailAusstehend, null);

  // Fehler
  const lang = await h.anfrage('PUT', '/api/konto/profil', { name: 'x'.repeat(121) }, k.cookie);
  assert.equal(lang.statusCode, 400);
  assert.equal(lang.json().code, 'invalid_name');
  const sprache = await h.anfrage('PUT', '/api/konto/profil', { locale: 'fr' }, k.cookie);
  assert.equal(sprache.statusCode, 400);
  assert.equal(sprache.json().code, 'invalid_locale');
  const zusatz = await h.anfrage('PUT', '/api/konto/profil', { email: 'x@y.de' }, k.cookie);
  assert.equal(zusatz.json().code, 'invalid_request');
  assert.equal((await h.anfrage('PUT', '/api/konto/profil', { name: 'X' })).statusCode, 401);
  // CSRF greift auch hier
  const fremd = await h.app.inject({ method: 'PUT', url: '/api/konto/profil', payload: { name: 'X' },
    headers: { origin: 'https://boese.example', cookie: k.cookie } });
  assert.equal(fremd.statusCode, 403);
  assert.ok((await aktionen(k.userId)).includes('konto.profil'));
});

dbTest('Passwort ändern: Fehlerfälle, andere Sitzungen enden, aktuelle bleibt, Mail', async (t) => {
  const h = await neueApp(t);
  const k = await konto(h);
  const zweite = await anmelden(h, k.email, PW);

  const falsch = await h.anfrage('POST', '/api/konto/passwort', { aktuell: 'falsch-falsch', neu: PW2 }, k.cookie);
  assert.equal(falsch.statusCode, 401);
  assert.equal(falsch.json().code, 'wrong_password');
  const schwach = await h.anfrage('POST', '/api/konto/passwort', { aktuell: PW, neu: 'kurz' }, k.cookie);
  assert.equal(schwach.statusCode, 400);
  assert.equal(schwach.json().code, 'weak_password');
  const gleich = await h.anfrage('POST', '/api/konto/passwort', { aktuell: PW, neu: PW }, k.cookie);
  assert.equal(gleich.statusCode, 400);
  assert.equal(gleich.json().code, 'same_password');
  // Fehlversuche haben die Sitzung nicht beendet
  assert.equal((await h.anfrage('GET', '/api/konto/ich', undefined, k.cookie)).statusCode, 200);

  // Offener Reset-Link wird mit der Änderung ungültig
  await h.anfrage('POST', '/api/konto/passwort-vergessen', { email: k.email });
  await h.app.kontoMailsAbwarten();
  const resetToken = tokenAus(h.mailer.outbox.findLast((m) => m.to === k.email));

  const vorher = h.mailer.outbox.length;
  const ok = await h.anfrage('POST', '/api/konto/passwort', { aktuell: PW, neu: PW2 }, k.cookie);
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(ok.json(), { ok: true });
  await h.app.kontoMailsAbwarten();
  const mail = h.mailer.outbox.at(-1);
  assert.equal(h.mailer.outbox.length, vorher + 1);
  assert.equal(mail.to, k.email);
  assert.equal(mail.subject, 'Dein Passwort wurde geändert');
  assert.match(mail.text, new RegExp(`${ORIGIN}/konto/passwort-vergessen\\.html`));

  assert.equal((await h.anfrage('GET', '/api/konto/ich', undefined, k.cookie)).statusCode, 200);
  assert.equal((await h.anfrage('GET', '/api/konto/ich', undefined, zweite.cookie)).statusCode, 401);
  assert.equal((await h.anfrage('POST', '/api/konto/anmelden', { email: k.email, passwort: PW })).statusCode, 401);
  await anmelden(h, k.email, PW2);
  const reset = await h.anfrage('POST', '/api/konto/passwort-neu', { token: resetToken, passwort: 'noch-ein-passwort-1' });
  assert.equal(reset.json().code, 'invalid_token');

  const [[log]] = await pool.query(
    "SELECT details FROM audit_log WHERE user_id = ? AND action = 'konto.passwort_geaendert'", [k.userId]);
  const details = typeof log.details === 'string' ? JSON.parse(log.details) : log.details;
  // Beendet: die zweite Anmeldung und die Sitzung aus dem Bestätigungslink (konto() meldet sich danach neu an)
  assert.equal(details.sitzungenBeendet, 2);
});

dbTest('Passwort ändern: Drosselung pro Person', async (t) => {
  const h = await neueApp(t, {
    drossel: { anmelden: { limit: 1000, fensterMs: 60_000 }, registrieren: { limit: 1000, fensterMs: 60_000 },
      passwortAendern: { limit: 2, fensterMs: 60_000 } },
  });
  const k = await konto(h);
  for (let i = 0; i < 2; i += 1) {
    assert.equal((await h.anfrage('POST', '/api/konto/passwort', { aktuell: 'falsch-falsch', neu: PW2 }, k.cookie)).statusCode, 401);
  }
  const r = await h.anfrage('POST', '/api/konto/passwort', { aktuell: PW, neu: PW2 }, k.cookie);
  assert.equal(r.statusCode, 429);
  assert.equal(r.json().code, 'rate_limited');
});

dbTest('E-Mail ändern: anstoßen, ich zeigt Ausstehend, bestätigen tauscht, alte Adresse bekommt Hinweis', async (t) => {
  const h = await neueApp(t);
  const k = await konto(h);
  const andere = await konto(h);
  const neu = neueEmail();

  const ungueltig = await h.anfrage('POST', '/api/konto/email', { email: 'kein-mail', passwort: PW }, k.cookie);
  assert.equal(ungueltig.json().code, 'invalid_email');
  const falsch = await h.anfrage('POST', '/api/konto/email', { email: neu, passwort: 'falsch-falsch' }, k.cookie);
  assert.equal(falsch.statusCode, 401);
  assert.equal(falsch.json().code, 'wrong_password');
  const gleich = await h.anfrage('POST', '/api/konto/email', { email: k.email.toUpperCase(), passwort: PW }, k.cookie);
  assert.equal(gleich.json().code, 'same_email');
  const vergeben = await h.anfrage('POST', '/api/konto/email', { email: andere.email, passwort: PW }, k.cookie);
  assert.equal(vergeben.statusCode, 409);
  assert.equal(vergeben.json().code, 'email_taken');

  const r = await h.anfrage('POST', '/api/konto/email', { email: ` ${neu.toUpperCase()} `, passwort: PW }, k.cookie);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.json(), { ok: true, emailAusstehend: neu });
  await h.app.kontoMailsAbwarten();
  const mail = h.mailer.outbox.findLast((m) => m.to === neu);
  assert.equal(mail.subject, 'Bitte bestätige deine neue E-Mail-Adresse');
  assert.match(mail.text, new RegExp(`${ORIGIN}/konto/email-bestaetigen\\.html#token=`));
  const [[tok]] = await pool.query(
    "SELECT expires_at FROM email_tokens WHERE user_id = ? AND purpose = 'email_change' AND used_at IS NULL", [k.userId]);
  const dauer = new Date(tok.expires_at).getTime() - Date.now();
  assert.ok(dauer > 23.9 * 3600_000 && dauer <= 24 * 3600_000);

  const ich = (await h.anfrage('GET', '/api/konto/ich', undefined, k.cookie)).json();
  assert.equal(ich.user.email, k.email);
  assert.equal(ich.user.emailAusstehend, neu);

  // Ohne Anmeldung bestätigen
  const b = await h.anfrage('POST', '/api/konto/email-bestaetigen', { token: tokenAus(mail) });
  assert.equal(b.statusCode, 200);
  assert.deepEqual(b.json(), { ok: true, email: neu });
  await h.app.kontoMailsAbwarten();
  const hinweis = h.mailer.outbox.findLast((m) => m.to === k.email);
  assert.equal(hinweis.subject, 'Deine E-Mail-Adresse wurde geändert');

  const nachher = (await h.anfrage('GET', '/api/konto/ich', undefined, k.cookie)).json();
  assert.equal(nachher.user.email, neu);
  assert.equal(nachher.user.emailAusstehend, null);
  assert.equal(nachher.user.emailVerified, true);
  assert.equal((await h.anfrage('POST', '/api/konto/anmelden', { email: k.email, passwort: PW })).statusCode, 401);
  await anmelden(h, neu, PW);

  // Link nur einmal
  const nochmal = await h.anfrage('POST', '/api/konto/email-bestaetigen', { token: tokenAus(mail) });
  assert.equal(nochmal.statusCode, 400);
  assert.equal(nochmal.json().code, 'invalid_token');
  const a = await aktionen(k.userId);
  assert.ok(a.includes('konto.email_aendern') && a.includes('konto.email_geaendert'));
});

dbTest('E-Mail ändern: abbrechen, neuer Link entwertet alten, Adresse inzwischen vergeben, abgelaufen', async (t) => {
  const h = await neueApp(t);
  const k = await konto(h);
  const neu1 = neueEmail();
  const neu2 = neueEmail();

  await h.anfrage('POST', '/api/konto/email', { email: neu1, passwort: PW }, k.cookie);
  await h.app.kontoMailsAbwarten();
  const t1 = tokenAus(h.mailer.outbox.findLast((m) => m.to === neu1));
  await h.anfrage('POST', '/api/konto/email', { email: neu2, passwort: PW }, k.cookie);
  await h.app.kontoMailsAbwarten();
  const t2 = tokenAus(h.mailer.outbox.findLast((m) => m.to === neu2));
  assert.equal((await h.anfrage('POST', '/api/konto/email-bestaetigen', { token: t1 })).json().code, 'invalid_token');

  // Abbrechen
  const d = await h.anfrage('DELETE', '/api/konto/email', undefined, k.cookie);
  assert.equal(d.statusCode, 200);
  assert.deepEqual(d.json(), { ok: true });
  assert.equal((await h.anfrage('GET', '/api/konto/ich', undefined, k.cookie)).json().user.emailAusstehend, null);
  assert.equal((await h.anfrage('POST', '/api/konto/email-bestaetigen', { token: t2 })).json().code, 'invalid_token');
  assert.equal((await h.anfrage('DELETE', '/api/konto/email')).statusCode, 401);

  // Adresse wird vor der Bestätigung von jemand anderem registriert
  const neu3 = neueEmail();
  await h.anfrage('POST', '/api/konto/email', { email: neu3, passwort: PW }, k.cookie);
  await h.app.kontoMailsAbwarten();
  const t3 = tokenAus(h.mailer.outbox.findLast((m) => m.to === neu3));
  await konto(h, neu3);
  const v = await h.anfrage('POST', '/api/konto/email-bestaetigen', { token: t3 });
  assert.equal(v.statusCode, 409);
  assert.equal(v.json().code, 'email_taken');
  assert.equal((await h.anfrage('GET', '/api/konto/ich', undefined, k.cookie)).json().user.email, k.email);

  // Abgelaufen
  const neu4 = neueEmail();
  await h.anfrage('POST', '/api/konto/email', { email: neu4, passwort: PW }, k.cookie);
  await h.app.kontoMailsAbwarten();
  const t4 = tokenAus(h.mailer.outbox.findLast((m) => m.to === neu4));
  await pool.query('UPDATE email_tokens SET expires_at = ? WHERE token_hash = ?', [new Date(Date.now() - 1000), sha256(t4)]);
  assert.equal((await h.anfrage('POST', '/api/konto/email-bestaetigen', { token: t4 })).json().code, 'invalid_token');
  // Aufräumen vergisst die ausstehende Adresse ohne gültigen Link
  await unbestaetigteLoeschen(pool);
  assert.equal((await h.anfrage('GET', '/api/konto/ich', undefined, k.cookie)).json().user.emailAusstehend, null);
});

dbTest('E-Mail ändern und bestätigen: Drosselung', async (t) => {
  const hoch = { limit: 1000, fensterMs: 60_000 };
  const h = await neueApp(t, {
    drossel: { anmelden: hoch, registrieren: hoch, emailAendern: { limit: 1, fensterMs: 60_000 },
      emailBestaetigen: { limit: 2, fensterMs: 60_000 } },
  });
  const k = await konto(h);
  assert.equal((await h.anfrage('POST', '/api/konto/email', { email: neueEmail(), passwort: PW }, k.cookie)).statusCode, 200);
  assert.equal((await h.anfrage('POST', '/api/konto/email', { email: neueEmail(), passwort: PW }, k.cookie)).statusCode, 429);
  for (let i = 0; i < 2; i += 1) {
    assert.equal((await h.anfrage('POST', '/api/konto/email-bestaetigen', { token: 'x'.repeat(43) })).statusCode, 400);
  }
  assert.equal((await h.anfrage('POST', '/api/konto/email-bestaetigen', { token: 'x'.repeat(43) })).statusCode, 429);
});

dbTest('Datenexport enthält name und emailAusstehend', async (t) => {
  const h = await neueApp(t);
  const k = await konto(h);
  const neu = neueEmail();
  await h.anfrage('PUT', '/api/konto/profil', { name: 'Grace Hopper' }, k.cookie);
  await h.anfrage('POST', '/api/konto/email', { email: neu, passwort: PW }, k.cookie);
  const daten = await sammleDaten(pool, k.userId);
  assert.equal(daten.konto.name, 'Grace Hopper');
  assert.equal(daten.konto.emailAusstehend, neu);
});

/** E-Mail ändern und bestätigen; liefert den „Das war ich nicht“-Token aus der Mail an die alte Adresse. */
async function emailTauschen(h, k, neu) {
  assert.equal((await h.anfrage('POST', '/api/konto/email', { email: neu, passwort: PW }, k.cookie)).statusCode, 200);
  await h.app.kontoMailsAbwarten();
  const b = await h.anfrage('POST', '/api/konto/email-bestaetigen', { token: tokenAus(h.mailer.outbox.findLast((m) => m.to === neu)) });
  assert.equal(b.statusCode, 200);
  await h.app.kontoMailsAbwarten();
  const hinweis = h.mailer.outbox.findLast((m) => m.to === k.email);
  assert.equal(hinweis.subject, 'Deine E-Mail-Adresse wurde geändert');
  assert.match(hinweis.text, new RegExp(`${ORIGIN}/konto/email-zurueck\\.html#token=`));
  assert.match(hinweis.html, />Das war ich nicht</);
  return tokenAus(hinweis);
}

dbTest('Das war ich nicht: alte Adresse zurück, alle Sitzungen weg, Passwort unbrauchbar, Reset-Token, nur einmal', async (t) => {
  const h = await neueApp(t);
  const k = await konto(h);
  const neu = neueEmail();
  const zurueck = await emailTauschen(h, k, neu);
  const [[tok]] = await pool.query(
    "SELECT expires_at, old_email FROM email_tokens WHERE token_hash = ? AND purpose = 'email_revert'", [sha256(zurueck)]);
  assert.equal(tok.old_email, k.email);
  const tage = (new Date(tok.expires_at).getTime() - Date.now()) / 86_400_000;
  assert.ok(tage > 6.99 && tage <= 7);
  // Angreifer hat eine neue Sitzung mit der neuen Adresse
  const angreifer = await anmelden(h, neu, PW);

  const r = await h.anfrage('POST', '/api/konto/email-zuruecksetzen', { token: zurueck });
  assert.equal(r.statusCode, 200, r.body);
  const body = r.json();
  assert.equal(body.ok, true);
  assert.equal(body.email, k.email);
  assert.match(body.resetToken, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(r.headers['set-cookie'], undefined); // keine Sitzung
  // Alle Sitzungen beendet, altes Passwort gilt nicht mehr (weder alte noch neue Adresse)
  assert.equal((await h.anfrage('GET', '/api/konto/ich', undefined, k.cookie)).statusCode, 401);
  assert.equal((await h.anfrage('GET', '/api/konto/ich', undefined, angreifer.cookie)).statusCode, 401);
  assert.equal((await h.anfrage('POST', '/api/konto/anmelden', { email: k.email, passwort: PW })).statusCode, 401);
  assert.equal((await h.anfrage('POST', '/api/konto/anmelden', { email: neu, passwort: PW })).statusCode, 401);
  // Nur einmal
  assert.equal((await h.anfrage('POST', '/api/konto/email-zuruecksetzen', { token: zurueck })).json().code, 'invalid_token');
  // Mit dem Reset-Token: neues Passwort, angemeldet mit der alten Adresse
  const pn = await h.anfrage('POST', '/api/konto/passwort-neu', { token: body.resetToken, passwort: PW2 });
  assert.equal(pn.statusCode, 200);
  assert.equal(pn.json().user.email, k.email);
  await anmelden(h, k.email, PW2);
  assert.ok((await aktionen(k.userId)).includes('konto.email_zurueckgesetzt'));
});

dbTest('Das war ich nicht: abgelaufen, unbekannt, falsche Form, alte Adresse inzwischen vergeben', async (t) => {
  const h = await neueApp(t);
  const k = await konto(h);
  const zurueck = await emailTauschen(h, k, neueEmail());
  for (const token of ['kurz', 'b'.repeat(43)]) {
    assert.equal((await h.anfrage('POST', '/api/konto/email-zuruecksetzen', { token })).json().code, 'invalid_token');
  }
  // Alte Adresse gehört inzwischen einem anderen Konto: 409, nichts geändert
  const anderer = await h.anfrage('POST', '/api/konto/registrieren', { email: k.email, passwort: PW, zustimmung: true, datenschutz: true });
  assert.equal(anderer.statusCode, 201);
  const vergeben = await h.anfrage('POST', '/api/konto/email-zuruecksetzen', { token: zurueck });
  assert.equal(vergeben.statusCode, 409);
  assert.equal(vergeben.json().code, 'email_taken');
  // Abgelaufen
  await pool.query('UPDATE email_tokens SET expires_at = ? WHERE token_hash = ?', [new Date(Date.now() - 1000), sha256(zurueck)]);
  await pool.query('DELETE FROM users WHERE email = ? AND id <> ?', [k.email, k.userId]).catch(() => {});
  assert.equal((await h.anfrage('POST', '/api/konto/email-zuruecksetzen', { token: zurueck })).json().code, 'invalid_token');
});

dbTest('Abgelaufener Link zur E-Mail-Änderung: ich zeigt keine ausstehende Adresse mehr', async (t) => {
  const h = await neueApp(t);
  const k = await konto(h);
  const neu = neueEmail();
  assert.equal((await h.anfrage('POST', '/api/konto/email', { email: neu, passwort: PW }, k.cookie)).statusCode, 200);
  assert.equal((await h.anfrage('GET', '/api/konto/ich', undefined, k.cookie)).json().user.emailAusstehend, neu);
  await pool.query("UPDATE email_tokens SET expires_at = ? WHERE user_id = ? AND purpose = 'email_change'",
    [new Date(Date.now() - 1000), k.userId]);
  assert.equal((await h.anfrage('GET', '/api/konto/ich', undefined, k.cookie)).json().user.emailAusstehend, null);
  const profil = await h.anfrage('PUT', '/api/konto/profil', { name: 'Ada' }, k.cookie);
  assert.equal(profil.json().user.emailAusstehend, null);
});

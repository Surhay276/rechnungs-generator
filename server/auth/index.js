// Konto-Plugin (TP12): Registrierung, E-Mail-Bestätigung, Anmeldung, Passwort-Reset.
// Setzt bei jeder Anfrage an /api/, /konto und GET / (Einstieg der Gratis-App) request.konto (siehe guard.js) und
// schützt alle schreibenden /api/-Anfragen gegen CSRF (Origin bzw. Referer).
//
// Registrierung im Koordinator (server/app.js), vor allen anderen API-Plugins:
//   await app.register(kontoPlugin, { pool, mailer, appOrigin, production });
// Mit Datenbank räumt das Plugin regelmäßig auf (siehe aufraeumen.js); abschalten mit
// aufraeumen: false, einstellen mit aufraeumen: { ersterLaufMs, intervallMs, aelterAlsTage }.
import { anfragefehler } from '../lib/fehler.js';
import { pruefeZustimmung, ZUSTIMMUNG_FELDER } from './zustimmung.js';
import { ulid, neuerToken, sha256 } from '../lib/ids.js';
import { requireAnmeldung } from './guard.js';
import { hashPasswort, pruefePasswort, passwortLaengeOk, passwortZuBekannt, PASSWORT_MAX } from './passwort.js';
import { leseCookies, baueCookie } from './cookies.js';
import { erstelleDrossel } from './drossel.js';
import { starteAufraeumen } from './aufraeumen.js';
import { kontodatenRouten } from './kontodaten.js';
import {
  erstelleSitzung, ladeSitzung, ladeKonto, loescheSitzung, loescheAlleSitzungen, raeumeSitzungenAuf,
  SITZUNG_DAUER_MS,
} from './sitzungen.js';
import { bestaetigungsMail, resetMail, bereitsRegistriertMail, passwortGeaendertMail } from '../mail/vorlagen.js';
import { testphaseStarten } from '../abo/plan.js';

export const BESTAETIGUNG_DAUER_MS = 48 * 60 * 60 * 1000;
export const RESET_DAUER_MS = 60 * 60 * 1000;
export const EMAIL_MAX = 254;
export { ZUSTIMMUNG_VERSION } from './zustimmung.js';
export const WEITER_MAX = 300;
const LOCALES = ['de', 'en', 'tr'];
const SCHREIBEND = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MINUTE = 60 * 1000;

// Standard-Drosselung je Route (pro IP und, wo vorhanden, pro E-Mail)
export const DROSSEL_STANDARD = Object.freeze({
  anmelden: { limit: 10, fensterMs: 15 * MINUTE },
  // Anmeldeversuche mit unbekannter E-Mail (Antwort no_account verrät, ob es ein Konto gibt)
  anmeldenUnbekannt: { limit: 5, fensterMs: 60 * MINUTE },
  registrieren: { limit: 5, fensterMs: 60 * MINUTE },
  // Obergrenze für alle Registrierungen zusammen (gegen verteilte Bots mit vielen IPs)
  registrierenGesamt: { limit: 200, fensterMs: 60 * MINUTE },
  passwortVergessen: { limit: 5, fensterMs: 60 * MINUTE },
  bestaetigungErneut: { limit: 3, fensterMs: 60 * MINUTE },
  // Bestätigungsmail ohne Anmeldung neu anfordern (pro IP und pro E-Mail)
  bestaetigungAnfordern: { limit: 3, fensterMs: 60 * MINUTE },
  // Neues Passwort mit Link aus der Mail (pro IP, gegen Durchprobieren von Token)
  passwortNeu: { limit: 10, fensterMs: 15 * MINUTE },
});

// Token aus Mails (neuerToken: 32 Byte base64url = 43 Zeichen). Alles andere ist sicher ungültig.
export const TOKEN_MUSTER = /^[A-Za-z0-9_-]{43}$/;
export const tokenFormOk = (t) => typeof t === 'string' && TOKEN_MUSTER.test(t);

// Merker von der Website (?plan=, ?von=), die über den Bestätigungslink in den neuen Tab mitgehen
const PLAENE = ['plus', 'pro'];
const HERKUENFTE = ['umzug'];

/** Anhang für den Bestätigungslink: &weiter=…&plan=…&von=… (nur bekannte Werte). */
export function linkAnhang({ weiter = null, plan = null, von = null } = {}) {
  let a = '';
  if (weiter) a += `&weiter=${encodeURIComponent(weiter)}`;
  if (PLAENE.includes(plan)) a += `&plan=${plan}`;
  if (HERKUENFTE.includes(von)) a += `&von=${von}`;
  return a;
}

export function cookieName(production) {
  return production ? '__Host-sw_sitzung' : 'sw_sitzung';
}

/**
 * Ziel nach der Bestätigung: nur sichere relative Pfade (beginnt mit "/", nicht "//", kein "\\",
 * keine Leer- oder Steuerzeichen). Sonst null (wird still ignoriert).
 */
export function sichererWeiterPfad(eingabe) {
  if (typeof eingabe !== 'string' || eingabe.length > WEITER_MAX) return null;
  if (!eingabe.startsWith('/') || eingabe.startsWith('//') || eingabe.includes('\\')) return null;
  if (/[\s\u0000-\u001f\u007f]/u.test(eingabe)) return null;
  return eingabe;
}

/** E-Mail normalisieren (trim, Kleinbuchstaben); null, wenn die Form nicht passt. */
export function normalisiereEmail(eingabe) {
  if (typeof eingabe !== 'string') return null;
  const email = eingabe.trim().toLowerCase();
  if (email.length < 3 || email.length > EMAIL_MAX) return null;
  if (!/^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/u.test(email)) return null;
  return email;
}

// JSON-Schemas: keine Zusatzfelder, Längen begrenzt. Feinprüfung (E-Mail-Form,
// Passwortlänge) im Handler, damit die Codes invalid_email/weak_password stimmen.
const S_EMAIL = { type: 'string', maxLength: 320 };
const S_PASSWORT = { type: 'string', maxLength: 1024 };
const S_TOKEN = { type: 'string', maxLength: 128 };
// Fastify entfernt mit Standard-Ajv (removeAdditional) Zusatzfelder still; propertyNames
// sorgt dafür, dass unbekannte Felder stattdessen abgelehnt werden.
const schema = (properties, required) => ({
  body: {
    type: 'object', additionalProperties: false, propertyNames: { enum: Object.keys(properties) }, properties, required,
  },
});
const SCHEMAS = {
  registrieren: schema({
    email: S_EMAIL, passwort: S_PASSWORT,
    firma: { type: 'string', maxLength: 200 }, locale: { type: 'string', maxLength: 10 },
    // ohne type: Ajv wandelt sonst "true" (Text) still in true um; geprüft wird im Handler auf === true
    ...ZUSTIMMUNG_FELDER, weiter: { type: 'string', maxLength: WEITER_MAX },
    // Merker von der Website, gehen nur in den Bestätigungslink (unbekannte Werte still ignoriert)
    plan: { type: 'string', maxLength: 10 }, von: { type: 'string', maxLength: 20 },
  }, ['email', 'passwort']),
  bestaetigen: schema({ token: S_TOKEN }, ['token']),
  anmelden: schema({ email: S_EMAIL, passwort: S_PASSWORT }, ['email', 'passwort']),
  passwortVergessen: schema({ email: S_EMAIL }, ['email']),
  bestaetigungAnfordern: schema({ email: S_EMAIL, weiter: { type: 'string', maxLength: WEITER_MAX } }, ['email']),
  passwortNeu: schema({ token: S_TOKEN, passwort: S_PASSWORT }, ['token', 'passwort']),
};

function pruefeValidierung(request) {
  if (request.validationError) throw anfragefehler(400, 'invalid_request', 'Die Anfrage ist ungültig.');
}

const VERGEBEN_FEHLER = () => anfragefehler(409, 'email_taken', 'Mit dieser E-Mail gibt es schon ein Konto.');
// Konto existiert, ist aber noch nicht bestätigt: Der Bestätigungslink wurde neu verschickt.
const AUSSTEHEND_FEHLER = () => anfragefehler(409, 'email_pending',
  'Mit dieser E-Mail gibt es schon ein Konto. Wir haben dir den Bestätigungslink noch einmal geschickt.');
const LOGIN_FEHLER = () => anfragefehler(401, 'login_failed', 'E-Mail oder Passwort ist falsch.');
// Surhay 05.12.: Ohne Konto klar sagen, dass es keins gibt (wie bei der Registrierung bewusst in Kauf genommen)
const KEIN_KONTO_FEHLER = () => anfragefehler(404, 'no_account', 'Zu dieser E-Mail gibt es noch kein Konto.');
// Nur nach richtigem Passwort: verrät also nichts, was der Absender nicht schon weiß
const UNBESTAETIGT_FEHLER = () => anfragefehler(403, 'email_unverified',
  'Bestätige zuerst deine E-Mail. Den Link findest du in deinem Postfach.');
const TOKEN_FEHLER = () => anfragefehler(400, 'invalid_token',
  'Der Link ist ungültig oder abgelaufen. Bitte fordere einen neuen an.');
const BEKANNT_FEHLER = () => anfragefehler(400, 'common_password',
  'Dieses Passwort ist zu bekannt. Wähl bitte ein anderes.');
const SCHWACH_FEHLER = () => anfragefehler(400, 'weak_password',
  `Das Passwort muss mindestens 10 und höchstens ${PASSWORT_MAX} Zeichen lang sein.`);

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool|null, mailer: { send: Function }, appOrigin?: string|null,
 *           production?: boolean, drossel?: object, aufraeumen?: false|object }} opts
 */
export async function kontoPlugin(app, opts = {}) {
  const { pool = null, mailer = null, production = false } = opts;
  const appOrigin = opts.appOrigin ? new URL(opts.appOrigin).origin : null;
  const COOKIE = cookieName(production);
  const drosselKonfig = { ...DROSSEL_STANDARD, ...(opts.drossel || {}) };
  const drosseln = Object.fromEntries(Object.entries(drosselKonfig).map(([k, v]) => [k, erstelleDrossel(v)]));

  // Dummy-Hash für unbekannte E-Mails: gleiche Rechenzeit wie bei echten Konten
  const dummyHash = await hashPasswort(neuerToken());

  // Mails gehen im Hintergrund raus (gleiche Laufzeit, egal ob ein Konto existiert).
  const ausstehend = new Set();
  function sendeImHintergrund(log, nachricht, art) {
    if (!mailer) { log.error({ art }, 'Kein Mailer konfiguriert, E-Mail nicht gesendet'); return; }
    const p = Promise.resolve()
      .then(() => mailer.send(nachricht))
      .catch((err) => log.error({ err, art }, 'E-Mail-Versand fehlgeschlagen'))
      .finally(() => ausstehend.delete(p));
    ausstehend.add(p);
  }
  app.decorate('kontoMailsAbwarten', async () => { while (ausstehend.size) await Promise.all([...ausstehend]); });
  app.addHook('onClose', async () => { await Promise.all([...ausstehend]); });

  // Regelmäßiges Aufräumen (unbestätigte Konten, alte Sitzungen und Token)
  if (pool && opts.aufraeumen !== false) {
    const aufraeumer = starteAufraeumen(pool, app.log, opts.aufraeumen || {});
    app.decorate('kontoAufraeumen', aufraeumer.lauf);
    app.addHook('onClose', async () => { await aufraeumer.stopp(); });
  }

  app.decorateRequest('konto', null);
  app.decorateRequest('kontoSitzung', null); // SHA-256 der aktuellen Sitzung (intern)

  const eigenerOrigin = (request) => `${request.protocol}://${request.host}`;
  const linkBasis = (request) => appOrigin ?? eigenerOrigin(request);

  function setzeCookie(reply, token) {
    reply.header('Set-Cookie', baueCookie(COOKIE, token, {
      maxAge: SITZUNG_DAUER_MS / 1000, httpOnly: true, secure: production, sameSite: 'Lax', path: '/',
    }));
  }
  function loescheCookie(reply) {
    reply.header('Set-Cookie', baueCookie(COOKIE, '', {
      maxAge: 0, httpOnly: true, secure: production, sameSite: 'Lax', path: '/',
    }));
  }

  // CSRF: schreibende API-Anfragen nur vom eigenen Origin
  app.addHook('onRequest', async (request) => {
    // Muster der gefundenen Route statt Rohpfad: sonst käme /%61pi/… am Router an, aber an dieser Prüfung vorbei
    const pfad = request.routeOptions?.url || request.url.split('?')[0];
    if (!SCHREIBEND.has(request.method) || !pfad.startsWith('/api/')) return;
    // Ausnahme: Zeitplan-Anstoß von außen (Cron), ohne Cookie, nur mit geheimem Token (server/app.js)
    if (request.method === 'POST' && pfad === '/api/intern/zeitplan') return;
    // Ausnahme: Stripe-Webhook (ohne Cookie, geprüft über die Signatur im Kopf Stripe-Signature, server/abo/)
    if (request.method === 'POST' && pfad === '/api/abo/webhook') return;
    let herkunft = request.headers.origin;
    if (!herkunft || herkunft === 'null') {
      const referer = request.headers.referer;
      herkunft = null;
      if (referer) { try { herkunft = new URL(referer).origin; } catch { herkunft = null; } }
    }
    const erlaubt = herkunft && (herkunft === appOrigin || herkunft === eigenerOrigin(request));
    if (!erlaubt) throw anfragefehler(403, 'csrf', 'Die Anfrage wurde aus Sicherheitsgründen abgelehnt.');
  });

  // Sitzung laden (nur API, Konto-Seiten und der Einstieg der Gratis-App / bzw. /index.html, nicht für
  // ihre übrigen statischen Dateien). Am Einstieg braucht server/konto-seiten.js die echte Sitzung:
  // Angemeldete landen dort direkt in der Übersicht, eine abgelaufene Sitzung bleibt Gast.
  let naechstesAufraeumen = 0;
  app.addHook('onRequest', async (request, reply) => {
    if (!pool) return;
    const appStart = request.method === 'GET' && /^\/(index\.html)?(\?|$)/.test(request.url);
    // Konto-Seiten selbst (HTML) ja, ihre Dateien unter /konto/js|css|img nicht: die brauchen keine Sitzung,
    // und sonst kostete jede Datei eines Seitenwechsels zwei Datenbankabfragen.
    const kontoSeite = /^\/konto(\/(?:[a-z0-9-]+\.html)?)?(\?|$)/i.test(request.url);
    if (!appStart && !request.url.startsWith('/api/') && !kontoSeite) return;
    const token = leseCookies(request.headers.cookie)[COOKIE];
    if (!token) return;
    const sitzung = await ladeSitzung(pool, token);
    if (!sitzung) { loescheCookie(reply); return; }
    request.konto = sitzung.konto;
    request.kontoSitzung = sitzung.hash;
    if (sitzung.erneuert) setzeCookie(reply, token);
    // Gelegentlich abgelaufene Sitzungen löschen
    if (Date.now() >= naechstesAufraeumen) {
      naechstesAufraeumen = Date.now() + 60 * MINUTE;
      raeumeSitzungenAuf(pool).catch((err) => request.log.warn({ err }, 'Aufräumen der Sitzungen fehlgeschlagen'));
    }
  });

  function brauchtDb() {
    if (!pool) throw anfragefehler(503, 'db_unavailable', 'Das Konto ist gerade nicht erreichbar.');
  }

  function drossle(name, ...schluessel) {
    const d = drosseln[name];
    for (const s of schluessel) {
      if (s && !d.versuch(`${s}`)) {
        throw anfragefehler(429, 'rate_limited', 'Zu viele Versuche. Bitte warte etwas und versuche es erneut.');
      }
    }
  }

  async function protokoll(db, { action, userId = null, companyId = null, details = null }) {
    await db.query(
      'INSERT INTO audit_log (company_id, user_id, action, entity, entity_id, created_at, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [companyId, userId, action, 'user', userId, new Date(), details ? JSON.stringify(details) : null],
    );
  }

  async function inTransaktion(fn) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const ergebnis = await fn(conn);
      await conn.commit();
      return ergebnis;
    } catch (err) {
      try { await conn.rollback(); } catch { /* Verbindung ggf. kaputt */ }
      throw err;
    } finally {
      conn.release();
    }
  }

  async function neuerEmailToken(db, userId, purpose, dauerMs) {
    const token = neuerToken();
    const jetzt = new Date();
    // Ältere offene Token desselben Zwecks entwerten. Ausnahme Bestätigung: Wer auf eine langsame Mail hin
    // „erneut senden“ drückt und dann den Link aus der ersten Mail öffnet, soll trotzdem bestätigt werden.
    if (purpose !== 'verify') {
      await db.query('UPDATE email_tokens SET used_at = ? WHERE user_id = ? AND purpose = ? AND used_at IS NULL',
        [jetzt, userId, purpose]);
    }
    await db.query('INSERT INTO email_tokens (token_hash, user_id, purpose, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
      [sha256(token), userId, purpose, jetzt, new Date(jetzt.getTime() + dauerMs)]);
    return token;
  }

  /** Token einlösen (in einer Transaktion); liefert die users-Zeile oder wirft invalid_token. */
  async function loeseTokenEin(conn, token, purpose) {
    const [zeilen] = await conn.query(
      `SELECT t.user_id, t.expires_at, t.used_at, u.id, u.email, u.locale, u.email_verified_at, u.deleted_at
         FROM email_tokens t JOIN users u ON u.id = t.user_id
        WHERE t.token_hash = ? AND t.purpose = ? FOR UPDATE`,
      [sha256(token), purpose],
    );
    const z = zeilen[0];
    if (!z || z.used_at || z.deleted_at || new Date(z.expires_at).getTime() <= Date.now()) throw TOKEN_FEHLER();
    await conn.query('UPDATE email_tokens SET used_at = ? WHERE token_hash = ?', [new Date(), sha256(token)]);
    return z;
  }

  const sitzungsInfo = (request) => ({ ip: request.ip, userAgent: request.headers['user-agent'] });
  const routenOpts = (s) => ({ schema: s, attachValidation: true, bodyLimit: 16 * 1024 });

  // POST /api/konto/registrieren
  app.post('/api/konto/registrieren', routenOpts(SCHEMAS.registrieren), async (request, reply) => {
    pruefeValidierung(request);
    brauchtDb();
    const email = normalisiereEmail(request.body.email);
    drossle('registrieren', `ip:${request.ip}`, email && `mail:${email}`);
    if (!email) throw anfragefehler(400, 'invalid_email', 'Bitte gib eine gültige E-Mail-Adresse ein.');
    if (!passwortLaengeOk(request.body.passwort)) throw SCHWACH_FEHLER();
    if (passwortZuBekannt(request.body.passwort)) throw BEKANNT_FEHLER();
    const zustimmung = pruefeZustimmung(request.body);
    // Erst nach der Prüfung zählen, damit kaputte Anfragen die gemeinsame Grenze nicht aufbrauchen
    drossle('registrierenGesamt', 'gesamt');
    const locale = LOCALES.includes(request.body.locale) ? request.body.locale : 'de';
    const firma = (request.body.firma ?? '').trim() || email.split('@')[0];
    const weiter = sichererWeiterPfad(request.body.weiter);
    const anhang = linkAnhang({ weiter, plan: request.body.plan, von: request.body.von });
    const hash = await hashPasswort(request.body.passwort);

    const ergebnis = await inTransaktion(async (conn) => {
      const [vorhanden] = await conn.query(
        'SELECT id, locale, deleted_at, email_verified_at FROM users WHERE email = ? FOR UPDATE', [email]);
      if (vorhanden[0]) {
        const v = vorhanden[0];
        // Noch nicht bestätigt: neuen Link schicken statt nur „melde dich an“ (die Anmeldung ginge ja nicht)
        if (!v.deleted_at && !v.email_verified_at) {
          const token = await neuerEmailToken(conn, v.id, 'verify', BESTAETIGUNG_DAUER_MS);
          await protokoll(conn, { action: 'konto.bestaetigung_angefordert', userId: v.id });
          return { vorhanden: v, erneut: token };
        }
        return { vorhanden: v };
      }
      const userId = ulid();
      const companyId = ulid();
      try {
        await conn.query('INSERT INTO users (id, email, password_hash, locale) VALUES (?, ?, ?, ?)',
          [userId, email, hash, locale]);
      } catch (err) {
        if (err?.code === 'ER_DUP_ENTRY') return { vorhanden: { deleted_at: null, wettlauf: true } };
        throw err;
      }
      await conn.query("INSERT INTO companies (id, owner_user_id, name, plan) VALUES (?, ?, ?, 'free')",
        [companyId, userId, [...firma].slice(0, 200).join('')]);
      await conn.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')",
        [companyId, userId]);
      // 30 Tage Plus zum Testen (nur mit TARIFE_DURCHSETZEN=1), setzt companies.plan (server/abo/plan.js)
      await testphaseStarten(conn, userId, new Date());
      const token = await neuerEmailToken(conn, userId, 'verify', BESTAETIGUNG_DAUER_MS);
      await protokoll(conn, { action: 'konto.registriert', userId, companyId, details: { locale, ...zustimmung } });
      return { token };
    });

    // Konto existiert schon: 409, kein neues Konto. Die Seite leitet zur Anmeldung, der Inhaber bekommt einen
    // kurzen Hinweis (gedrosselt über 'registrieren' je E-Mail, siehe oben).
    if (ergebnis.erneut) {
      const link = `${linkBasis(request)}/konto/bestaetigen.html#token=${ergebnis.erneut}${anhang}`;
      sendeImHintergrund(request.log, {
        to: email, ...bestaetigungsMail({ locale: ergebnis.vorhanden.locale || locale, link }),
      }, 'bestaetigung');
      throw AUSSTEHEND_FEHLER();
    }
    if (!ergebnis.token && !ergebnis.vorhanden.deleted_at) {
      sendeImHintergrund(request.log, {
        to: email,
        ...bereitsRegistriertMail({ locale: ergebnis.vorhanden.locale || 'de', link: `${linkBasis(request)}/konto/anmelden.html?email=${encodeURIComponent(email)}` }),
      }, 'bereits_registriert');
      throw VERGEBEN_FEHLER();
    }
    if (ergebnis.token) {
      const link = `${linkBasis(request)}/konto/bestaetigen.html#token=${ergebnis.token}${anhang}`;
      sendeImHintergrund(request.log, { to: email, ...bestaetigungsMail({ locale, link }) }, 'bestaetigung');
    }
    return reply.code(201).send({ ok: true });
  });

  // POST /api/konto/bestaetigen: bestätigt die Adresse und meldet direkt an (Sitzung wie bei der Anmeldung).
  // Der Token gilt nur einmal. War das Konto schon bestätigt (zweiter Klick, Vorschau eines Mailprogramms,
  // Link nach „erneut senden“), gibt es keine Sitzung, sondern { schonBestaetigt: true } und den Weg zur Anmeldung.
  app.post('/api/konto/bestaetigen', routenOpts(SCHEMAS.bestaetigen), async (request, reply) => {
    pruefeValidierung(request);
    brauchtDb();
    if (!tokenFormOk(request.body.token)) throw TOKEN_FEHLER();
    const user = await inTransaktion(async (conn) => {
      const [frueher] = await conn.query(
        `SELECT u.email, u.email_verified_at FROM email_tokens t JOIN users u ON u.id = t.user_id
          WHERE t.token_hash = ? AND t.purpose = 'verify' AND u.deleted_at IS NULL`, [sha256(request.body.token)]);
      if (frueher[0]?.email_verified_at) return { email: frueher[0].email, schonBestaetigt: true };
      const z = await loeseTokenEin(conn, request.body.token, 'verify');
      const jetzt = new Date();
      if (!z.email_verified_at) {
        await conn.query('UPDATE users SET email_verified_at = ? WHERE id = ?', [jetzt, z.id]);
        z.email_verified_at = jetzt;
      }
      await protokoll(conn, { action: 'konto.bestaetigt', userId: z.id });
      return z;
    });
    if (user.schonBestaetigt) return { ok: true, email: user.email, schonBestaetigt: true };
    // Wer den Link aus der Mail öffnet, beweist den Zugriff aufs Postfach: Sitzung wie nach der Anmeldung
    const token = await erstelleSitzung(pool, user.id, sitzungsInfo(request));
    const konto = await ladeKonto(pool, user);
    await protokoll(pool, {
      action: 'konto.angemeldet', userId: user.id, companyId: konto.company?.id ?? null, details: { weg: 'bestaetigung' },
    });
    setzeCookie(reply, token);
    return { ok: true, email: user.email, angemeldet: true };
  });

  // POST /api/konto/bestaetigung-anfordern (ohne Anmeldung, immer 200: keine Aufzählung)
  app.post('/api/konto/bestaetigung-anfordern', routenOpts(SCHEMAS.bestaetigungAnfordern), async (request) => {
    pruefeValidierung(request);
    brauchtDb();
    const email = normalisiereEmail(request.body.email);
    drossle('bestaetigungAnfordern', `ip:${request.ip}`, email && `mail:${email}`);
    if (!email) return { ok: true };
    const weiter = sichererWeiterPfad(request.body.weiter);
    const [zeilen] = await pool.query(
      'SELECT id, locale FROM users WHERE email = ? AND deleted_at IS NULL AND email_verified_at IS NULL', [email]);
    const user = zeilen[0];
    if (user) {
      const token = await inTransaktion(async (conn) => {
        const t = await neuerEmailToken(conn, user.id, 'verify', BESTAETIGUNG_DAUER_MS);
        await protokoll(conn, { action: 'konto.bestaetigung_angefordert', userId: user.id });
        return t;
      });
      const ziel = weiter ? `&weiter=${encodeURIComponent(weiter)}` : '';
      sendeImHintergrund(request.log, {
        to: email,
        ...bestaetigungsMail({ locale: user.locale, link: `${linkBasis(request)}/konto/bestaetigen.html#token=${token}${ziel}` }),
      }, 'bestaetigung');
    }
    return { ok: true };
  });

  // POST /api/konto/bestaetigung-erneut (angemeldet; nur noch alte Sitzungen von vor der Bestätigungspflicht)
  app.post('/api/konto/bestaetigung-erneut', { preHandler: requireAnmeldung, bodyLimit: 1024 }, async (request) => {
    brauchtDb();
    const { user } = request.konto;
    if (user.emailVerified) return { ok: true };
    drossle('bestaetigungErneut', `user:${user.id}`);
    const token = await neuerEmailToken(pool, user.id, 'verify', BESTAETIGUNG_DAUER_MS);
    sendeImHintergrund(request.log, {
      to: user.email,
      ...bestaetigungsMail({ locale: user.locale, link: `${linkBasis(request)}/konto/bestaetigen.html#token=${token}` }),
    }, 'bestaetigung');
    return { ok: true };
  });

  // POST /api/konto/anmelden
  app.post('/api/konto/anmelden', routenOpts(SCHEMAS.anmelden), async (request, reply) => {
    pruefeValidierung(request);
    brauchtDb();
    const email = normalisiereEmail(request.body.email);
    drossle('anmelden', `ip:${request.ip}`, email && `mail:${email}`);
    let user = null;
    if (email) {
      const [zeilen] = await pool.query(
        'SELECT id, email, locale, email_verified_at, password_hash FROM users WHERE email = ? AND deleted_at IS NULL',
        [email],
      );
      user = zeilen[0] ?? null;
    }
    // Immer einen Hash prüfen, auch ohne Konto (gleiche Kosten je Versuch)
    const ok = await pruefePasswort(request.body.passwort, user ? user.password_hash : dummyHash);
    if (!user) {
      // Eigene, strengere Drossel, damit sich die Antwort nicht zum Abfragen vieler Adressen eignet
      drossle('anmeldenUnbekannt', `ip:${request.ip}`, email && `mail:${email}`);
      throw KEIN_KONTO_FEHLER();
    }
    if (!ok) throw LOGIN_FEHLER();
    // Ohne bestätigte E-Mail keine Sitzung (neue Mail: POST /api/konto/bestaetigung-anfordern)
    if (!user.email_verified_at) throw UNBESTAETIGT_FEHLER();
    const token = await erstelleSitzung(pool, user.id, sitzungsInfo(request));
    const konto = await ladeKonto(pool, user);
    await protokoll(pool, { action: 'konto.angemeldet', userId: user.id, companyId: konto.company?.id ?? null });
    setzeCookie(reply, token);
    return konto;
  });

  // POST /api/konto/abmelden
  app.post('/api/konto/abmelden', { bodyLimit: 1024 }, async (request, reply) => {
    if (pool && request.kontoSitzung) {
      await loescheSitzung(pool, request.kontoSitzung);
      await protokoll(pool, {
        action: 'konto.abgemeldet', userId: request.konto.user.id, companyId: request.konto.company?.id ?? null,
      });
    }
    loescheCookie(reply);
    return { ok: true };
  });

  // POST /api/konto/passwort-vergessen (immer 200)
  app.post('/api/konto/passwort-vergessen', routenOpts(SCHEMAS.passwortVergessen), async (request) => {
    pruefeValidierung(request);
    brauchtDb();
    const email = normalisiereEmail(request.body.email);
    drossle('passwortVergessen', `ip:${request.ip}`, email && `mail:${email}`);
    if (!email) return { ok: true };
    const [zeilen] = await pool.query('SELECT id, locale FROM users WHERE email = ? AND deleted_at IS NULL', [email]);
    const user = zeilen[0];
    if (user) {
      const token = await inTransaktion(async (conn) => {
        const t = await neuerEmailToken(conn, user.id, 'reset', RESET_DAUER_MS);
        await protokoll(conn, { action: 'konto.passwort_vergessen', userId: user.id });
        return t;
      });
      sendeImHintergrund(request.log, {
        to: email, ...resetMail({ locale: user.locale, link: `${linkBasis(request)}/konto/passwort-neu.html#token=${token}` }),
      }, 'reset');
    }
    return { ok: true };
  });

  // POST /api/konto/passwort-neu
  app.post('/api/konto/passwort-neu', routenOpts(SCHEMAS.passwortNeu), async (request, reply) => {
    pruefeValidierung(request);
    brauchtDb();
    drossle('passwortNeu', `ip:${request.ip}`);
    // Falsche Form: gleich ablehnen, ohne teures Hashen des Passworts
    if (!tokenFormOk(request.body.token)) throw TOKEN_FEHLER();
    if (!passwortLaengeOk(request.body.passwort)) throw SCHWACH_FEHLER();
    if (passwortZuBekannt(request.body.passwort)) throw BEKANNT_FEHLER();
    const hash = await hashPasswort(request.body.passwort);
    const user = await inTransaktion(async (conn) => {
      const z = await loeseTokenEin(conn, request.body.token, 'reset');
      const jetzt = new Date();
      // Wer den Link aus der Mail nutzt, hat die Adresse bestätigt
      await conn.query('UPDATE users SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?',
        [hash, jetzt, z.id]);
      if (!z.email_verified_at) z.email_verified_at = jetzt;
      const geloescht = await loescheAlleSitzungen(conn, z.id);
      await protokoll(conn, { action: 'konto.passwort_neu', userId: z.id, details: { sitzungenBeendet: geloescht } });
      return z;
    });
    const token = await erstelleSitzung(pool, user.id, sitzungsInfo(request));
    setzeCookie(reply, token);
    // Hinweis wie nach dem Ändern in den Einstellungen (falls jemand anderes den Link benutzt hat)
    sendeImHintergrund(request.log, {
      to: user.email,
      ...passwortGeaendertMail({ locale: user.locale, link: `${linkBasis(request)}/konto/passwort-vergessen.html` }),
    }, 'passwort_geaendert');
    return ladeKonto(pool, user);
  });

  kontodatenRouten(app, {
    pool, sendeImHintergrund, linkBasis, protokoll, inTransaktion, normalisiereEmail, drossel: opts.drossel, tokenFormOk,
  });

  // GET /api/konto/ich
  app.get('/api/konto/ich', { preHandler: requireAnmeldung }, async (request) => request.konto);
}
kontoPlugin[Symbol.for('skip-override')] = true;

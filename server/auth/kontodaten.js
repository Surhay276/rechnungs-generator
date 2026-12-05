// Kontodaten ändern (Einstellungen, Reiter „Konto“): Name und Sprache, Passwort, E-Mail-Adresse.
// Wird aus kontoPlugin (server/auth/index.js) registriert und nutzt dessen Hilfen (Mailversand im
// Hintergrund, Protokoll, Transaktion). CSRF prüft das Konto-Plugin global für alle schreibenden /api/-Anfragen.
//
//   PUT    /api/konto/profil            { name?, locale? }      angemeldet → wie GET /api/konto/ich
//   POST   /api/konto/passwort          { aktuell, neu }        angemeldet → { ok: true }
//   POST   /api/konto/email             { email, passwort }     angemeldet → { ok: true, emailAusstehend }
//   DELETE /api/konto/email                                     angemeldet → { ok: true }
//   POST   /api/konto/email-bestaetigen { token }               ohne Anmeldung → { ok: true, email }
//   POST   /api/konto/email-zuruecksetzen { token }             ohne Anmeldung → { ok: true, email, resetToken }
//   GET    /api/konto/avv                                       angemeldet → { inhaber, avv: { zeitpunkt, version } | null }
//   POST   /api/konto/avv                                       Inhaber → wie GET (AVV für Altkonten nachträglich abschließen)
//
// Die neue E-Mail-Adresse gilt erst nach dem Link aus der Mail an die neue Adresse (users.pending_email,
// email_tokens.purpose 'email_change', 24 h). Bis dahin meldet sich die Person mit der alten Adresse an.
// Nach der Änderung bekommt die alte Adresse einen Hinweis mit „Das war ich nicht“ (purpose 'email_revert',
// 7 Tage, alte Adresse in email_tokens.old_email). Der Link setzt die alte Adresse zurück, beendet alle Sitzungen,
// macht das Passwort unbrauchbar und liefert einen frischen Reset-Token: Die Seite führt direkt zu „Neues Passwort“.
import { anfragefehler } from '../lib/fehler.js';
import { neuerToken, sha256 } from '../lib/ids.js';
import { requireAnmeldung } from './guard.js';
import { hashPasswort, pruefePasswort, passwortLaengeOk, passwortZuBekannt, PASSWORT_MAX } from './passwort.js';
import { erstelleDrossel } from './drossel.js';
import { ladeKonto, loescheAndereSitzungen, loescheAlleSitzungen, PENDING_EMAIL_SQL } from './sitzungen.js';
import { emailAendernMail, emailGeaendertMail, passwortGeaendertMail } from '../mail/vorlagen.js';
import { avvEintrag } from './zustimmung.js';

export const EMAIL_AENDERN_DAUER_MS = 24 * 60 * 60 * 1000;
export const EMAIL_ZURUECK_DAUER_MS = 7 * 24 * 60 * 60 * 1000;
// Wie RESET_DAUER_MS in index.js: der Reset-Token nach dem Zurücksetzen gilt eine Stunde
const RESET_DAUER_MS = 60 * 60 * 1000;
export const NAME_MAX = 120;
const LOCALES = ['de', 'en', 'tr'];
const MINUTE = 60 * 1000;

// Drosselung: Passwort und E-Mail pro Person, Bestätigungslink pro IP.
// Überschreibbar über die drossel-Option des Konto-Plugins (gleiche Schlüssel).
export const KONTODATEN_DROSSEL = Object.freeze({
  passwortAendern: { limit: 10, fensterMs: 15 * MINUTE },
  emailAendern: { limit: 5, fensterMs: 60 * MINUTE },
  emailBestaetigen: { limit: 20, fensterMs: 60 * MINUTE },
  emailZuruecksetzen: { limit: 20, fensterMs: 60 * MINUTE },
});

const S_PASSWORT = { type: 'string', maxLength: 1024 };
// Wie in index.js: unbekannte Felder ablehnen statt still entfernen
const schema = (properties, required = []) => ({
  body: {
    type: 'object', additionalProperties: false, propertyNames: { enum: Object.keys(properties) }, properties, required,
  },
});
const SCHEMAS = {
  profil: schema({ name: { type: ['string', 'null'], maxLength: 1000 }, locale: { type: 'string', maxLength: 10 } }),
  passwort: schema({ aktuell: S_PASSWORT, neu: S_PASSWORT }, ['aktuell', 'neu']),
  email: schema({ email: { type: 'string', maxLength: 320 }, passwort: S_PASSWORT }, ['email', 'passwort']),
  emailBestaetigen: schema({ token: { type: 'string', maxLength: 128 } }, ['token']),
};
const routenOpts = (s) => ({ schema: s, attachValidation: true, bodyLimit: 16 * 1024 });

function pruefeValidierung(request) {
  if (request.validationError) throw anfragefehler(400, 'invalid_request', 'Die Anfrage ist ungültig.');
}

const FALSCHES_PASSWORT = () => anfragefehler(401, 'wrong_password', 'Dein aktuelles Passwort ist falsch.');
const TOKEN_FEHLER = () => anfragefehler(400, 'invalid_token',
  'Der Link ist ungültig oder abgelaufen. Bitte ändere deine E-Mail-Adresse in den Einstellungen erneut.');
const ZURUECK_TOKEN_FEHLER = () => anfragefehler(400, 'invalid_token',
  'Der Link ist ungültig, abgelaufen oder wurde schon benutzt.');
// Die alte Adresse gehört inzwischen einem anderen Konto: nicht automatisch lösbar
const ALT_VERGEBEN = () => anfragefehler(409, 'email_taken',
  'Deine alte Adresse gehört inzwischen zu einem anderen Konto. Bitte antworte auf die Hinweis-Mail, wir helfen dir.');
const VERGEBEN = () => anfragefehler(409, 'email_taken', 'Mit dieser E-Mail gibt es schon ein Konto.');

/**
 * Name prüfen: getrimmt, höchstens NAME_MAX Zeichen, ohne Steuerzeichen; leer → null.
 * Liefert { ok: true, name } oder { ok: false }.
 */
export function normalisiereName(eingabe) {
  if (eingabe === null) return { ok: true, name: null };
  if (typeof eingabe !== 'string') return { ok: false };
  const name = eingabe.normalize('NFC').trim();
  if (name === '') return { ok: true, name: null };
  // eslint-disable-next-line no-control-regex
  if ([...name].length > NAME_MAX || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(name)) return { ok: false };
  return { ok: true, name };
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: object|null, sendeImHintergrund: Function, linkBasis: Function, protokoll: Function,
 *           inTransaktion: Function, normalisiereEmail: Function, drossel?: object }} h
 */
export function kontodatenRouten(app, h) {
  const { pool, sendeImHintergrund, linkBasis, protokoll, inTransaktion, normalisiereEmail } = h;
  const tokenFormOk = h.tokenFormOk ?? ((t) => typeof t === 'string' && t.length > 0);
  const konfig = { ...KONTODATEN_DROSSEL };
  for (const k of Object.keys(konfig)) if (h.drossel?.[k]) konfig[k] = h.drossel[k];
  const drosseln = Object.fromEntries(Object.entries(konfig).map(([k, v]) => [k, erstelleDrossel(v)]));

  function brauchtDb() {
    if (!pool) throw anfragefehler(503, 'db_unavailable', 'Das Konto ist gerade nicht erreichbar.');
  }
  function drossle(name, schluessel) {
    if (!drosseln[name].versuch(schluessel)) {
      throw anfragefehler(429, 'rate_limited', 'Zu viele Versuche. Bitte warte etwas und versuche es erneut.');
    }
  }
  async function nutzerZeile(db, userId, sperren = false) {
    const [[z]] = await db.query(
      `SELECT u.id, u.email, u.name, ${PENDING_EMAIL_SQL} AS pending_email, u.locale, u.email_verified_at, u.password_hash
         FROM users u WHERE u.id = ? AND u.deleted_at IS NULL${sperren ? ' FOR UPDATE' : ''}`,
      [new Date(), userId],
    );
    if (!z) throw anfragefehler(401, 'auth_required', 'Bitte melde dich an.');
    return z;
  }
  const firmaVon = (request) => request.konto.company?.id ?? null;

  // PUT /api/konto/profil
  app.put('/api/konto/profil', { ...routenOpts(SCHEMAS.profil), preHandler: requireAnmeldung }, async (request) => {
    pruefeValidierung(request);
    brauchtDb();
    const userId = request.konto.user.id;
    const body = request.body ?? {};
    const felder = {};
    if ('name' in body) {
      const n = normalisiereName(body.name);
      if (!n.ok) throw anfragefehler(400, 'invalid_name', `Der Name darf höchstens ${NAME_MAX} Zeichen lang sein.`);
      felder.name = n.name;
    }
    if ('locale' in body) {
      if (!LOCALES.includes(body.locale)) throw anfragefehler(400, 'invalid_locale', 'Diese Sprache gibt es nicht.');
      felder.locale = body.locale;
    }
    const spalten = Object.keys(felder);
    if (spalten.length) {
      await inTransaktion(async (conn) => {
        await conn.query(`UPDATE users SET ${spalten.map((s) => `${s} = ?`).join(', ')} WHERE id = ?`,
          [...spalten.map((s) => felder[s]), userId]);
        await protokoll(conn, {
          action: 'konto.profil', userId, companyId: firmaVon(request), details: { felder: spalten },
        });
      });
    }
    const konto = await ladeKonto(pool, await nutzerZeile(pool, userId), firmaVon(request), request.konto.firmen);
    request.konto = konto;
    return konto;
  });

  // POST /api/konto/passwort
  app.post('/api/konto/passwort', { ...routenOpts(SCHEMAS.passwort), preHandler: requireAnmeldung }, async (request) => {
    pruefeValidierung(request);
    brauchtDb();
    const userId = request.konto.user.id;
    drossle('passwortAendern', `user:${userId}`);
    const { aktuell, neu } = request.body;
    const user = await nutzerZeile(pool, userId);
    if (!(await pruefePasswort(aktuell, user.password_hash))) throw FALSCHES_PASSWORT();
    if (!passwortLaengeOk(neu)) {
      throw anfragefehler(400, 'weak_password',
        `Das neue Passwort muss mindestens 10 und höchstens ${PASSWORT_MAX} Zeichen lang sein.`);
    }
    if (passwortZuBekannt(neu)) {
      throw anfragefehler(400, 'common_password', 'Dieses Passwort ist zu bekannt. Wähl bitte ein anderes.');
    }
    if (neu.normalize('NFC') === aktuell.normalize('NFC')) {
      throw anfragefehler(400, 'same_password', 'Das neue Passwort ist dasselbe wie das aktuelle.');
    }
    const hash = await hashPasswort(neu);
    await inTransaktion(async (conn) => {
      await conn.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, userId]);
      // Offene Reset-Links verlieren ihre Gültigkeit
      await conn.query("UPDATE email_tokens SET used_at = ? WHERE user_id = ? AND purpose = 'reset' AND used_at IS NULL",
        [new Date(), userId]);
      const beendet = request.kontoSitzung ? await loescheAndereSitzungen(conn, userId, request.kontoSitzung) : 0;
      await protokoll(conn, {
        action: 'konto.passwort_geaendert', userId, companyId: firmaVon(request), details: { sitzungenBeendet: beendet },
      });
    });
    sendeImHintergrund(request.log, {
      to: user.email,
      ...passwortGeaendertMail({ locale: user.locale, link: `${linkBasis(request)}/konto/passwort-vergessen.html` }),
    }, 'passwort_geaendert');
    return { ok: true };
  });

  // POST /api/konto/email (Änderung anstoßen)
  app.post('/api/konto/email', { ...routenOpts(SCHEMAS.email), preHandler: requireAnmeldung }, async (request) => {
    pruefeValidierung(request);
    brauchtDb();
    const userId = request.konto.user.id;
    drossle('emailAendern', `user:${userId}`);
    const email = normalisiereEmail(request.body.email);
    if (!email) throw anfragefehler(400, 'invalid_email', 'Bitte gib eine gültige E-Mail-Adresse ein.');
    const user = await nutzerZeile(pool, userId);
    if (!(await pruefePasswort(request.body.passwort, user.password_hash))) throw FALSCHES_PASSWORT();
    if (email === user.email) {
      throw anfragefehler(400, 'same_email', 'Das ist schon die E-Mail-Adresse deines Kontos.');
    }
    const [vergeben] = await pool.query('SELECT id FROM users WHERE email = ? AND id <> ?', [email, userId]);
    if (vergeben[0]) throw VERGEBEN();

    const token = neuerToken();
    await inTransaktion(async (conn) => {
      const jetzt = new Date();
      await conn.query('UPDATE users SET pending_email = ? WHERE id = ?', [email, userId]);
      // Ältere offene Links zur E-Mail-Änderung entwerten
      await conn.query(
        "UPDATE email_tokens SET used_at = ? WHERE user_id = ? AND purpose = 'email_change' AND used_at IS NULL",
        [jetzt, userId]);
      await conn.query(
        "INSERT INTO email_tokens (token_hash, user_id, purpose, created_at, expires_at) VALUES (?, ?, 'email_change', ?, ?)",
        [sha256(token), userId, jetzt, new Date(jetzt.getTime() + EMAIL_AENDERN_DAUER_MS)]);
      // Ohne Adresse im Protokoll (bleibt bei geschlossenen Konten erhalten)
      await protokoll(conn, { action: 'konto.email_aendern', userId, companyId: firmaVon(request) });
    });
    sendeImHintergrund(request.log, {
      to: email,
      ...emailAendernMail({ locale: user.locale, link: `${linkBasis(request)}/konto/email-bestaetigen.html#token=${token}` }),
    }, 'email_aendern');
    return { ok: true, emailAusstehend: email };
  });

  // DELETE /api/konto/email (ausstehende Änderung abbrechen)
  app.delete('/api/konto/email', { preHandler: requireAnmeldung, bodyLimit: 1024 }, async (request) => {
    brauchtDb();
    const userId = request.konto.user.id;
    await inTransaktion(async (conn) => {
      const [r] = await conn.query('UPDATE users SET pending_email = NULL WHERE id = ? AND pending_email IS NOT NULL',
        [userId]);
      await conn.query(
        "UPDATE email_tokens SET used_at = ? WHERE user_id = ? AND purpose = 'email_change' AND used_at IS NULL",
        [new Date(), userId]);
      if (r.affectedRows) {
        await protokoll(conn, { action: 'konto.email_abgebrochen', userId, companyId: firmaVon(request) });
      }
    });
    return { ok: true };
  });

  // POST /api/konto/email-bestaetigen (Link aus der Mail an die neue Adresse, ohne Anmeldung)
  app.post('/api/konto/email-bestaetigen', routenOpts(SCHEMAS.emailBestaetigen), async (request) => {
    pruefeValidierung(request);
    brauchtDb();
    drossle('emailBestaetigen', `ip:${request.ip}`);
    const { altEmail, neuEmail, locale, zurueck } = await inTransaktion(async (conn) => {
      const hash = sha256(request.body.token);
      const [zeilen] = await conn.query(
        `SELECT t.user_id, t.expires_at, t.used_at, u.email, u.pending_email, u.locale, u.deleted_at
           FROM email_tokens t JOIN users u ON u.id = t.user_id
          WHERE t.token_hash = ? AND t.purpose = 'email_change' FOR UPDATE`,
        [hash],
      );
      const z = zeilen[0];
      if (!z || z.used_at || z.deleted_at || !z.pending_email || new Date(z.expires_at).getTime() <= Date.now()) {
        throw TOKEN_FEHLER();
      }
      const [vergeben] = await conn.query('SELECT id FROM users WHERE email = ? AND id <> ?', [z.pending_email, z.user_id]);
      if (vergeben[0]) throw VERGEBEN();
      const jetzt = new Date();
      try {
        await conn.query(
          'UPDATE users SET email = ?, pending_email = NULL, email_verified_at = ? WHERE id = ?',
          [z.pending_email, jetzt, z.user_id]);
      } catch (err) {
        if (err?.code === 'ER_DUP_ENTRY') throw VERGEBEN();
        throw err;
      }
      // Dieser und alle übrigen offenen Links (auch Reset-Links an die alte Adresse) sind verbraucht
      await conn.query(
        "UPDATE email_tokens SET used_at = ? WHERE user_id = ? AND purpose IN ('email_change', 'reset') AND used_at IS NULL",
        [jetzt, z.user_id]);
      // „Das war ich nicht“ für die alte Adresse (7 Tage, einmalig)
      const zurueck = neuerToken();
      await conn.query(
        `INSERT INTO email_tokens (token_hash, user_id, purpose, created_at, expires_at, old_email)
         VALUES (?, ?, 'email_revert', ?, ?, ?)`,
        [sha256(zurueck), z.user_id, jetzt, new Date(jetzt.getTime() + EMAIL_ZURUECK_DAUER_MS), z.email]);
      await protokoll(conn, { action: 'konto.email_geaendert', userId: z.user_id });
      return { altEmail: z.email, neuEmail: z.pending_email, locale: z.locale, zurueck };
    });
    sendeImHintergrund(request.log, {
      to: altEmail,
      ...emailGeaendertMail({ locale, link: `${linkBasis(request)}/konto/email-zurueck.html#token=${zurueck}` }),
    }, 'email_geaendert');
    return { ok: true, email: neuEmail };
  });

  // POST /api/konto/email-zuruecksetzen („Das war ich nicht“ aus der Mail an die alte Adresse, ohne Anmeldung).
  // Setzt die alte Adresse zurück, beendet alle Sitzungen, entwertet alle offenen Links und das Passwort.
  // Antwort mit einem frischen Reset-Token: Wer den Link hat, hat Zugriff auf das alte Postfach.
  app.post('/api/konto/email-zuruecksetzen', routenOpts(SCHEMAS.emailBestaetigen), async (request) => {
    pruefeValidierung(request);
    brauchtDb();
    drossle('emailZuruecksetzen', `ip:${request.ip}`);
    if (!tokenFormOk(request.body.token)) throw ZURUECK_TOKEN_FEHLER();
    const unbrauchbar = await hashPasswort(neuerToken());
    const ergebnis = await inTransaktion(async (conn) => {
      const [zeilen] = await conn.query(
        `SELECT t.user_id, t.expires_at, t.used_at, t.old_email, u.email, u.locale, u.deleted_at
           FROM email_tokens t JOIN users u ON u.id = t.user_id
          WHERE t.token_hash = ? AND t.purpose = 'email_revert' FOR UPDATE`,
        [sha256(request.body.token)],
      );
      const z = zeilen[0];
      if (!z || z.used_at || z.deleted_at || !z.old_email || new Date(z.expires_at).getTime() <= Date.now()) {
        throw ZURUECK_TOKEN_FEHLER();
      }
      const [vergeben] = await conn.query('SELECT id FROM users WHERE email = ? AND id <> ?', [z.old_email, z.user_id]);
      if (vergeben[0]) throw ALT_VERGEBEN();
      const jetzt = new Date();
      try {
        await conn.query(
          'UPDATE users SET email = ?, pending_email = NULL, email_verified_at = ?, password_hash = ? WHERE id = ?',
          [z.old_email, jetzt, unbrauchbar, z.user_id]);
      } catch (err) {
        if (err?.code === 'ER_DUP_ENTRY') throw ALT_VERGEBEN();
        throw err;
      }
      // Alle offenen Links (auch weitere „Das war ich nicht“-Links) verbraucht, alle Geräte abgemeldet
      await conn.query('UPDATE email_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL', [jetzt, z.user_id]);
      const beendet = await loescheAlleSitzungen(conn, z.user_id);
      const reset = neuerToken();
      await conn.query(
        "INSERT INTO email_tokens (token_hash, user_id, purpose, created_at, expires_at) VALUES (?, ?, 'reset', ?, ?)",
        [sha256(reset), z.user_id, jetzt, new Date(jetzt.getTime() + RESET_DAUER_MS)]);
      await protokoll(conn, { action: 'konto.email_zurueckgesetzt', userId: z.user_id, details: { sitzungenBeendet: beendet } });
      return { email: z.old_email, reset };
    });
    return { ok: true, email: ergebnis.email, resetToken: ergebnis.reset };
  });

  // AVV (Art. 28 DSGVO): steht als avv_akzeptiert im audit_log, bei der Registrierung (seit Fassung 2026-12-05)
  // oder nachträglich per POST. Nur Inhaber einer Firma brauchen ihn; Team-Mitglieder ohne eigene Firma nicht.
  const istInhaber = (request) => request.konto.firmen.some((f) => f.role === 'owner');
  async function avvStand(db, userId) {
    const [zeilen] = await db.query(
      `SELECT JSON_UNQUOTE(JSON_EXTRACT(details, '$.avv_akzeptiert.zeitpunkt')) AS zeitpunkt,
              JSON_UNQUOTE(JSON_EXTRACT(details, '$.avv_akzeptiert.version')) AS version
         FROM audit_log WHERE user_id = ? AND JSON_EXTRACT(details, '$.avv_akzeptiert') IS NOT NULL
        ORDER BY id DESC LIMIT 1`, [userId]);
    return zeilen[0] ? { zeitpunkt: zeilen[0].zeitpunkt, version: zeilen[0].version } : null;
  }

  // GET /api/konto/avv
  app.get('/api/konto/avv', { preHandler: requireAnmeldung }, async (request) => {
    brauchtDb();
    return { inhaber: istInhaber(request), avv: await avvStand(pool, request.konto.user.id) };
  });

  // POST /api/konto/avv
  app.post('/api/konto/avv', { preHandler: requireAnmeldung, bodyLimit: 1024 }, async (request) => {
    brauchtDb();
    if (!istInhaber(request)) throw anfragefehler(403, 'owner_only', 'Den AVV schließt der Inhaber der Firma ab.');
    const userId = request.konto.user.id;
    let avv = await avvStand(pool, userId);
    if (!avv) {
      avv = avvEintrag();
      await protokoll(pool, { action: 'konto.avv_akzeptiert', userId, companyId: firmaVon(request), details: { avv_akzeptiert: avv } });
    }
    return { inhaber: true, avv };
  });
}

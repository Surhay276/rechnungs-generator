// Team und Einladungen (Phase G, Teil 2, Vertrag in server/pro/README.md).
// Der Inhaber lädt per E-Mail Mitarbeiter (member) und Steuerberater (accountant) in seine Firma ein.
// Einladungs-Token werden nie gespeichert, nur ihr SHA-256; gültig 7 Tage.
//
// Registrierung im Koordinator (server/app.js), nach kontoPlugin:
//   await app.register(teamPlugin, { pool, mailer, appOrigin, production });
// appOrigin (Basis der Einladungslinks) und production (Name und Secure des Sitzungs-Cookies)
// fallen ohne Angabe auf APP_ORIGIN bzw. NODE_ENV zurück.
import { anfragefehler } from '../lib/fehler.js';
import { pruefeZustimmung, ZUSTIMMUNG_FELDER } from '../auth/zustimmung.js';
import { ulid, neuerToken, sha256, ULID_MUSTER } from '../lib/ids.js';
import { inTransaktion, protokoll as protokollSchreiben, iso } from '../daten/repo.js';
import { requireKonto, requireAnmeldung } from '../auth/guard.js';
import { normalisiereEmail, cookieName } from '../auth/index.js';
import { hashPasswort, passwortLaengeOk, passwortZuBekannt, PASSWORT_MAX } from '../auth/passwort.js';
import { leseCookies, baueCookie } from '../auth/cookies.js';
import { erstelleDrossel } from '../auth/drossel.js';
import { erstelleSitzung, ladeSitzung, SITZUNG_DAUER_MS } from '../auth/sitzungen.js';
import { pruefeFunktion, PRO_MAX_NUTZER, PRO_MAX_STEUERBERATER } from '../plus/tarif.js';
import { einladungsMail, EINLADUNG_GUELTIG_TAGE } from './vorlagen.js';

export const EINLADUNG_DAUER_MS = EINLADUNG_GUELTIG_TAGE * 24 * 60 * 60 * 1000;
export const ROLLEN = Object.freeze(['member', 'accountant']);
const LOCALES = ['de', 'en', 'tr'];
const MINUTE = 60 * 1000;
const TOKEN_MUSTER = /^[A-Za-z0-9_-]{20,128}$/;

// Standard-Drosselung (im Speicher, je Prozess), pro IP, Nutzer oder Firma
export const DROSSEL_STANDARD = Object.freeze({
  ansehen: { limit: 30, fensterMs: 15 * MINUTE },
  annehmen: { limit: 20, fensterMs: 15 * MINUTE },
  registrieren: { limit: 5, fensterMs: 60 * MINUTE },
  registrierenGesamt: { limit: 200, fensterMs: 60 * MINUTE },
  // gegen Mail-Spam über Einladungen: je Firma
  einladen: { limit: 30, fensterMs: 60 * MINUTE },
});

const S_TOKEN = { type: 'string', maxLength: 128 };
const S_ROLLE = { type: 'string', enum: ROLLEN };
const S_SPRACHE = { type: 'string', maxLength: 10 };
const schema = (properties, required = []) => ({
  body: {
    type: 'object', additionalProperties: false, propertyNames: { enum: Object.keys(properties) }, properties, required,
  },
});
const SCHEMAS = {
  einladen: schema({ email: { type: 'string', maxLength: 320 }, role: S_ROLLE, sprache: S_SPRACHE }, ['email', 'role']),
  rolle: schema({ role: S_ROLLE }, ['role']),
  alleEntfernen: schema({ firmen: { type: 'array', maxItems: 20, uniqueItems: true, items: { type: 'string', maxLength: 26 } } }),
  annehmen: schema({ token: S_TOKEN }, ['token']),
  registrieren: schema({ token: S_TOKEN, passwort: { type: 'string', maxLength: 1024 }, sprache: S_SPRACHE, ...ZUSTIMMUNG_FELDER }, ['token', 'passwort']),
};

const ungueltig = () => anfragefehler(400, 'invalid_request', 'Die Anfrage ist ungültig.');
const EINLADUNG_UNGUELTIG = () => anfragefehler(404, 'invite_invalid',
  'Diese Einladung gilt nicht mehr. Bitte frag nach einer neuen Einladung.');
const NUR_INHABER = () => anfragefehler(403, 'owner_only', 'Das darf nur der Inhaber der Firma.');
const NICHT_GEFUNDEN = () => anfragefehler(404, 'not_found', 'Nicht gefunden.');

/** Sprache aus der Eingabe: de, en oder tr, sonst null. */
export function spracheAus(eingabe) {
  const kurz = String(eingabe ?? '').trim().slice(0, 2).toLowerCase();
  return LOCALES.includes(kurz) ? kurz : null;
}

/** Ist die Einladungszeile offen (nicht angenommen, nicht zurückgezogen, nicht abgelaufen)? */
export function einladungOffen(z, jetzt = new Date()) {
  return Boolean(z) && !z.accepted_at && !z.revoked_at && new Date(z.expires_at).getTime() > jetzt.getTime();
}

/** Prüft, ob nach einer Änderung um +1 in der Gruppe die Grenze noch hält; wirft 409 limit_reached. */
export function pruefeGrenze(rolle, belegt) {
  const steuerberater = rolle === 'accountant';
  const max = steuerberater ? PRO_MAX_STEUERBERATER : PRO_MAX_NUTZER;
  if (belegt + 1 > max) {
    throw anfragefehler(409, 'limit_reached', steuerberater
      ? `In deiner Firma sind höchstens ${max} Steuerberater-Zugänge möglich.`
      : `In deiner Firma sind höchstens ${max} Personen möglich. Offene Einladungen zählen mit.`,
    { max, belegt, rolle });
  }
}

const funktionFuer = (rolle) => (rolle === 'accountant' ? 'steuerberater' : 'team');

function nurInhaber(request) {
  if (request.konto?.company?.role !== 'owner') throw NUR_INHABER();
}

/**
 * Belegte Plätze der Firma: { nutzer, steuerberater }. nutzer = owner + member + offene member-Einladungen,
 * steuerberater = accountant + offene accountant-Einladungen. ohneEinladung: diese Einladung nicht zählen.
 */
async function belegung(db, companyId, { ohneEinladung = null, jetzt = new Date() } = {}) {
  const [m] = await db.query(
    `SELECT SUM(role IN ('owner','member')) AS nutzer, SUM(role = 'accountant') AS steuerberater
       FROM company_members WHERE company_id = ?`, [companyId]);
  const [e] = await db.query(
    `SELECT SUM(role = 'member') AS nutzer, SUM(role = 'accountant') AS steuerberater
       FROM company_invites
      WHERE company_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ? AND id <> ?`,
    [companyId, jetzt, ohneEinladung ?? '']);
  return {
    nutzer: Number(m[0].nutzer ?? 0) + Number(e[0].nutzer ?? 0),
    steuerberater: Number(m[0].steuerberater ?? 0) + Number(e[0].steuerberater ?? 0),
  };
}

const belegtFuer = (b, rolle) => (rolle === 'accountant' ? b.steuerberater : b.nutzer);

async function firmaSperren(conn, companyId) {
  const [z] = await conn.query('SELECT id, name, plan FROM companies WHERE id = ? FOR UPDATE', [companyId]);
  if (!z[0]) throw NICHT_GEFUNDEN();
  return z[0];
}

const einladungAusgabe = (z) => ({
  id: z.id, email: z.email, role: z.role, sprache: z.locale, erstelltAm: iso(z.created_at), laeuftAb: iso(z.expires_at),
});

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool, mailer?: { send: Function }|null, appOrigin?: string|null,
 *           production?: boolean, drossel?: object }} opts
 */
export async function teamPlugin(app, opts = {}) {
  const { pool, mailer = null } = opts;
  if (!pool) throw new Error('teamPlugin braucht pool');
  const production = opts.production ?? process.env.NODE_ENV === 'production';
  const ursprung = opts.appOrigin ?? process.env.APP_ORIGIN ?? null;
  const appOrigin = ursprung ? new URL(ursprung).origin : null;
  const COOKIE = cookieName(production);
  const drosselKonfig = { ...DROSSEL_STANDARD, ...(opts.drossel || {}) };
  const drosseln = Object.fromEntries(Object.entries(drosselKonfig).map(([k, v]) => [k, erstelleDrossel(v)]));

  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);

  // Gleiche Basis wie die Bestätigungslinks im Konto-Plugin
  const linkBasis = (request) => appOrigin ?? `${request.protocol}://${request.host}`;
  const einladungsLink = (request, token) => `${linkBasis(request)}/konto/einladung.html#token=${token}`;

  function drossle(name, ...schluessel) {
    const d = drosseln[name];
    for (const s of schluessel) {
      if (s && !d.versuch(`${s}`)) {
        throw anfragefehler(429, 'rate_limited', 'Zu viele Versuche. Bitte warte etwas und versuche es erneut.');
      }
    }
  }

  function pruefeValidierung(request) {
    if (request.validationError) throw ungueltig();
  }
  const routenOpts = (s, preHandler) => ({
    ...(s ? { schema: s, attachValidation: true } : {}), ...(preHandler ? { preHandler } : {}), bodyLimit: 16 * 1024,
  });

  const protokoll = (db, request, companyId, action, entityId, details, entity = 'team') => protokollSchreiben(db, {
    companyId, userId: request.konto?.user?.id ?? null, action, entity, entityId, details,
  });

  function setzeCookie(reply, token) {
    reply.header('Set-Cookie', baueCookie(COOKIE, token, {
      maxAge: SITZUNG_DAUER_MS / 1000, httpOnly: true, secure: production, sameSite: 'Lax', path: '/',
    }));
  }

  /** Mail an die eingeladene Person; Fehler werden geloggt, die Einladung bleibt bestehen. */
  async function sendeEinladung(request, { email, locale, token, rolle, firma }) {
    if (!mailer) { request.log.error({ art: 'einladung' }, 'Kein Mailer konfiguriert, E-Mail nicht gesendet'); return false; }
    try {
      await mailer.send({
        to: email,
        ...einladungsMail({ locale, link: einladungsLink(request, token), firma, einladender: request.konto.user.email, rolle }),
      });
      return true;
    } catch (err) {
      request.log.error({ err, art: 'einladung' }, 'E-Mail-Versand fehlgeschlagen');
      return false;
    }
  }

  /** Offene Einladung zum Token lesen (optional gesperrt), sonst invite_invalid. */
  async function offeneEinladung(db, token, { sperren = false } = {}) {
    if (typeof token !== 'string' || !TOKEN_MUSTER.test(token)) throw EINLADUNG_UNGUELTIG();
    const [z] = await db.query(
      `SELECT i.*, c.name AS firma_name, c.plan AS firma_plan
         FROM company_invites i JOIN companies c ON c.id = i.company_id
        WHERE i.token_hash = ?${sperren ? ' FOR UPDATE' : ''}`, [sha256(token)]);
    if (!einladungOffen(z[0])) throw EINLADUNG_UNGUELTIG();
    return z[0];
  }

  /** request.konto nach dem Beitritt, mit der neuen Firma als aktiver Firma. */
  async function kontoMitFirma(sitzungsToken, user, firma) {
    const sitzung = sitzungsToken ? await ladeSitzung(pool, sitzungsToken) : null;
    const konto = sitzung?.konto ?? {
      user: { id: user.id, email: user.email, locale: user.locale, emailVerified: true }, company: null,
    };
    // ladeKonto liest die aktive Firma aus der Sitzung; nur ohne Sitzung hier setzen
    if (!sitzung) konto.company = firma;
    return konto;
  }

  // ---------- Team (angemeldet) ----------

  // GET /api/team
  app.get('/api/team', routenOpts(null, requireKonto), async (request) => {
    const { company, user } = request.konto;
    const [mitglieder] = await pool.query(
      `SELECT m.user_id, m.role, m.created_at, u.email
         FROM company_members m JOIN users u ON u.id = m.user_id
        WHERE m.company_id = ?
        ORDER BY (m.role = 'owner') DESC, m.created_at ASC, m.user_id ASC`, [company.id]);
    let einladungen = [];
    if (company.role === 'owner') {
      const [z] = await pool.query(
        `SELECT * FROM company_invites
          WHERE company_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?
          ORDER BY created_at ASC, id ASC`, [company.id, new Date()]);
      einladungen = z.map(einladungAusgabe);
    }
    const b = await belegung(pool, company.id);
    return {
      mitglieder: mitglieder.map((m) => ({
        userId: m.user_id, email: m.email, role: m.role, seit: iso(m.created_at), ich: m.user_id === user.id,
      })),
      einladungen,
      grenzen: {
        nutzer: { belegt: b.nutzer, max: PRO_MAX_NUTZER },
        steuerberater: { belegt: b.steuerberater, max: PRO_MAX_STEUERBERATER },
      },
    };
  });

  // POST /api/team/einladungen
  app.post('/api/team/einladungen', routenOpts(SCHEMAS.einladen, requireKonto), async (request, reply) => {
    pruefeValidierung(request);
    nurInhaber(request);
    const { company } = request.konto;
    const rolle = request.body.role;
    pruefeFunktion(company.plan, funktionFuer(rolle));
    const email = normalisiereEmail(request.body.email);
    if (!email) throw anfragefehler(400, 'invalid_email', 'Bitte gib eine gültige E-Mail-Adresse ein.');
    const locale = spracheAus(request.body.sprache) ?? 'de';
    drossle('einladen', `firma:${company.id}`);

    const token = neuerToken();
    const jetzt = new Date();
    const { einladung, firma } = await inTransaktion(pool, async (conn) => {
      const f = await firmaSperren(conn, company.id);
      const [schon] = await conn.query(
        `SELECT 1 FROM company_members m JOIN users u ON u.id = m.user_id WHERE m.company_id = ? AND u.email = ?`,
        [company.id, email]);
      if (schon[0]) throw anfragefehler(409, 'already_member', 'Diese Person ist schon in deinem Team.');
      // Offene Einladung an dieselbe Adresse wird ersetzt (zählt also nicht doppelt)
      await conn.query(
        `UPDATE company_invites SET revoked_at = ?
          WHERE company_id = ? AND email = ? AND accepted_at IS NULL AND revoked_at IS NULL`,
        [jetzt, company.id, email]);
      pruefeGrenze(rolle, belegtFuer(await belegung(conn, company.id, { jetzt }), rolle));
      const id = ulid();
      const z = {
        id, company_id: company.id, email, role: rolle, token_hash: sha256(token), invited_by: request.konto.user.id,
        locale, created_at: jetzt, expires_at: new Date(jetzt.getTime() + EINLADUNG_DAUER_MS),
      };
      await conn.query(
        `INSERT INTO company_invites (id, company_id, email, role, token_hash, invited_by, locale, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [z.id, z.company_id, z.email, z.role, z.token_hash, z.invited_by, z.locale, z.created_at, z.expires_at]);
      await protokoll(conn, request, company.id, 'team.eingeladen', id, { email, role: rolle }, 'company_invite');
      return { einladung: z, firma: f };
    });
    const mailGesendet = await sendeEinladung(request, { email, locale, token, rolle, firma: firma.name });
    // Link nur in dieser Antwort an den Inhaber (zum Kopieren, z. B. wenn die Mail nicht ankommt). Gespeichert
    // ist weiter nur der Hash des Tokens: später lässt sich der Link nicht mehr abrufen, nur neu erzeugen (erneut).
    return reply.code(201).send({ einladung: { ...einladungAusgabe(einladung), mailGesendet, link: einladungsLink(request, token) } });
  });

  // DELETE /api/team/einladungen/:id
  app.delete('/api/team/einladungen/:id', routenOpts(null, requireKonto), async (request) => {
    nurInhaber(request);
    const { id } = request.params;
    if (!ULID_MUSTER.test(id)) throw NICHT_GEFUNDEN();
    const companyId = request.konto.company.id;
    await inTransaktion(pool, async (conn) => {
      const [r] = await conn.query(
        `UPDATE company_invites SET revoked_at = ?
          WHERE id = ? AND company_id = ? AND accepted_at IS NULL AND revoked_at IS NULL`,
        [new Date(), id, companyId]);
      if (!r.affectedRows) throw NICHT_GEFUNDEN();
      await protokoll(conn, request, companyId, 'team.einladung_zurueckgezogen', id, null, 'company_invite');
    });
    return { ok: true };
  });

  // POST /api/team/einladungen/:id/erneut (neuer Token, neue Frist, neue Mail)
  app.post('/api/team/einladungen/:id/erneut', routenOpts(null, requireKonto), async (request) => {
    nurInhaber(request);
    const { id } = request.params;
    if (!ULID_MUSTER.test(id)) throw NICHT_GEFUNDEN();
    const { company } = request.konto;
    drossle('einladen', `firma:${company.id}`);
    const token = neuerToken();
    const jetzt = new Date();
    const { z, firma } = await inTransaktion(pool, async (conn) => {
      const f = await firmaSperren(conn, company.id);
      const [zeilen] = await conn.query(
        `SELECT * FROM company_invites WHERE id = ? AND company_id = ? AND accepted_at IS NULL AND revoked_at IS NULL FOR UPDATE`,
        [id, company.id]);
      const e = zeilen[0];
      if (!e) throw NICHT_GEFUNDEN();
      pruefeFunktion(f.plan, funktionFuer(e.role));
      // Eine abgelaufene Einladung belegt keinen Platz mehr: Grenze ohne sie prüfen
      pruefeGrenze(e.role, belegtFuer(await belegung(conn, company.id, { ohneEinladung: id, jetzt }), e.role));
      e.expires_at = new Date(jetzt.getTime() + EINLADUNG_DAUER_MS);
      await conn.query('UPDATE company_invites SET token_hash = ?, expires_at = ? WHERE id = ?',
        [sha256(token), e.expires_at, id]);
      await protokoll(conn, request, company.id, 'team.eingeladen', id, { email: e.email, role: e.role, erneut: true }, 'company_invite');
      return { z: e, firma: f };
    });
    const mailGesendet = await sendeEinladung(request, { email: z.email, locale: z.locale, token, rolle: z.role, firma: firma.name });
    return { einladung: { ...einladungAusgabe(z), mailGesendet, link: einladungsLink(request, token) } };
  });

  // PUT /api/team/mitglieder/:userId
  app.put('/api/team/mitglieder/:userId', routenOpts(SCHEMAS.rolle, requireKonto), async (request) => {
    pruefeValidierung(request);
    nurInhaber(request);
    const { userId } = request.params;
    if (!ULID_MUSTER.test(userId)) throw NICHT_GEFUNDEN();
    const { company, user } = request.konto;
    if (userId === user.id) throw anfragefehler(409, 'not_self', 'Deine eigene Rolle kannst du nicht ändern.');
    const rolle = request.body.role;
    const ergebnis = await inTransaktion(pool, async (conn) => {
      const f = await firmaSperren(conn, company.id);
      const [zeilen] = await conn.query(
        'SELECT role FROM company_members WHERE company_id = ? AND user_id = ? FOR UPDATE', [company.id, userId]);
      const m = zeilen[0];
      if (!m) throw NICHT_GEFUNDEN();
      if (m.role === 'owner') throw anfragefehler(409, 'owner_fixed', 'Die Rolle des Inhabers lässt sich nicht ändern.');
      if (m.role === rolle) return { userId, role: rolle };
      pruefeFunktion(f.plan, funktionFuer(rolle));
      pruefeGrenze(rolle, belegtFuer(await belegung(conn, company.id), rolle));
      await conn.query('UPDATE company_members SET role = ? WHERE company_id = ? AND user_id = ?', [rolle, company.id, userId]);
      await protokoll(conn, request, company.id, 'team.rolle', userId, { vorher: m.role, nachher: rolle }, 'user');
      return { userId, role: rolle };
    });
    return { mitglied: ergebnis };
  });

  // DELETE /api/team/mitglieder/:userId (Inhaber entfernt andere, alle anderen dürfen sich selbst entfernen)
  app.delete('/api/team/mitglieder/:userId', routenOpts(null, requireKonto), async (request) => {
    const { userId } = request.params;
    if (!ULID_MUSTER.test(userId)) throw NICHT_GEFUNDEN();
    const { company, user } = request.konto;
    const selbst = userId === user.id;
    if (selbst && company.role === 'owner') {
      throw anfragefehler(409, 'owner_cannot_leave', 'Als Inhaber kannst du deine Firma nicht verlassen.');
    }
    if (!selbst) nurInhaber(request);
    await inTransaktion(pool, async (conn) => {
      await firmaSperren(conn, company.id);
      const [zeilen] = await conn.query(
        'SELECT role FROM company_members WHERE company_id = ? AND user_id = ? FOR UPDATE', [company.id, userId]);
      const m = zeilen[0];
      if (!m) throw NICHT_GEFUNDEN();
      if (m.role === 'owner') throw anfragefehler(409, 'owner_fixed', 'Der Inhaber lässt sich nicht entfernen.');
      await conn.query('DELETE FROM company_members WHERE company_id = ? AND user_id = ?', [company.id, userId]);
      // In laufenden Sitzungen der Person ist diese Firma nicht mehr gewählt
      await conn.query('UPDATE sessions SET active_company_id = NULL WHERE user_id = ? AND active_company_id = ?',
        [userId, company.id]);
      await protokoll(conn, request, company.id, 'team.entfernt', userId, { role: m.role, selbst }, 'user');
    });
    return { ok: true };
  });

  // POST /api/team/alle-entfernen { firmen?: [companyId] } → { firmen: [{ id, entfernt, einladungen }] }
  // Ein Schritt für „Konto löschen“, wenn eigene Firmen noch Teammitglieder haben (Löschplan modus 'blockiert'):
  // entfernt alle Personen außer dem Inhaber und zieht offene Einladungen zurück. Ohne firmen gilt die aktive Firma.
  // Nur Firmen, deren Inhaber die anfragende Person ist. Rechnungen und Daten der Firma bleiben.
  app.post('/api/team/alle-entfernen', routenOpts(SCHEMAS.alleEntfernen, requireAnmeldung), async (request) => {
    pruefeValidierung(request);
    const userId = request.konto.user.id;
    const ids = Array.isArray(request.body?.firmen) && request.body.firmen.length
      ? request.body.firmen : [request.konto.company?.id].filter(Boolean);
    if (!ids.length || ids.some((id) => !ULID_MUSTER.test(id))) throw NICHT_GEFUNDEN();
    const [eigene] = await pool.query(
      "SELECT company_id FROM company_members WHERE user_id = ? AND role = 'owner' AND company_id IN (?)", [userId, ids]);
    if (eigene.length !== ids.length) throw NUR_INHABER();
    const jetzt = new Date();
    const ergebnis = [];
    for (const companyId of ids) {
      ergebnis.push(await inTransaktion(pool, async (conn) => {
        await firmaSperren(conn, companyId);
        const [personen] = await conn.query(
          "SELECT user_id, role FROM company_members WHERE company_id = ? AND role <> 'owner' FOR UPDATE", [companyId]);
        const weg = personen.map((p) => p.user_id);
        if (weg.length) {
          await conn.query("DELETE FROM company_members WHERE company_id = ? AND role <> 'owner'", [companyId]);
          await conn.query('UPDATE sessions SET active_company_id = NULL WHERE user_id IN (?) AND active_company_id = ?',
            [weg, companyId]);
        }
        const [e] = await conn.query(
          'UPDATE company_invites SET revoked_at = ? WHERE company_id = ? AND accepted_at IS NULL AND revoked_at IS NULL',
          [jetzt, companyId]);
        await protokoll(conn, request, companyId, 'team.alle_entfernt', companyId,
          { personen: personen.map((p) => ({ userId: p.user_id, role: p.role })), einladungen: e.affectedRows }, 'company');
        return { id: companyId, entfernt: weg.length, einladungen: e.affectedRows };
      }));
    }
    return { firmen: ergebnis };
  });

  // ---------- Einladung (öffentlich bzw. angemeldet) ----------

  // GET /api/team/einladung/:token (ohne Anmeldung)
  app.get('/api/team/einladung/:token', async (request) => {
    drossle('ansehen', `ip:${request.ip}`);
    const z = await offeneEinladung(pool, request.params.token);
    const [u] = await pool.query('SELECT 1 FROM users WHERE email = ?', [z.email]);
    return { firma: z.firma_name, rolle: z.role, email: z.email, kontoVorhanden: Boolean(u[0]), laeuftAb: iso(z.expires_at) };
  });

  // POST /api/team/einladung/annehmen (angemeldet, E-Mail muss passen)
  app.post('/api/team/einladung/annehmen', routenOpts(SCHEMAS.annehmen, requireAnmeldung), async (request) => {
    pruefeValidierung(request);
    const { user } = request.konto;
    drossle('annehmen', `ip:${request.ip}`, `user:${user.id}`);
    const jetzt = new Date();
    const firma = await inTransaktion(pool, async (conn) => {
      const z = await offeneEinladung(conn, request.body.token, { sperren: true });
      if (normalisiereEmail(user.email) !== z.email) {
        throw anfragefehler(403, 'invite_email_mismatch',
          `Diese Einladung ging an ${z.email}. Bitte melde dich mit dieser Adresse an.`, { email: z.email });
      }
      const [schon] = await conn.query('SELECT 1 FROM company_members WHERE company_id = ? AND user_id = ?', [z.company_id, user.id]);
      if (schon[0]) throw anfragefehler(409, 'already_member', 'Du bist schon in diesem Team.');
      await conn.query('INSERT INTO company_members (company_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
        [z.company_id, user.id, z.role, jetzt]);
      await conn.query('UPDATE company_invites SET accepted_at = ?, accepted_by = ? WHERE id = ?', [jetzt, user.id, z.id]);
      // Die Einladung kam an diese Adresse: damit ist sie bestätigt
      if (!user.emailVerified) {
        await conn.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?', [jetzt, user.id]);
      }
      if (request.kontoSitzung) {
        await conn.query('UPDATE sessions SET active_company_id = ? WHERE id = ? AND user_id = ?',
          [z.company_id, request.kontoSitzung, user.id]);
      }
      await protokollSchreiben(conn, {
        companyId: z.company_id, userId: user.id, action: 'team.beigetreten', entity: 'company_invite', entityId: z.id,
        details: { role: z.role },
      });
      return { id: z.company_id, name: z.firma_name, plan: z.firma_plan, role: z.role };
    });
    const sitzungsToken = leseCookies(request.headers.cookie)[COOKIE];
    return { konto: await kontoMitFirma(sitzungsToken, user, firma) };
  });

  // POST /api/team/einladung/registrieren (neues Konto mit der eingeladenen Adresse, ohne eigene Firma)
  app.post('/api/team/einladung/registrieren', routenOpts(SCHEMAS.registrieren), async (request, reply) => {
    pruefeValidierung(request);
    drossle('registrieren', `ip:${request.ip}`);
    if (!passwortLaengeOk(request.body.passwort)) {
      throw anfragefehler(400, 'weak_password', `Das Passwort muss mindestens 10 und höchstens ${PASSWORT_MAX} Zeichen lang sein.`);
    }
    if (passwortZuBekannt(request.body.passwort)) {
      throw anfragefehler(400, 'common_password', 'Dieses Passwort ist zu bekannt. Wähl bitte ein anderes.');
    }
    const zustimmung = pruefeZustimmung(request.body);
    // Token vor dem teuren Hash prüfen (ohne Sperre); in der Transaktion noch einmal
    const vorab = await offeneEinladung(pool, request.body.token);
    drossle('registrierenGesamt', 'gesamt');
    const hash = await hashPasswort(request.body.passwort);
    const jetzt = new Date();
    const { user, firma } = await inTransaktion(pool, async (conn) => {
      const z = await offeneEinladung(conn, request.body.token, { sperren: true });
      if (z.id !== vorab.id) throw EINLADUNG_UNGUELTIG();
      const [vorhanden] = await conn.query('SELECT 1 FROM users WHERE email = ?', [z.email]);
      const kontoDa = () => anfragefehler(409, 'account_exists',
        'Zu dieser Adresse gibt es schon ein Konto. Bitte melde dich an und nimm die Einladung dann an.');
      if (vorhanden[0]) throw kontoDa();
      const locale = spracheAus(request.body.sprache) ?? z.locale ?? 'de';
      const u = { id: ulid(), email: z.email, locale };
      try {
        await conn.query('INSERT INTO users (id, email, email_verified_at, password_hash, locale) VALUES (?, ?, ?, ?, ?)',
          [u.id, u.email, jetzt, hash, locale]);
      } catch (err) {
        if (err?.code === 'ER_DUP_ENTRY') throw kontoDa();
        throw err;
      }
      await conn.query('INSERT INTO company_members (company_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
        [z.company_id, u.id, z.role, jetzt]);
      await conn.query('UPDATE company_invites SET accepted_at = ?, accepted_by = ? WHERE id = ?', [jetzt, u.id, z.id]);
      await protokollSchreiben(conn, {
        companyId: z.company_id, userId: u.id, action: 'team.beigetreten', entity: 'company_invite', entityId: z.id,
        details: { role: z.role, neuesKonto: true, locale, ...zustimmung },
      });
      return { user: u, firma: { id: z.company_id, name: z.firma_name, plan: z.firma_plan, role: z.role } };
    });
    const token = await erstelleSitzung(pool, user.id, { ip: request.ip, userAgent: request.headers['user-agent'] });
    await pool.query('UPDATE sessions SET active_company_id = ? WHERE id = ?', [firma.id, sha256(token)]);
    setzeCookie(reply, token);
    return reply.code(201).send({ konto: await kontoMitFirma(token, user, firma) });
  });
}
teamPlugin[Symbol.for('skip-override')] = true;

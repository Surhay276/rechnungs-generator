// Datenschutz-Plugin: „Meine Daten herunterladen“ (Art. 15, Art. 20 DSGVO) und „Konto löschen“
// (Art. 17 DSGVO) unter /api/konto/. CSRF prüft das Konto-Plugin für alle schreibenden /api/-Anfragen,
// die Rollen-Sperre nimmt /api/konto/ aus (auch Steuerberater dürfen ihr eigenes Konto löschen).
//
// Registrierung im Koordinator (server/app.js) nach kontoPlugin, nur mit Datenbank:
//   await app.register(datenschutzPlugin, { pool, production });
import { anfragefehler } from '../lib/fehler.js';
import { requireAnmeldung } from '../auth/guard.js';
import { pruefePasswort } from '../auth/passwort.js';
import { baueCookie } from '../auth/cookies.js';
import { cookieName } from '../auth/index.js';
import { erstelleDrossel } from '../auth/drossel.js';
import { sammleDaten, loeschPlan, kontoLoeschen, firmaPlan, firmaLoeschen, firmaStilllegen } from './daten.js';
import { entferneAktiveFirma } from '../auth/sitzungen.js';
import { aboBeenden as aboBeendenStandard } from '../abo/index.js';
import { sha256 } from '../lib/ids.js';
import { randomInt } from 'node:crypto';
import { kontoLoeschenCodeMail, kontoGeloeschtMail } from '../mail/vorlagen.js';

const MINUTE = 60 * 1000;
export const DROSSEL_STANDARD = Object.freeze({
  export: { limit: 10, fensterMs: 60 * MINUTE },
  loeschen: { limit: 5, fensterMs: 15 * MINUTE },
  loeschCode: { limit: 5, fensterMs: 60 * MINUTE },
  firmaLoeschen: { limit: 10, fensterMs: 15 * MINUTE },
});

const FIRMA_ID = /^[0-9A-Za-z]{1,64}$/;

/** Konto löschen, Schritt 1: Passwort prüfen, Code per E-Mail. */
const SCHEMA_LOESCH_CODE = {
  body: {
    type: 'object',
    additionalProperties: false,
    propertyNames: { enum: ['passwort', 'archivExportiert'] },
    properties: { passwort: { type: 'string', maxLength: 1024 }, archivExportiert: { type: 'boolean' } },
    required: ['passwort'],
  },
};
/** Konto löschen, Schritt 2: Code aus der E-Mail. */
const SCHEMA_KONTO_LOESCHEN = {
  body: {
    type: 'object',
    additionalProperties: false,
    propertyNames: { enum: ['code', 'archivExportiert'] },
    properties: { code: { type: 'string', maxLength: 16 }, archivExportiert: { type: 'boolean' } },
    required: ['code'],
  },
};
export const LOESCH_CODE_DAUER_MS = 15 * 60 * 1000;
const codeHash = (userId, code) => sha256(`${userId}:${code}`);

const SCHEMA_LOESCHEN = {
  body: {
    type: 'object',
    additionalProperties: false,
    propertyNames: { enum: ['passwort', 'archivExportiert'] },
    properties: { passwort: { type: 'string', maxLength: 1024 }, archivExportiert: { type: 'boolean' } },
    required: ['passwort'],
  },
};

/** Dateiname für den Export, z. B. saldwell-meine-daten-2026-12-05.json */
export const exportDateiname = (jetzt = new Date()) => `saldwell-meine-daten-${jetzt.toISOString().slice(0, 10)}.json`;

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool, production?: boolean, drossel?: object, uhr?: () => Date,
 *           aboBeenden?: (pool, userId) => Promise<unknown> }} opts
 *   aboBeenden: beendet beim Löschen ein laufendes Stripe-Abo sofort (Standard: server/abo/index.js, ohne
 *   STRIPE_SECRET_KEY ein No-op)
 */
export async function datenschutzPlugin(app, opts = {}) {
  const { pool, production = false, mailer = null } = opts;
  const uhr = opts.uhr ?? (() => new Date());
  const aboBeenden = opts.aboBeenden ?? ((p, userId) => aboBeendenStandard(p, userId));
  const COOKIE = cookieName(production);
  const konfig = { ...DROSSEL_STANDARD, ...(opts.drossel || {}) };
  const drosseln = Object.fromEntries(Object.entries(konfig).map(([k, v]) => [k, erstelleDrossel(v)]));
  const drossle = (name, schluessel) => {
    if (!drosseln[name].versuch(schluessel)) {
      throw anfragefehler(429, 'rate_limited', 'Zu viele Versuche. Bitte warte etwas und versuche es erneut.');
    }
  };

  // GET /api/konto/datenexport: alle Daten als JSON-Datei
  app.get('/api/konto/datenexport', { preHandler: requireAnmeldung }, async (request, reply) => {
    const userId = request.konto.user.id;
    drossle('export', `user:${userId}`);
    const jetzt = uhr();
    const daten = await sammleDaten(pool, userId, { jetzt });
    if (!daten) throw anfragefehler(401, 'auth_required', 'Bitte melde dich an.');
    await pool.query(
      'INSERT INTO audit_log (company_id, user_id, action, entity, entity_id, created_at, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [null, userId, 'konto.datenexport', 'user', userId, jetzt, null],
    );
    reply.header('Content-Disposition', `attachment; filename="${exportDateiname(jetzt)}"`);
    return reply.type('application/json; charset=utf-8').send(JSON.stringify(daten, null, 2));
  });

  // GET /api/konto/loeschen: was beim Löschen passiert (ändert nichts)
  app.get('/api/konto/loeschen', { preHandler: requireAnmeldung }, async (request) => {
    const plan = await loeschPlan(pool, request.konto.user.id);
    return plan;
  });

  /** Prüft, ob gelöscht werden darf (Team, Archiv); wirft sonst 409. */
  function pruefeLoeschPlan(plan, archivExportiert) {
    if (plan.blockiert) {
      throw anfragefehler(409, 'team_active',
        'In deiner Firma arbeiten noch andere Personen. Entferne sie zuerst unter Team, dann kannst du dein Konto löschen.',
        { firmen: plan.firmen.filter((f) => f.modus === 'blockiert').map((f) => ({ id: f.id, name: f.name, mitglieder: f.mitglieder })) });
    }
    if (plan.archiv && archivExportiert !== true) {
      throw anfragefehler(409, 'archive_export_required',
        'Du musst deine Rechnungen aufbewahren. Lade zuerst dein Archiv herunter und bestätige das.',
        { firmen: plan.firmen.filter((f) => f.modus === 'aufbewahren').map((f) => ({ id: f.id, name: f.name, aufbewahrenBis: f.aufbewahrenBis })) });
    }
  }

  // POST /api/konto/loeschen/code: { passwort, archivExportiert? } → { ok, email }
  // Schritt 1: Passwort prüfen, dann einen sechsstelligen Code an die Konto-Adresse schicken (15 min).
  app.post('/api/konto/loeschen/code', {
    preHandler: requireAnmeldung, schema: SCHEMA_LOESCH_CODE, attachValidation: true, bodyLimit: 4 * 1024,
  }, async (request) => {
    if (request.validationError) throw anfragefehler(400, 'invalid_request', 'Die Anfrage ist ungültig.');
    const userId = request.konto.user.id;
    drossle('loeschen', `user:${userId}`);
    const [z] = await pool.query('SELECT email, locale, password_hash FROM users WHERE id = ? AND deleted_at IS NULL', [userId]);
    if (!z[0] || !(await pruefePasswort(request.body.passwort, z[0].password_hash))) {
      throw anfragefehler(401, 'wrong_password', 'Das Passwort stimmt nicht.');
    }
    pruefeLoeschPlan(await loeschPlan(pool, userId), request.body.archivExportiert);
    if (!mailer) throw anfragefehler(503, 'mail_unavailable', 'Der E-Mail-Versand ist gerade nicht möglich. Bitte versuche es später.');
    drossle('loeschCode', `user:${userId}`);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const jetzt = uhr();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      // Nur der neueste Code gilt
      await conn.query("UPDATE email_tokens SET used_at = ? WHERE user_id = ? AND purpose = 'account_delete' AND used_at IS NULL",
        [jetzt, userId]);
      await conn.query("INSERT INTO email_tokens (token_hash, user_id, purpose, created_at, expires_at) VALUES (?, ?, 'account_delete', ?, ?)",
        [codeHash(userId, code), userId, jetzt, new Date(jetzt.getTime() + LOESCH_CODE_DAUER_MS)]);
      await conn.commit();
    } catch (err) {
      try { await conn.rollback(); } catch { /* egal */ }
      throw err;
    } finally {
      conn.release();
    }
    try {
      await mailer.send({ to: z[0].email, ...kontoLoeschenCodeMail({ locale: z[0].locale, code }) });
    } catch (err) {
      request.log.error({ err }, 'Lösch-Code: E-Mail-Versand fehlgeschlagen');
      throw anfragefehler(503, 'mail_failed', 'Die E-Mail mit dem Code konnte nicht gesendet werden. Bitte versuche es gleich noch einmal.');
    }
    return { ok: true, email: z[0].email };
  });

  // POST /api/konto/loeschen: { code, archivExportiert? }
  // Schritt 2: Code aus der E-Mail prüfen, dann endgültig löschen.
  app.post('/api/konto/loeschen', {
    preHandler: requireAnmeldung, schema: SCHEMA_KONTO_LOESCHEN, attachValidation: true, bodyLimit: 4 * 1024,
  }, async (request, reply) => {
    if (request.validationError) throw anfragefehler(400, 'invalid_request', 'Die Anfrage ist ungültig.');
    const userId = request.konto.user.id;
    drossle('loeschen', `user:${userId}`);
    const code = String(request.body.code).replace(/\s/g, '');

    const conn = await pool.getConnection();
    let ergebnis;
    let empfaenger = null;
    try {
      await conn.beginTransaction();
      const [[t]] = await conn.query(
        "SELECT expires_at, used_at FROM email_tokens WHERE token_hash = ? AND user_id = ? AND purpose = 'account_delete' FOR UPDATE",
        [codeHash(userId, code), userId]);
      if (!/^\d{6}$/.test(code) || !t || t.used_at || new Date(t.expires_at).getTime() <= uhr().getTime()) {
        throw anfragefehler(400, 'invalid_code', 'Der Code stimmt nicht oder ist abgelaufen.');
      }
      pruefeLoeschPlan(await loeschPlan(conn, userId, { sperren: true }), request.body.archivExportiert);
      // Laufendes Abo bei Stripe sofort beenden, erst nach allen Prüfungen und vor dem Löschen. Schlägt Stripe fehl,
      // bleibt das Konto (Rollback), damit nicht ein gelöschtes Konto weiter bezahlt.
      await aboBeenden(pool, userId);
      // Adresse vor dem Löschen merken (danach gibt es sie nicht mehr): für die Abschlussmail
      [[empfaenger]] = await conn.query('SELECT email, locale FROM users WHERE id = ?', [userId]);
      ergebnis = await kontoLoeschen(conn, userId, { jetzt: uhr() });
      await conn.commit();
    } catch (err) {
      try { await conn.rollback(); } catch { /* Verbindung ggf. kaputt */ }
      throw err;
    } finally {
      conn.release();
    }
    reply.header('Set-Cookie', baueCookie(COOKIE, '', {
      maxAge: 0, httpOnly: true, secure: production, sameSite: 'Lax', path: '/',
    }));
    // Abschlussmail (gelöscht bzw. Zugang gelöscht, Archiv gesperrt). Ein Versandfehler ändert nichts mehr.
    if (mailer && empfaenger?.email) {
      Promise.resolve()
        .then(() => mailer.send({ to: empfaenger.email, ...kontoGeloeschtMail({ locale: empfaenger.locale, modus: ergebnis.modus }) }))
        .catch((err) => request.log.error({ err }, 'Abschlussmail nach dem Löschen fehlgeschlagen'));
    }
    return { ok: true, ...ergebnis };
  });

  // ---------- Einzelne Firma löschen (Einstellungen > Firmen) ----------
  // Nur der Inhaber. Mit Team: erst die Mitglieder entfernen. Die einzige eigene Firma bleibt
  // (dafür gibt es „Konto löschen“). Mit GoBD-Archiv: Archiv bleibt aufbewahrt (firmaStilllegen),
  // vorher muss die Person bestätigen, dass sie es heruntergeladen hat.

  /** Plan für eine Firma der Person; null, wenn sie dort nicht Inhaber ist. */
  async function einzelPlan(db, userId, companyId, { sperren = false } = {}) {
    const fu = sperren ? ' FOR UPDATE' : '';
    const [[f]] = await db.query(
      `SELECT c.id, c.name FROM company_members m JOIN companies c ON c.id = m.company_id
        WHERE m.company_id = ? AND m.user_id = ? AND m.role = 'owner'${fu}`, [companyId, userId]);
    if (!f) return null;
    const [[{ n }]] = await db.query(
      "SELECT COUNT(*) AS n FROM company_members WHERE user_id = ? AND role = 'owner'", [userId]);
    const plan = await firmaPlan(db, companyId, userId);
    if (Number(n) <= 1 && plan.modus !== 'blockiert') plan.modus = 'letzte';
    return { id: f.id, name: f.name, ...plan };
  }

  const firmaId = (request) => {
    const id = request.params?.id;
    if (typeof id !== 'string' || !FIRMA_ID.test(id)) throw anfragefehler(404, 'not_found', 'Diese Firma gibt es nicht.');
    return id;
  };
  const nichtGefunden = () => anfragefehler(404, 'not_found', 'Diese Firma gibt es nicht oder du bist dort nicht Inhaber.');

  // GET /api/firmen/:id/loeschen: was beim Löschen passiert (ändert nichts)
  app.get('/api/firmen/:id/loeschen', { preHandler: requireAnmeldung }, async (request) => {
    const plan = await einzelPlan(pool, request.konto.user.id, firmaId(request));
    if (!plan) throw nichtGefunden();
    return plan;
  });

  // POST /api/firmen/:id/loeschen: { passwort, archivExportiert? } → { ok, modus, konto-Hinweis }
  app.post('/api/firmen/:id/loeschen', {
    preHandler: requireAnmeldung, schema: SCHEMA_LOESCHEN, attachValidation: true, bodyLimit: 4 * 1024,
  }, async (request) => {
    if (request.validationError) throw anfragefehler(400, 'invalid_request', 'Die Anfrage ist ungültig.');
    const userId = request.konto.user.id;
    const companyId = firmaId(request);
    drossle('firmaLoeschen', `user:${userId}`);
    const [z] = await pool.query('SELECT password_hash FROM users WHERE id = ? AND deleted_at IS NULL', [userId]);
    if (!z[0] || !(await pruefePasswort(request.body.passwort, z[0].password_hash))) {
      throw anfragefehler(401, 'wrong_password', 'Das Passwort stimmt nicht.');
    }
    const conn = await pool.getConnection();
    let ergebnis;
    try {
      await conn.beginTransaction();
      await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);
      const plan = await einzelPlan(conn, userId, companyId, { sperren: true });
      if (!plan) throw nichtGefunden();
      if (plan.modus === 'blockiert') {
        throw anfragefehler(409, 'team_active',
          'In dieser Firma arbeiten noch andere Personen. Entferne sie zuerst unter Team.', { mitglieder: plan.mitglieder });
      }
      if (plan.modus === 'letzte') {
        throw anfragefehler(409, 'last_company',
          'Das ist deine einzige Firma. Wenn du sie nicht mehr brauchst, lösch dein Konto.');
      }
      if (plan.modus === 'aufbewahren' && request.body.archivExportiert !== true) {
        throw anfragefehler(409, 'archive_export_required',
          'Du musst die Rechnungen dieser Firma aufbewahren. Lade zuerst das Archiv herunter und bestätige das.',
          { aufbewahrenBis: plan.aufbewahrenBis });
      }
      const jetzt = uhr();
      if (plan.modus === 'aufbewahren') await firmaStilllegen(conn, companyId, userId, jetzt);
      else await firmaLoeschen(conn, companyId);
      await entferneAktiveFirma(conn, userId, companyId);
      await conn.query(
        'INSERT INTO audit_log (company_id, user_id, action, entity, entity_id, created_at, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [null, userId, plan.modus === 'aufbewahren' ? 'firma.archiviert' : 'firma.geloescht', 'company', companyId, jetzt,
          JSON.stringify({ aufbewahrenBis: plan.aufbewahrenBis })],
      );
      ergebnis = { modus: plan.modus === 'aufbewahren' ? 'aufbewahrt' : 'geloescht', aufbewahrenBis: plan.aufbewahrenBis };
      await conn.commit();
    } catch (err) {
      try { await conn.rollback(); } catch { /* Verbindung ggf. kaputt */ }
      throw err;
    } finally {
      conn.release();
    }
    return { ok: true, ...ergebnis };
  });

  // POST /api/konto/firmen/:id/verlassen → { ok }: Mitarbeiter oder Steuerberater verlässt eine fremde Firma.
  // Unter /api/konto/, damit die Rollen-Sperre auch Steuerberater (nur lesend) gehen lässt.
  // Der Inhaber kann seine Firma nicht verlassen, nur löschen. Die Daten der Firma bleiben unberührt.
  app.post('/api/konto/firmen/:id/verlassen', { preHandler: requireAnmeldung, bodyLimit: 1024 }, async (request) => {
    const userId = request.konto.user.id;
    const companyId = firmaId(request);
    drossle('firmaLoeschen', `user:${userId}`);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[m]] = await conn.query(
        'SELECT role FROM company_members WHERE company_id = ? AND user_id = ? FOR UPDATE', [companyId, userId]);
      if (!m) throw anfragefehler(404, 'not_found', 'Diese Firma gibt es nicht oder du gehörst nicht dazu.');
      if (m.role === 'owner') {
        throw anfragefehler(409, 'owner_cannot_leave', 'Als Inhaber kannst du die Firma nicht verlassen, nur löschen.');
      }
      await conn.query('DELETE FROM company_members WHERE company_id = ? AND user_id = ?', [companyId, userId]);
      await entferneAktiveFirma(conn, userId, companyId);
      await conn.query(
        'INSERT INTO audit_log (company_id, user_id, action, entity, entity_id, created_at, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [companyId, userId, 'firma.verlassen', 'company', companyId, uhr(), JSON.stringify({ rolle: m.role })],
      );
      await conn.commit();
    } catch (err) {
      try { await conn.rollback(); } catch { /* Verbindung ggf. kaputt */ }
      throw err;
    } finally {
      conn.release();
    }
    return { ok: true };
  });
}

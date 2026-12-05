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
import { sammleDaten, loeschPlan, kontoLoeschen, firmaEntfernen } from './daten.js';

const MINUTE = 60 * 1000;
export const DROSSEL_STANDARD = Object.freeze({
  export: { limit: 10, fensterMs: 60 * MINUTE },
  loeschen: { limit: 5, fensterMs: 15 * MINUTE },
});

const SCHEMA_LOESCHEN = {
  body: {
    type: 'object',
    additionalProperties: false,
    propertyNames: { enum: ['passwort', 'archivExportiert'] },
    properties: { passwort: { type: 'string', maxLength: 1024 }, archivExportiert: { type: 'boolean' } },
    required: ['passwort'],
  },
};

const FIRMA_FEHLER = {
  not_found: [404, 'Diese Firma gibt es nicht oder du gehörst nicht dazu.'],
  last_company: [409, 'Das ist deine einzige Firma. Ändere ihre Angaben unter Firma oder lösche dein ganzes Konto.'],
  team_active: [409, 'In dieser Firma arbeiten noch andere Personen. Entferne sie zuerst unter Team.'],
  archive_export_required: [409, 'Du musst die Rechnungen dieser Firma aufbewahren. Lade zuerst das Archiv herunter und bestätige das.'],
};

/** Dateiname für den Export, z. B. saldwell-meine-daten-2026-12-05.json */
export const exportDateiname = (jetzt = new Date()) => `saldwell-meine-daten-${jetzt.toISOString().slice(0, 10)}.json`;

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool, production?: boolean, drossel?: object, uhr?: () => Date }} opts
 */
export async function datenschutzPlugin(app, opts = {}) {
  const { pool, production = false } = opts;
  const uhr = opts.uhr ?? (() => new Date());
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

  // POST /api/konto/firmen/:id/loeschen { passwort, archivExportiert? }: eine Firma löschen (Inhaber)
  // oder verlassen (Mitarbeit, Steuerberater). Unter /api/konto/, damit auch Steuerberater gehen können.
  app.post('/api/konto/firmen/:id/loeschen', {
    preHandler: requireAnmeldung, schema: SCHEMA_LOESCHEN, attachValidation: true, bodyLimit: 4 * 1024,
  }, async (request) => {
    if (request.validationError) throw anfragefehler(400, 'invalid_request', 'Die Anfrage ist ungültig.');
    const companyId = String(request.params.id ?? '');
    if (!companyId || companyId.length > 64) throw anfragefehler(404, 'not_found', FIRMA_FEHLER.not_found[1]);
    const userId = request.konto.user.id;
    drossle('loeschen', `user:${userId}`);
    const [z] = await pool.query('SELECT password_hash FROM users WHERE id = ? AND deleted_at IS NULL', [userId]);
    if (!z[0] || !(await pruefePasswort(request.body.passwort, z[0].password_hash))) {
      throw anfragefehler(401, 'wrong_password', 'Das Passwort stimmt nicht.');
    }
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const ergebnis = await firmaEntfernen(conn, userId, companyId, {
        archivExportiert: request.body.archivExportiert === true, jetzt: uhr(),
      });
      await conn.commit();
      return { ok: true, ...ergebnis };
    } catch (err) {
      try { await conn.rollback(); } catch { /* Verbindung ggf. kaputt */ }
      const bekannt = FIRMA_FEHLER[err?.code];
      if (bekannt && !err.statusCode) throw anfragefehler(bekannt[0], err.code, bekannt[1], err.extra);
      throw err;
    } finally {
      conn.release();
    }
  });

  // POST /api/konto/loeschen: { passwort, archivExportiert? }
  app.post('/api/konto/loeschen', {
    preHandler: requireAnmeldung, schema: SCHEMA_LOESCHEN, attachValidation: true, bodyLimit: 4 * 1024,
  }, async (request, reply) => {
    if (request.validationError) throw anfragefehler(400, 'invalid_request', 'Die Anfrage ist ungültig.');
    const userId = request.konto.user.id;
    drossle('loeschen', `user:${userId}`);
    const [z] = await pool.query('SELECT password_hash FROM users WHERE id = ? AND deleted_at IS NULL', [userId]);
    if (!z[0] || !(await pruefePasswort(request.body.passwort, z[0].password_hash))) {
      throw anfragefehler(401, 'wrong_password', 'Das Passwort stimmt nicht.');
    }

    const conn = await pool.getConnection();
    let ergebnis;
    try {
      await conn.beginTransaction();
      const plan = await loeschPlan(conn, userId, { sperren: true });
      if (plan.blockiert) {
        throw anfragefehler(409, 'team_active',
          'In deiner Firma arbeiten noch andere Personen. Entferne sie zuerst unter Team, dann kannst du dein Konto löschen.',
          { firmen: plan.firmen.filter((f) => f.modus === 'blockiert').map((f) => ({ id: f.id, name: f.name, mitglieder: f.mitglieder })) });
      }
      if (plan.archiv && request.body.archivExportiert !== true) {
        throw anfragefehler(409, 'archive_export_required',
          'Du musst deine Rechnungen aufbewahren. Lade zuerst dein Archiv herunter und bestätige das.',
          { firmen: plan.firmen.filter((f) => f.modus === 'aufbewahren').map((f) => ({ id: f.id, name: f.name, aufbewahrenBis: f.aufbewahrenBis })) });
      }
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
    return { ok: true, ...ergebnis };
  });
}

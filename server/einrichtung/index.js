// Einrichtung nach der Registrierung (Konto-Onboarding):
//   GET /api/konto/einrichtung  → { schritte: [{ key, erledigt, optional }], ausgeblendet, fertig }
//   PUT /api/konto/einrichtung  Body { erledigt?: [keys], ausgeblendet?: bool, gestartet?: true, uebernahme?: 'ja'|'nein' }
// Beide nur angemeldet mit bestätigter E-Mail (requireKonto). CSRF prüft das Konto-Plugin für alle
// schreibenden /api/-Anfragen. Der Stand gehört der Person (users.onboarding), die abgeleiteten
// Schritte der aktiven Firma. Logik: schritte.js.
import { requireKonto } from '../auth/guard.js';
import { anfragefehler } from '../lib/fehler.js';
import { jsonLesen } from '../daten/repo.js';
import { SCHLUESSEL, UEBERNAHME_WERTE, aendere, berechneSchritte } from './schritte.js';

export const LIMIT_EINRICHTUNG = 1024;

const PUT_SCHEMA = {
  body: {
    type: 'object',
    additionalProperties: false,
    propertyNames: { enum: ['erledigt', 'ausgeblendet', 'gestartet', 'uebernahme'] },
    properties: {
      erledigt: { type: 'array', maxItems: SCHLUESSEL.length, items: { type: 'string', enum: [...SCHLUESSEL] } },
      ausgeblendet: { type: 'boolean' },
      gestartet: { type: 'boolean', const: true },
      uebernahme: { type: 'string', enum: [...UEBERNAHME_WERTE] },
    },
  },
};

async function ladeStand(pool, userId, companyId) {
  const [[nutzer]] = await pool.query('SELECT onboarding FROM users WHERE id = ?', [userId]);
  const [[firma]] = await pool.query('SELECT settings FROM companies WHERE id = ?', [companyId]);
  const [[erstellt]] = await pool.query(
    "SELECT 1 AS ja FROM invoices WHERE company_id = ? AND status = 'erstellt' LIMIT 1", [companyId]);
  return berechneSchritte({
    settings: jsonLesen(firma?.settings ?? null),
    hatErstellte: Boolean(erstellt),
    gespeichert: jsonLesen(nutzer?.onboarding ?? null),
  });
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool }} opts
 */
export async function einrichtungPlugin(app, { pool }) {
  if (!pool) throw new Error('einrichtungPlugin braucht opts.pool');

  app.get('/api/konto/einrichtung', { preHandler: requireKonto }, async (request) =>
    ladeStand(pool, request.konto.user.id, request.konto.company.id));

  app.put('/api/konto/einrichtung', {
    preHandler: requireKonto, schema: PUT_SCHEMA, attachValidation: true, bodyLimit: LIMIT_EINRICHTUNG,
  }, async (request) => {
    if (request.validationError) throw anfragefehler(400, 'invalid_request', 'Die Anfrage ist ungültig.');
    const userId = request.konto.user.id;
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[z]] = await conn.query('SELECT onboarding FROM users WHERE id = ? FOR UPDATE', [userId]);
      const neu = aendere(jsonLesen(z?.onboarding ?? null), request.body ?? {});
      await conn.query('UPDATE users SET onboarding = ? WHERE id = ?', [JSON.stringify(neu), userId]);
      await conn.commit();
    } catch (err) {
      try { await conn.rollback(); } catch { /* Verbindung ggf. weg */ }
      throw err;
    } finally {
      conn.release();
    }
    return ladeStand(pool, userId, request.konto.company.id);
  });
}

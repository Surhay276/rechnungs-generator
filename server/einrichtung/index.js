// Einrichtung nach der Registrierung (Konto-Onboarding):
//   GET /api/konto/einrichtung  → { schritte: [{ key, erledigt, optional }], ausgeblendet, fertig }
//   PUT /api/konto/einrichtung  Body { erledigt?: [keys], ausgeblendet?: bool, gestartet?: true, uebernahme?: 'ja'|'nein' }
//                               gestartet merkt sich zusätzlich die aktive Firma (companies.einrichtung_gesehen_at)
//   GET /api/konto/ansicht      → { aus: [bereiche], einrichtung: bool }  Ansicht der Übersicht (ansicht.js), steckt
//                                 auch in GET /api/dashboard (ansicht);
//                                 einrichtung = die Karte gibt es für diese Person (Inhaber, noch nicht fertig)
//   PUT /api/konto/ansicht      Body { aus: [bereiche] } → wie GET. 'einrichtung' setzt dasselbe Feld wie das X der Karte.
// Beide nur angemeldet mit bestätigter E-Mail (requireKonto). CSRF prüft das Konto-Plugin für alle
// schreibenden /api/-Anfragen. Der Stand gehört der Person (users.onboarding), die abgeleiteten
// Schritte der aktiven Firma. Logik: schritte.js.
import { requireKonto } from '../auth/guard.js';
import { anfragefehler } from '../lib/fehler.js';
import { jsonLesen } from '../daten/repo.js';
import { SCHLUESSEL, UEBERNAHME_WERTE, aendere, berechneSchritte } from './schritte.js';
import { ANSICHT_BEREICHE, leseAus, setzeAus } from './ansicht.js';
import { firmaGesehen } from './umleitung.js';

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

const ANSICHT_SCHEMA = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['aus'],
    properties: {
      aus: { type: 'array', maxItems: ANSICHT_BEREICHE.length, uniqueItems: true, items: { type: 'string', enum: [...ANSICHT_BEREICHE] } },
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
 * Ansicht der Übersicht für diese Person; die Einrichtung zählt nur für Inhaber, solange sie nicht fertig ist.
 * Auch GET /api/dashboard liefert sie mit (server/dashboard/index.js), damit die Übersicht eine Anfrage spart.
 */
export async function ladeAnsicht(pool, konto) {
  const [[nutzer]] = await pool.query('SELECT onboarding FROM users WHERE id = ?', [konto.user.id]);
  const aus = leseAus(jsonLesen(nutzer?.onboarding ?? null));
  const inhaber = !konto.company?.role || konto.company.role === 'owner';
  const einrichtung = inhaber && !(await ladeStand(pool, konto.user.id, konto.company.id)).fertig;
  return { aus, einrichtung };
}

/** Liest users.onboarding gesperrt, ändert und schreibt zurück (eine Transaktion). */
async function aendereGespeichert(pool, userId, aenderung) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[z]] = await conn.query('SELECT onboarding FROM users WHERE id = ? FOR UPDATE', [userId]);
    const neu = aenderung(jsonLesen(z?.onboarding ?? null));
    await conn.query('UPDATE users SET onboarding = ? WHERE id = ?', [JSON.stringify(neu), userId]);
    await conn.commit();
  } catch (err) {
    try { await conn.rollback(); } catch { /* Verbindung ggf. weg */ }
    throw err;
  } finally {
    conn.release();
  }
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
    await aendereGespeichert(pool, userId, (alt) => aendere(alt, request.body ?? {}));
    // Einrichtung geöffnet: gilt auch für die aktive Firma (die Übersicht leitet dann nicht mehr um, Migration 015)
    if (request.body?.gestartet === true && request.konto.company.role === 'owner') {
      await firmaGesehen(pool, request.konto.company.id).catch((err) => request.log.warn({ err }, 'einrichtung: Firma nicht gemerkt'));
    }
    return ladeStand(pool, userId, request.konto.company.id);
  });

  app.get('/api/konto/ansicht', { preHandler: requireKonto }, async (request) => ladeAnsicht(pool, request.konto));

  app.put('/api/konto/ansicht', {
    preHandler: requireKonto, schema: ANSICHT_SCHEMA, attachValidation: true, bodyLimit: LIMIT_EINRICHTUNG,
  }, async (request) => {
    if (request.validationError) throw anfragefehler(400, 'invalid_request', 'Die Anfrage ist ungültig.');
    await aendereGespeichert(pool, request.konto.user.id, (alt) => setzeAus(alt, request.body.aus));
    return ladeAnsicht(pool, request.konto);
  });
}

// Firmen und aktive Firma (Phase G, TP20; Vertrag: server/pro/README.md, Teil 1).
// Eine Person kann Mitglied in mehreren Firmen sein. Welche Firma gerade gilt, steht je Sitzung
// in sessions.active_company_id; request.konto.company ist immer die aktive Firma
// (server/auth/sitzungen.js). Alle Daten-Routen sind schon auf request.konto.company.id beschränkt.
//
// Registrierung im Koordinator (server/app.js), im Block `if (opts.konto !== false)`:
//   await app.register(kontoPlugin, { ... });   // setzt request.konto (onRequest)
//   await app.register(rollenPlugin);            // direkt danach, VOR kontoSeitenPlugin und datenPlugin
//   ...
//   if (pool) {
//     await app.register(datenPlugin, { pool });
//     ...
//     await app.register(firmenPlugin, { pool }); // Reihenfolge im DB-Block egal
//   }
// rollenPlugin ist ohne Kapselung (skip-override) und hängt rollenSperre als preHandler an die
// ganze App. Fastify vererbt Hooks nur an Plugins, die danach registriert werden: steht
// rollenPlugin hinter den Daten-Plugins, greift die Sperre dort nicht. Details: rollen.js.
import { anfragefehler } from '../lib/fehler.js';
import { ulid } from '../lib/ids.js';
import { inTransaktion, protokoll } from '../daten/repo.js';
import { ladeKonto, setzeAktiveFirma } from '../auth/sitzungen.js';
import { pruefeFunktion, PRO_MAX_FIRMEN } from '../plus/tarif.js';
import { planLesen, testphaseStarten } from '../abo/plan.js';

export { rollenSperre, requireInhaber, requireSchreiben, rollenPlugin, rollenSperreRegistrieren } from './rollen.js';

export const NAME_MAX = 200;

/** preHandler: angemeldet mit bestätigter E-Mail; eine Firma ist hier nicht nötig. */
async function requireBestaetigt(request) {
  const konto = request.konto;
  if (!konto?.user) throw anfragefehler(401, 'auth_required', 'Bitte melde dich an.');
  if (!konto.user.emailVerified) {
    throw anfragefehler(403, 'email_unverified', 'Bitte bestätige zuerst deine E-Mail-Adresse.');
  }
}

const ungueltig = (meldung) => anfragefehler(400, 'invalid_request', meldung);
const istObjekt = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Firmenname prüfen: Text, getrimmt, 1 bis NAME_MAX Zeichen. */
export function firmenName(eingabe) {
  if (typeof eingabe !== 'string') return null;
  const name = eingabe.trim().replace(/\s+/gu, ' ');
  if (!name || [...name].length > NAME_MAX) return null;
  return name;
}

/** Anzahl der Firmen, in denen die Person Inhaber ist. */
export const eigeneAnzahl = (firmen) => firmen.filter((f) => f.role === 'owner').length;

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool }} opts
 */
export async function firmenPlugin(app, { pool } = {}) {
  if (!pool) throw new Error('firmenPlugin braucht opts.pool');
  const geschuetzt = { preHandler: requireBestaetigt, bodyLimit: 4 * 1024 };

  async function nutzerZeile(db, userId) {
    const [[z]] = await db.query('SELECT id, email, locale, email_verified_at FROM users WHERE id = ?', [userId]);
    return z;
  }

  // GET /api/firmen
  app.get('/api/firmen', geschuetzt, async (request) => {
    const { firmen = [], company = null } = request.konto;
    return { aktiv: company?.id ?? null, firmen, eigene: eigeneAnzahl(firmen), maxFirmen: PRO_MAX_FIRMEN };
  });

  // POST /api/firmen { name } → 201 { firma, konto }
  app.post('/api/firmen', geschuetzt, async (request, reply) => {
    const body = request.body;
    if (!istObjekt(body)) throw ungueltig('Die Anfrage muss ein JSON-Objekt sein.');
    const name = firmenName(body.name);
    if (!name) throw ungueltig(`Bitte gib einen Firmennamen mit höchstens ${NAME_MAX} Zeichen ein.`);
    const userId = request.konto.user.id;

    const firma = await inTransaktion(pool, async (conn) => {
      // Nutzerzeile sperren: gleichzeitige Anlagen derselben Person laufen nacheinander (Grenze hält)
      await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);
      const [[{ n }]] = await conn.query(
        "SELECT COUNT(*) AS n FROM company_members WHERE user_id = ? AND role = 'owner'", [userId]);
      const eigene = Number(n);
      // Tarif der Person (Abo gehört dem Inhaber, server/abo/plan.js). Die erste eigene Firma startet
      // die Testphase (nur mit TARIFE_DURCHSETZEN=1). Mitarbeiter und Steuerberater bringen den Tarif
      // einer fremden Firma nicht mit.
      const jetzt = new Date();
      await testphaseStarten(conn, userId, jetzt);
      const stand = await planLesen(conn, userId, jetzt);
      let plan = stand.plan;
      if (stand.quelle === 'free') {
        // Bestand ohne Abo, Testphase und festen Tarif: Tarif der eigenen Firmen übernehmen
        // (companies.plan, vor Phase H von Hand gesetzt)
        const [eigeneFirmen] = await conn.query('SELECT plan FROM companies WHERE owner_user_id = ?', [userId]);
        const rang = { free: 0, plus: 1, pro: 2 };
        for (const f of eigeneFirmen) if ((rang[f.plan] ?? 0) > rang[plan]) plan = f.plan;
      }
      if (eigene >= 1) pruefeFunktion(plan, 'firmen');
      if (eigene >= PRO_MAX_FIRMEN) {
        throw anfragefehler(409, 'limit_reached', `Du kannst höchstens ${PRO_MAX_FIRMEN} eigene Firmen anlegen.`,
          { limit: PRO_MAX_FIRMEN, eigene });
      }
      const companyId = ulid();
      await conn.query('INSERT INTO companies (id, owner_user_id, name, plan) VALUES (?, ?, ?, ?)',
        [companyId, userId, name, plan]);
      await conn.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')",
        [companyId, userId]);
      await protokoll(conn, {
        companyId, userId, action: 'firma.angelegt', entity: 'company', entityId: companyId, details: { plan },
      });
      if (request.kontoSitzung) await setzeAktiveFirma(conn, request.kontoSitzung, companyId);
      return { id: companyId, name, plan, role: 'owner' };
    });

    const user = await nutzerZeile(pool, userId);
    const konto = await ladeKonto(pool, user, firma.id);
    request.konto = konto;
    return reply.code(201).send({ firma, konto });
  });

  // PUT /api/firmen/aktiv { companyId } → { konto }
  app.put('/api/firmen/aktiv', geschuetzt, async (request) => {
    const body = request.body;
    if (!istObjekt(body) || typeof body.companyId !== 'string' || body.companyId.length > 64) {
      throw ungueltig('Bitte wähle eine Firma.');
    }
    const userId = request.konto.user.id;
    const [[mitglied]] = await pool.query(
      'SELECT role FROM company_members WHERE company_id = ? AND user_id = ?', [body.companyId, userId]);
    if (!mitglied) throw anfragefehler(404, 'not_found', 'Diese Firma gibt es nicht oder du gehörst nicht dazu.');
    if (!request.kontoSitzung) throw anfragefehler(401, 'auth_required', 'Bitte melde dich an.');
    await setzeAktiveFirma(pool, request.kontoSitzung, body.companyId);
    await protokoll(pool, {
      companyId: body.companyId, userId, action: 'firma.gewechselt', entity: 'company', entityId: body.companyId,
    });
    const user = await nutzerZeile(pool, userId);
    const konto = await ladeKonto(pool, user, body.companyId);
    request.konto = konto;
    return { konto };
  });
}

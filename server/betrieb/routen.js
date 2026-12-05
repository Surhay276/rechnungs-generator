// Betriebs-Endpunkte für die Überwachung von außen (GitHub Actions, .github/workflows/betrieb.yml):
// Status (Datenbank, Alter der neuesten Sicherung) und Abholen der neuesten verschlüsselten Sicherung.
// Nur mit Bearer-Token (BETRIEB_TOKEN, mind. 32 Zeichen); ohne passendes Token antwortet alles mit 404.
import { createReadStream } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { neuesteSicherung } from './sicherung.js';

/** Sicherung gilt als aktuell, solange sie höchstens so alt ist (Job alle 24 h plus Spielraum). */
export const SICHERUNG_MAX_STUNDEN = 26;

function tokenPasst(request, token) {
  const kopf = String(request.headers.authorization ?? '');
  const gegeben = Buffer.from(kopf.startsWith('Bearer ') ? kopf.slice(7) : '');
  const erwartet = Buffer.from(token);
  return token.length >= 32 && gegeben.length === erwartet.length && timingSafeEqual(gegeben, erwartet);
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {object} opts
 * @param {{ping: () => Promise<unknown>}} [opts.db]  wie bei /api/ready
 * @param {string} [opts.token]    BETRIEB_TOKEN
 * @param {string} opts.ordner     SICHERUNG_ORDNER
 * @param {string} [opts.version]
 * @param {boolean} [opts.sicherungErwartet=true]  false, wenn SICHERUNG_SCHLUESSEL fehlt oder SICHERUNG_AUS=1: dann kein 503 wegen fehlender Sicherung
 */
export async function betriebRouten(app, { db, token = '', ordner, version, sicherungErwartet = true } = {}) {
  const nichtGefunden = (reply) => reply.code(404).send({ error: 'Nicht gefunden', status: 404 });

  app.get('/api/intern/betrieb/status', async (request, reply) => {
    if (!tokenPasst(request, token)) return nichtGefunden(reply);
    let dbStatus = 'not-configured';
    if (db && typeof db.ping === 'function') {
      try {
        await db.ping();
        dbStatus = 'ok';
      } catch (err) {
        request.log.error({ err }, 'Datenbank nicht erreichbar');
        dbStatus = 'unavailable';
      }
    }
    let sicherung = null;
    try {
      const s = await neuesteSicherung(ordner);
      if (s) {
        const alterStunden = Math.round(((Date.now() - s.zeit.getTime()) / 3_600_000) * 10) / 10;
        sicherung = { zeit: s.zeit.toISOString(), alterStunden, groesse: s.groesse };
      }
    } catch (err) {
      request.log.error({ err }, 'Sicherungsordner nicht lesbar');
    }
    const sicherungAktuell = sicherung !== null && sicherung.alterStunden <= SICHERUNG_MAX_STUNDEN;
    const fehler = dbStatus === 'unavailable' || (sicherungErwartet && !sicherungAktuell);
    return reply.code(fehler ? 503 : 200).send({
      status: fehler ? 'error' : 'ok', version, db: dbStatus, sicherung, sicherungAktuell,
    });
  });

  app.get('/api/intern/betrieb/sicherung', async (request, reply) => {
    if (!tokenPasst(request, token)) return nichtGefunden(reply);
    const s = await neuesteSicherung(ordner).catch(() => null);
    if (!s) return nichtGefunden(reply);
    return reply
      .header('Content-Type', 'application/octet-stream')
      .header('Content-Disposition', `attachment; filename="${s.name}"`)
      .header('Content-Length', s.groesse)
      .header('Cache-Control', 'no-store')
      .header('X-Sicherung-Zeit', s.zeit.toISOString())
      .send(createReadStream(s.pfad));
  });
}

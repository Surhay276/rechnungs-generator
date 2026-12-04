// Prüf-Ampel (TP17): Routen für gespeicherte Rechnungen und ungespeicherte Stände aus dem Editor.
// Nur angemeldet (requireKonto), immer auf request.konto.company.id beschränkt, für alle Tarife.
// CSRF für POST prüft das Konto-Plugin.
import { requireKonto } from '../auth/guard.js';
import { anfragefehler } from '../lib/fehler.js';
import { CLIENT_ID_MUSTER, istObjekt } from '../daten/spalten.js';
import * as repo from '../daten/repo.js';
import { ampel } from './regeln.js';
import { SPRACHEN } from './texte.js';

export { ampel } from './regeln.js';
export { pruefeXml, feldMuster } from './regeln.js';
export { TEXTE, SPRACHEN } from './texte.js';

export const LIMIT_AMPEL = 1024 * 1024;

const ungueltig = (meldung) => anfragefehler(400, 'invalid_data', meldung);

/** Sprache aus ?sprache=, sonst aus dem Konto, sonst Deutsch. */
function spracheAus(request) {
  const q = request.query?.sprache;
  if (SPRACHEN.includes(q)) return q;
  const locale = String(request.konto?.user?.locale ?? '').slice(0, 2);
  return SPRACHEN.includes(locale) ? locale : 'de';
}

/** Heutiges Datum in Berlin als YYYY-MM-DD. */
export function heuteBerlin(jetzt = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(jetzt);
}

/** Andere Rechnungen der Firma für doppelte Nummern und Reihenfolge (wie context.others in der App). */
async function andereRechnungen(pool, companyId) {
  const zeilen = await repo.rechnungsListe(pool, companyId);
  return zeilen.map((z) => ({ id: z.client_id, number: z.number ?? '', date: z.issue_date ?? '', status: z.status }));
}

/**
 * Prüft eine gespeicherte Rechnung der Firma.
 * @returns Ergebnis von ampel() oder null, wenn es die Rechnung nicht gibt
 */
export async function ampelFuerRechnung(pool, { companyId, clientId, sprache = 'de', heute = heuteBerlin() }) {
  const z = await repo.rechnungLesen(pool, companyId, clientId);
  if (!z || z.deleted_at) return null;
  const firma = await repo.firmaLesen(pool, companyId);
  const settings = repo.jsonLesen(firma?.settings) ?? {};
  const data = repo.jsonLesen(z.data);
  // Status der Zeile ist maßgeblich (abgeschlossen → eingefrorene Einstellungen per settingsFor in ampel())
  const pruefling = istObjekt(data) ? { ...data, status: z.status } : data;
  return ampel(pruefling, settings, { sprache, heute, andere: await andereRechnungen(pool, companyId) });
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool }} opts
 */
export async function ampelPlugin(app, { pool }) {
  if (!pool) throw new Error('ampelPlugin braucht opts.pool');
  const geschuetzt = { preHandler: requireKonto };

  app.get('/api/ampel/rechnung/:clientId', geschuetzt, async (request) => {
    const clientId = request.params.clientId;
    if (typeof clientId !== 'string' || !CLIENT_ID_MUSTER.test(clientId)) {
      throw anfragefehler(400, 'invalid_id', 'Die ID ist ungültig.');
    }
    const ergebnis = await ampelFuerRechnung(pool, {
      companyId: request.konto.company.id, clientId, sprache: spracheAus(request),
    });
    if (!ergebnis) throw anfragefehler(404, 'not_found', 'Nicht gefunden.');
    return ergebnis;
  });

  app.post('/api/ampel', { ...geschuetzt, bodyLimit: LIMIT_AMPEL }, async (request) => {
    const body = request.body;
    if (!istObjekt(body)) throw ungueltig('Die Anfrage muss ein JSON-Objekt sein.');
    if (!istObjekt(body.data)) throw ungueltig('Die Daten fehlen oder sind kein Objekt.');
    if (body.settings !== undefined && body.settings !== null && !istObjekt(body.settings)) {
      throw ungueltig('Die Einstellungen sind kein Objekt.');
    }
    const companyId = request.konto.company.id;
    let settings = body.settings;
    if (!istObjekt(settings)) {
      const firma = await repo.firmaLesen(pool, companyId);
      settings = repo.jsonLesen(firma?.settings) ?? {};
    }
    return ampel(body.data, settings, {
      sprache: spracheAus(request), heute: heuteBerlin(), andere: await andereRechnungen(pool, companyId),
    });
  });
}

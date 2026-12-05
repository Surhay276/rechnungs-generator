// DATEV-Export (Phase G, Teil 3): Routen für Einstellungen, Vorschau, Export und Exportliste.
// Alle Routen nur angemeldet (requireKonto), Funktion 'datev' (pruefeFunktion) und immer auf
// request.konto.company.id beschränkt. Einstellungen ändern dürfen owner und member; der
// Steuerberater (accountant) darf lesen und exportieren und als einzige Ausnahme Berater- und
// Mandantennummer eintragen (PUT /api/datev/nummern, Ausnahme in server/firmen/rollen.js).
// Antworten: siehe server/datev/README.md.
import { requireKonto } from '../auth/guard.js';
import { anfragefehler } from '../lib/fehler.js';
import { pruefeFunktion } from '../plus/tarif.js';
import { anhangKopf } from '../archiv/index.js';
import { STEUERFAELLE, vorgabenFuer, einstellungenSicht, vollstaendig } from './konten.js';
import { firmaLesen, einstellungenSpeichern, datevVorschau, erzeugeDatevExport, exportListe, ARTEN } from './export.js';

export { erzeugeDatevExport, datevVorschau } from './export.js';

const SCHREIBEN = new Set(['owner', 'member']);
/** Felder, die auch der Steuerberater ändern darf (PUT /api/datev/nummern). */
export const NUMMERN = Object.freeze(['beraternummer', 'mandantennummer']);

/** preHandler: angemeldet und Tarif mit DATEV. */
async function datevZugang(request) {
  await requireKonto(request);
  pruefeFunktion(request.konto.company.plan, 'datev');
}

/** preHandler: nur owner und member (eigene kleine Prüfung, unabhängig von rollenSperre). */
async function datevSchreiben(request) {
  await datevZugang(request);
  if (!SCHREIBEN.has(request.konto.company.role ?? 'owner')) {
    throw anfragefehler(403, 'read_only', 'Als Steuerberater kannst du hier nur lesen.');
  }
}

/** Antwort für GET und PUT /api/datev/einstellungen. */
function einstellungenAntwort(e) {
  return {
    einstellungen: einstellungenSicht(e),
    vollstaendig: vollstaendig(e),
    vorgaben: { SKR03: vorgabenFuer('SKR03', e.sachkontenlaenge), SKR04: vorgabenFuer('SKR04', e.sachkontenlaenge) },
    steuerfaelle: STEUERFAELLE,
    debitorenVergeben: Object.keys(e.debitorZuordnung).length,
  };
}

const zeitraumAus = (request) => ({ von: String(request.query?.von ?? ''), bis: String(request.query?.bis ?? '') });

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool, uhr?: () => Date }} opts
 */
export async function datevPlugin(app, { pool, uhr = () => new Date() } = {}) {
  if (!pool) throw new Error('datevPlugin braucht opts.pool');
  const lesen = { preHandler: datevZugang };
  const schreiben = { preHandler: datevSchreiben };
  const firmaId = (request) => request.konto.company.id;
  const nutzerId = (request) => request.konto.user?.id ?? null;

  app.get('/api/datev/einstellungen', lesen, async (request) => {
    const { einstellungen } = await firmaLesen(pool, firmaId(request));
    return einstellungenAntwort(einstellungen);
  });

  app.put('/api/datev/einstellungen', schreiben, async (request) => {
    const e = await einstellungenSpeichern(pool, { companyId: firmaId(request), userId: nutzerId(request), eingabe: request.body });
    return einstellungenAntwort(e);
  });

  // PUT /api/datev/nummern { beraternummer, mandantennummer } → wie GET /api/datev/einstellungen.
  // Für alle Rollen mit DATEV-Zugang, auch den Steuerberater. Nur diese zwei Felder, alles andere bleibt.
  app.put('/api/datev/nummern', lesen, async (request) => {
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw anfragefehler(400, 'invalid_request', 'Bitte gib Berater- und Mandantennummer an.');
    }
    const fremd = Object.keys(body).filter((k) => !NUMMERN.includes(k));
    if (fremd.length) {
      throw anfragefehler(400, 'invalid_request', 'Hier lassen sich nur Berater- und Mandantennummer ändern.', { felder: fremd });
    }
    const eingabe = {};
    for (const k of NUMMERN) if (Object.hasOwn(body, k)) eingabe[k] = body[k];
    if (!Object.keys(eingabe).length) throw anfragefehler(400, 'invalid_request', 'Bitte gib Berater- und Mandantennummer an.');
    const e = await einstellungenSpeichern(pool, { companyId: firmaId(request), userId: nutzerId(request), eingabe });
    return einstellungenAntwort(e);
  });

  app.get('/api/datev/vorschau', lesen, async (request) => {
    const { von, bis } = zeitraumAus(request);
    return datevVorschau(pool, { companyId: firmaId(request), von, bis });
  });

  app.get('/api/datev/export', lesen, async (request, reply) => {
    const { von, bis } = zeitraumAus(request);
    const art = request.query?.art ?? 'zip';
    if (!ARTEN.includes(art)) throw anfragefehler(400, 'invalid_type', 'Wähle als Art zip, buchungen oder debitoren.');
    const ergebnis = await erzeugeDatevExport(pool, { companyId: firmaId(request), userId: nutzerId(request), von, bis, art, jetzt: uhr() });
    return reply
      .header('Content-Disposition', anhangKopf(ergebnis.dateiname))
      .header('Content-Length', ergebnis.bytes.length)
      .header('Cache-Control', 'no-store')
      .header('X-Datev-Export-Id', ergebnis.id)
      .header('X-Datev-Anzahl', String(ergebnis.anzahl))
      .type(ergebnis.mime)
      .send(ergebnis.bytes);
  });

  app.get('/api/datev/exporte', lesen, async (request) => ({ exporte: await exportListe(pool, firmaId(request)) }));
}

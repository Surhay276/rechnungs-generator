// Zahlstatus und Erinnerungen (TP18): Fastify-Plugin.
// Alle Routen nur angemeldet (requireKonto) und auf request.konto.company.id beschränkt.
// Schreibende Routen mit Drosselung je Firma wie in server/daten/index.js; CSRF prüft das Konto-Plugin.
// Tarif: Zahlstatus 'zahlstatus', Erinnerungen 'erinnerungen' (402 plan_required, server/plus/tarif.js).
import { requireKonto } from '../auth/guard.js';
import { erstelleDrossel } from '../auth/drossel.js';
import { anfragefehler } from '../lib/fehler.js';
import { ULID_MUSTER } from '../lib/ids.js';
import { CLIENT_ID_MUSTER, istObjekt } from '../daten/spalten.js';
import { funktionenFuer, pruefeFunktion } from '../plus/tarif.js';
import { berlinerTag, erinnerungenAendern, erinnerungenLesen } from './faelligkeit.js';
import * as kern from './kern.js';
import { erinnerungJetzt } from './erinnerung.js';

export { erinnerungenLauf, erinnerungenJob } from './erinnerung.js';

// Schreibzugriffe je Firma: Zahlungen erfasst man von Hand, 60 pro Minute reichen gut.
export const SCHREIB_DROSSEL = Object.freeze({ limit: 60, fensterMs: 60_000 });
// Manuelle Erinnerungen je Firma: 20 pro Minute.
export const MAIL_DROSSEL = Object.freeze({ limit: 20, fensterMs: 60_000 });

const firmaId = (request) => request.konto.company.id;
const nutzerId = (request) => request.konto.user?.id ?? null;
const ungueltig = (meldung) => anfragefehler(400, 'invalid_data', meldung);

function clientIdAus(request) {
  const id = request.params.clientId;
  if (typeof id !== 'string' || !CLIENT_ID_MUSTER.test(id)) throw anfragefehler(400, 'invalid_id', 'Die ID ist ungültig.');
  return id;
}

function koerper(request) {
  const b = request.body ?? {};
  if (!istObjekt(b)) throw ungueltig('Die Anfrage muss ein JSON-Objekt sein.');
  return b;
}

/** Tarif aus der Datenbank (aktueller als die Sitzung). */
async function planLesen(pool, request) {
  const firma = await kern.firmaLesen(pool, firmaId(request));
  if (!firma) throw anfragefehler(404, 'not_found', 'Die Firma wurde nicht gefunden.');
  return firma;
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool, mailer: { send: Function }, schreibDrossel?: object, mailDrossel?: object, uhr?: () => Date }} opts
 */
export async function zahlungPlugin(app, { pool, mailer, schreibDrossel = SCHREIB_DROSSEL, mailDrossel = MAIL_DROSSEL, uhr = () => new Date() }) {
  if (!pool) throw new Error('zahlungPlugin braucht opts.pool');
  if (!mailer) throw new Error('zahlungPlugin braucht opts.mailer');
  const drossel = erstelleDrossel(schreibDrossel);
  const mails = erstelleDrossel(mailDrossel);

  const mitDrossel = (d, meldung) => async (request, reply) => {
    await requireKonto(request);
    const schluessel = firmaId(request);
    if (!d.versuch(schluessel)) {
      reply.header('Retry-After', String(Math.max(1, d.wartezeit(schluessel))));
      throw anfragefehler(429, 'rate_limited', meldung);
    }
  };
  const geschuetzt = { preHandler: requireKonto };
  const schreibend = { preHandler: mitDrossel(drossel, 'Du speicherst gerade sehr oft. Warte bitte einen Moment.') };
  const sendend = { preHandler: mitDrossel(mails, 'Du verschickst gerade sehr viele Erinnerungen. Warte bitte einen Moment.') };

  // ---------- Zahlstatus ----------

  app.get('/api/zahlstatus', geschuetzt, async (request) => {
    const firma = await planLesen(pool, request);
    pruefeFunktion(firma.plan, 'zahlstatus');
    return kern.zahlstatusListe(pool, firma.id, { jetzt: uhr() });
  });

  app.get('/api/zahlstatus/:clientId/zahlungen', geschuetzt, async (request) => {
    const clientId = clientIdAus(request);
    const firma = await planLesen(pool, request);
    pruefeFunktion(firma.plan, 'zahlstatus');
    return { zahlungen: await kern.zahlungenListe(pool, firma.id, clientId) };
  });

  app.post('/api/zahlstatus/:clientId/zahlungen', schreibend, async (request) => {
    const clientId = clientIdAus(request);
    const b = koerper(request);
    const firma = await planLesen(pool, request);
    pruefeFunktion(firma.plan, 'zahlstatus');
    const jetzt = uhr();
    const r = await kern.zahlungErfassen(pool, {
      companyId: firma.id, userId: nutzerId(request), clientId, betragCent: b.betragCent, datum: b.datum, notiz: b.notiz, jetzt,
    });
    return { zahlung: r.zahlung, rechnung: await kern.zahlstatusEintrag(pool, firma.id, clientId, { jetzt }) };
  });

  app.post('/api/zahlstatus/:clientId/bezahlt', schreibend, async (request) => {
    const clientId = clientIdAus(request);
    const b = koerper(request);
    const firma = await planLesen(pool, request);
    pruefeFunktion(firma.plan, 'zahlstatus');
    const jetzt = uhr();
    const datum = b.datum === undefined || b.datum === null || b.datum === '' ? berlinerTag(jetzt) : b.datum;
    const r = await kern.zahlungErfassen(pool, {
      companyId: firma.id, userId: nutzerId(request), clientId, datum, notiz: b.notiz, rest: true, jetzt,
    });
    return { zahlung: r.zahlung, rechnung: await kern.zahlstatusEintrag(pool, firma.id, clientId, { jetzt }) };
  });

  app.delete('/api/zahlstatus/:clientId/zahlungen/:id', schreibend, async (request) => {
    const clientId = clientIdAus(request);
    const zahlungId = request.params.id;
    if (typeof zahlungId !== 'string' || !ULID_MUSTER.test(zahlungId)) throw anfragefehler(400, 'invalid_id', 'Die ID ist ungültig.');
    const firma = await planLesen(pool, request);
    pruefeFunktion(firma.plan, 'zahlstatus');
    const jetzt = uhr();
    await kern.zahlungLoeschen(pool, { companyId: firma.id, userId: nutzerId(request), clientId, zahlungId, jetzt });
    return { ok: true, rechnung: await kern.zahlstatusEintrag(pool, firma.id, clientId, { jetzt }) };
  });

  app.put('/api/zahlstatus/:clientId/erinnerungen', schreibend, async (request) => {
    const clientId = clientIdAus(request);
    const b = koerper(request);
    if (typeof b.pausiert !== 'boolean') throw ungueltig('"pausiert" muss true oder false sein.');
    const firma = await planLesen(pool, request);
    pruefeFunktion(firma.plan, 'zahlstatus');
    await kern.erinnerungenPausieren(pool, { companyId: firma.id, clientId, pausiert: b.pausiert });
    return { rechnung: await kern.zahlstatusEintrag(pool, firma.id, clientId, { jetzt: uhr() }) };
  });

  app.post('/api/zahlstatus/:clientId/erinnerung', sendend, async (request) => {
    const clientId = clientIdAus(request);
    const firma = await planLesen(pool, request);
    pruefeFunktion(firma.plan, 'erinnerungen');
    const jetzt = uhr();
    const r = await erinnerungJetzt(pool, mailer, { companyId: firma.id, userId: nutzerId(request), clientId, jetzt, log: request.log });
    return { id: r.id, an: r.an, rechnung: await kern.zahlstatusEintrag(pool, firma.id, clientId, { jetzt }) };
  });

  // ---------- Einstellungen ----------

  app.get('/api/erinnerungen/einstellungen', geschuetzt, async (request) => {
    const firma = await planLesen(pool, request);
    return { erinnerungen: erinnerungenLesen(firma.plusSettings), funktionen: funktionenFuer(firma.plan) };
  });

  app.put('/api/erinnerungen/einstellungen', schreibend, async (request) => {
    const b = koerper(request);
    const aenderung = istObjekt(b.erinnerungen) ? b.erinnerungen : b;
    const firma = await planLesen(pool, request);
    const r = erinnerungenAendern(erinnerungenLesen(firma.plusSettings), aenderung);
    if (!r.ok) throw ungueltig(r.meldung);
    // Einschalten nur mit passendem Tarif; Ausschalten geht immer
    if (r.wert.aktiv) pruefeFunktion(firma.plan, 'erinnerungen');
    const erinnerungen = await kern.einstellungenSpeichern(pool, firma.id, r.wert);
    return { erinnerungen, funktionen: funktionenFuer(firma.plan) };
  });
}

// Mahnungen (Phase G, Teil 4): Fastify-Plugin. Vertrag: server/pro/README.md, Antworten: server/mahnung/README.md.
// Alle Routen nur angemeldet (requireKonto) und auf request.konto.company.id beschränkt.
// Tarif: 'mahnungen' (Pro, 402 plan_required). Schreibende Routen nicht für Steuerberater (Rolle accountant).
import { requireKonto } from '../auth/guard.js';
import { erstelleDrossel } from '../auth/drossel.js';
import { anfragefehler } from '../lib/fehler.js';
import { ULID_MUSTER } from '../lib/ids.js';
import { CLIENT_ID_MUSTER, istObjekt } from '../daten/spalten.js';
import { funktionenFuer, pruefeFunktion } from '../plus/tarif.js';
import { adresseGueltig, MAX_NACHRICHT } from '../versand/index.js';
import { spracheAus } from '../versand/vorlagen.js';
import { anhangKopf } from '../archiv/index.js';
import { mahnungenAendern, mahnungenLesen } from './stufen.js';
import * as kern from './kern.js';

export { mahnungenLauf, mahnungenJob } from './kern.js';

/** Schreibzugriffe je Firma (Einstellungen, Pause): 60 pro Minute. */
export const SCHREIB_DROSSEL = Object.freeze({ limit: 60, fensterMs: 60_000 });
/** Manuelle Mahnungen je Firma: 20 pro Minute. */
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

/** Steuerberater sehen nur (eigene kleine Prüfung, falls der App-weite Hook fehlt). */
function nichtLesend(request) {
  if (request.konto?.company?.role === 'accountant') {
    throw anfragefehler(403, 'read_only', 'Als Steuerberater kannst du hier nur lesen.');
  }
}

async function firmaMitTarif(pool, request) {
  const firma = await kern.firmaLesen(pool, firmaId(request));
  if (!firma) throw anfragefehler(404, 'not_found', 'Die Firma wurde nicht gefunden.');
  pruefeFunktion(firma.plan, 'mahnungen');
  return firma;
}

function pdfSenden(reply, { pdf, dateiname }) {
  reply.header('Content-Type', 'application/pdf');
  // Als Download (attachment): Android-Handys zeigen ein PDF im neuen Tab sonst nur als leere Seite
  reply.header('Content-Disposition', anhangKopf(dateiname));
  reply.header('Cache-Control', 'no-store');
  return reply.send(pdf);
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool, mailer: { send: Function }, schreibDrossel?: object, mailDrossel?: object, uhr?: () => Date }} opts
 */
export async function mahnungPlugin(app, { pool, mailer, schreibDrossel = SCHREIB_DROSSEL, mailDrossel = MAIL_DROSSEL, uhr = () => new Date() }) {
  if (!pool) throw new Error('mahnungPlugin braucht opts.pool');
  if (!mailer) throw new Error('mahnungPlugin braucht opts.mailer');
  const drossel = erstelleDrossel(schreibDrossel);
  const mails = erstelleDrossel(mailDrossel);

  const mitDrossel = (d, meldung) => async (request, reply) => {
    await requireKonto(request);
    nichtLesend(request);
    const schluessel = firmaId(request);
    if (!d.versuch(schluessel)) {
      reply.header('Retry-After', String(Math.max(1, d.wartezeit(schluessel))));
      throw anfragefehler(429, 'rate_limited', meldung);
    }
  };
  const geschuetzt = { preHandler: requireKonto };
  const schreibend = { preHandler: mitDrossel(drossel, 'Du speicherst gerade sehr oft. Warte bitte einen Moment.') };
  const sendend = { preHandler: mitDrossel(mails, 'Du verschickst gerade sehr viele Mahnungen. Warte bitte einen Moment.') };

  // ---------- Einstellungen ----------

  app.get('/api/mahnungen/einstellungen', geschuetzt, async (request) => {
    const firma = await kern.firmaLesen(pool, firmaId(request));
    if (!firma) throw anfragefehler(404, 'not_found', 'Die Firma wurde nicht gefunden.');
    return { mahnungen: mahnungenLesen(firma.proSettings), funktionen: funktionenFuer(firma.plan) };
  });

  app.put('/api/mahnungen/einstellungen', schreibend, async (request) => {
    const b = koerper(request);
    const aenderung = istObjekt(b.mahnungen) ? b.mahnungen : b;
    const firma = await kern.firmaLesen(pool, firmaId(request));
    if (!firma) throw anfragefehler(404, 'not_found', 'Die Firma wurde nicht gefunden.');
    const r = mahnungenAendern(mahnungenLesen(firma.proSettings), aenderung);
    if (!r.ok) throw ungueltig(r.meldung);
    // Einschalten nur mit passendem Tarif; Ausschalten geht immer
    if (r.wert.aktiv) pruefeFunktion(firma.plan, 'mahnungen');
    const mahnungen = await kern.einstellungenSpeichern(pool, firma.id, r.wert);
    return { mahnungen, funktionen: funktionenFuer(firma.plan) };
  });

  // ---------- Liste und Stand ----------

  app.get('/api/mahnungen', geschuetzt, async (request) => {
    const firma = await firmaMitTarif(pool, request);
    return kern.mahnListe(pool, firma.id, { jetzt: uhr() });
  });

  app.get('/api/mahnungen/:clientId', geschuetzt, async (request) => {
    const clientId = clientIdAus(request);
    const firma = await firmaMitTarif(pool, request);
    const { z, m } = await kern.rechnungMitStand(pool, firma.id, clientId, { jetzt: uhr() });
    return kern.detailAntwort(z, m);
  });

  app.get('/api/mahnungen/:clientId/vorschau.pdf', geschuetzt, async (request, reply) => {
    const clientId = clientIdAus(request);
    const sprache = request.query?.sprache === undefined ? null : spracheAus(request.query.sprache);
    if (request.query?.sprache !== undefined && !sprache) throw ungueltig('Die Sprache muss de, en oder tr sein.');
    const jetzt = uhr();
    const firma = await firmaMitTarif(pool, request);
    const { firma: f, z, m } = await kern.rechnungMitStand(pool, firma.id, clientId, { jetzt });
    const sp = sprache ?? m.einstellungen.sprache ?? 'de';
    return pdfSenden(reply, await kern.pdfNaechste(pool, f, z, m, { sprache: sp, jetzt }));
  });

  // Vorlage für den Dialog: Empfänger, Betreff und Text der nächsten Stufe (füllt das Nachrichtenfeld vor)
  app.get('/api/mahnungen/:clientId/vorlage', geschuetzt, async (request) => {
    const clientId = clientIdAus(request);
    const sprache = request.query?.sprache === undefined ? null : spracheAus(request.query.sprache);
    if (request.query?.sprache !== undefined && !sprache) throw ungueltig('Die Sprache muss de, en oder tr sein.');
    const firma = await firmaMitTarif(pool, request);
    const { firma: f, z, m } = await kern.rechnungMitStand(pool, firma.id, clientId, { jetzt: uhr() });
    return kern.mahnungVorlage(pool, f, z, m, { sprache });
  });

  app.get('/api/mahnungen/:clientId/:noticeId/pdf', geschuetzt, async (request, reply) => {
    const clientId = clientIdAus(request);
    const noticeId = request.params.noticeId;
    if (typeof noticeId !== 'string' || !ULID_MUSTER.test(noticeId)) throw anfragefehler(400, 'invalid_id', 'Die ID ist ungültig.');
    const firma = await firmaMitTarif(pool, request);
    return pdfSenden(reply, await kern.pdfVerschickt(pool, firma.id, clientId, noticeId));
  });

  // ---------- Schreibend ----------

  app.put('/api/mahnungen/:clientId/pause', schreibend, async (request) => {
    const clientId = clientIdAus(request);
    const b = koerper(request);
    if (typeof b.pausiert !== 'boolean') throw ungueltig('"pausiert" muss true oder false sein.');
    const firma = await firmaMitTarif(pool, request);
    await kern.pausieren(pool, { companyId: firma.id, clientId, pausiert: b.pausiert });
    const { z, m } = await kern.rechnungMitStand(pool, firma.id, clientId, { jetzt: uhr() });
    return kern.detailAntwort(z, m);
  });

  app.post('/api/mahnungen/:clientId', sendend, async (request) => {
    const clientId = clientIdAus(request);
    const b = koerper(request);
    let an = null;
    if (b.an !== undefined && b.an !== null && b.an !== '') {
      an = typeof b.an === 'string' ? b.an.trim() : '';
      if (!adresseGueltig(an)) throw anfragefehler(400, 'invalid_recipient', 'Bitte gib genau eine gültige E-Mail-Adresse an, z. B. name@firma.de.');
    }
    let nachricht = '';
    if (b.nachricht !== undefined && b.nachricht !== null) {
      if (typeof b.nachricht !== 'string') throw anfragefehler(400, 'invalid_message', 'Die Nachricht muss ein Text sein.');
      nachricht = b.nachricht.replace(/\r\n?/g, '\n').trim();
      if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(nachricht)) throw anfragefehler(400, 'invalid_message', 'Die Nachricht enthält ungültige Zeichen.');
      if (nachricht.length > MAX_NACHRICHT) throw anfragefehler(400, 'invalid_message', `Die Nachricht ist zu lang (höchstens ${MAX_NACHRICHT} Zeichen).`);
    }
    let sprache = null;
    if (b.sprache !== undefined && b.sprache !== null) {
      sprache = spracheAus(b.sprache);
      if (!sprache) throw ungueltig('Die Sprache muss de, en oder tr sein.');
    }
    const firma = await firmaMitTarif(pool, request);
    const jetzt = uhr();
    const r = await kern.mahnungJetzt(pool, mailer, {
      companyId: firma.id, userId: nutzerId(request), clientId, an, nachricht, sprache, jetzt, log: request.log,
    });
    const { z, m } = await kern.rechnungMitStand(pool, firma.id, clientId, { jetzt });
    return { id: r.id, noticeId: r.noticeId, stufe: r.stufe, an: r.an, rechnung: kern.detailAntwort(z, m) };
  });
}

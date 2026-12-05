// Angebote (TP19): speichern wie Rechnungen (Daten = Rechnungsobjekt der Gratis-App),
// PDF, Versand per E-Mail und mit einem Klick in einen Rechnungsentwurf umwandeln.
// Alle Routen nur angemeldet (requireKonto), Tarif 'angebote', immer auf die Firma beschränkt.
// CSRF prüft das Konto-Plugin.
import { randomUUID } from 'node:crypto';
import { requireKonto } from '../auth/guard.js';
import { erstelleDrossel } from '../auth/drossel.js';
import { anfragefehler } from '../lib/fehler.js';
import { ulid } from '../lib/ids.js';
import { pruefeFunktion } from '../plus/tarif.js';
import * as repo from '../daten/repo.js';
import { auslagern, einsetzen, PFADE_EINSTELLUNGEN, PFADE_RECHNUNG } from '../daten/assets.js';
import { CLIENT_ID_MUSTER, istObjekt, bruttoCent } from '../daten/spalten.js';
import {
  grenzeErreicht, konflikt, nichtGefunden, ungueltig, rechnungSpeichern, nummerVorschlag,
} from '../daten/rechnung-speichern.js';
import { heuteBerlin, anhangKopf } from '../archiv/index.js';
import { formatMoney } from '../../shared/invoice.js';
import { formatDate, isValidIsoDate } from '../../shared/dates.js';
import { DEFAULT_NUMBER_FORMAT } from '../../shared/numbering.js';
import { angebotPdf, gueltigBis } from './pdf.js';
import { angebotMail, angebotVorlageText, SPRACHEN } from './vorlagen.js';
import { emailPruefen } from './email.js';

export { angebotPdf, angebotView, gueltigBis } from './pdf.js';
export { angebotMail } from './vorlagen.js';

export const LIMIT_ANGEBOT = 1024 * 1024;
/** Höchstens so viele (nicht gelöschte) Angebote je Firma. */
export const MAX_ANGEBOTE = 500;
export const SCHREIB_DROSSEL = Object.freeze({ limit: 120, fensterMs: 60_000 });
/** Versand: höchstens 30 Angebote je Firma und Stunde. */
export const VERSAND_DROSSEL = Object.freeze({ limit: 30, fensterMs: 60 * 60_000 });
export const STATUS_WAEHLBAR = Object.freeze(['entwurf', 'gesendet', 'angenommen', 'abgelehnt']);
// Felder nur für das Angebot: fallen beim Umwandeln in eine Rechnung weg
const NUR_ANGEBOT = ['offerValidUntil', 'offerIntro', 'offerNote'];

const firmaId = (request) => request.konto.company.id;
const nutzerId = (request) => request.konto.user?.id ?? null;
const tag = (w) => (w instanceof Date ? w.toISOString().slice(0, 10) : w ?? null);

const umgewandeltGesperrt = () => anfragefehler(409, 'locked',
  'Dieses Angebot ist schon in eine Rechnung umgewandelt und kann nicht mehr geändert werden.');

function clientIdAus(request) {
  const id = request.params.clientId;
  if (typeof id !== 'string' || !CLIENT_ID_MUSTER.test(id)) throw anfragefehler(400, 'invalid_id', 'Die ID ist ungültig.');
  return id;
}

function versionAus(body) {
  const v = body?.version;
  if (v === undefined || v === null) return undefined;
  if (!Number.isSafeInteger(v) || v < 1) throw ungueltig('Die Version ist ungültig.');
  return v;
}

/** Kurzer Text oder null. */
function text(wert, max) {
  if (typeof wert !== 'string' && typeof wert !== 'number') return null;
  const s = String(wert).trim();
  return s ? [...s].slice(0, max).join('') : null;
}

/** Spalten der Tabelle offers aus den Daten. */
export function angebotSpalten(data, firmenEinstellungen) {
  const brutto = bruttoCent(data, firmenEinstellungen);
  const issue = isValidIsoDate(data.date) ? data.date : null;
  return {
    number: text(data.number, 64),
    issue_date: issue,
    valid_until: gueltigBis(data),
    customer_name: text(data.customer?.name, 200),
    customer_email: emailPruefen(data.customer?.email ?? '') ?? null,
    currency: typeof data.currency === 'string' && /^[A-Z]{3}$/.test(data.currency) ? data.currency : 'EUR',
    total_gross_cents: brutto === null ? null : String(brutto),
  };
}

// ---------- SQL ----------

const SPALTEN = `id, client_id, number, status, issue_date, valid_until, customer_name, customer_email, currency,
  total_gross_cents, data, invoice_client_id, version, created_at, updated_at, deleted_at`;

async function angebotLesen(conn, companyId, clientId, { sperren = false } = {}) {
  const [z] = await conn.query(
    `SELECT ${SPALTEN} FROM offers WHERE company_id = ? AND client_id = ?${sperren ? ' FOR UPDATE' : ''}`,
    [companyId, clientId],
  );
  return z[0] ?? null;
}

async function angeboteAnzahl(conn, companyId) {
  const [[z]] = await conn.query('SELECT COUNT(*) AS n FROM offers WHERE company_id = ? AND deleted_at IS NULL', [companyId]);
  return Number(z.n);
}

function listenZeile(z) {
  return {
    clientId: z.client_id,
    number: z.number,
    status: z.status,
    issueDate: tag(z.issue_date),
    validUntil: tag(z.valid_until),
    customerName: z.customer_name,
    customerEmail: z.customer_email,
    totalGrossCents: z.total_gross_cents === null ? null : Number(z.total_gross_cents),
    currency: z.currency,
    invoiceClientId: z.invoice_client_id,
    version: z.version,
    updatedAt: repo.iso(z.updated_at),
  };
}

async function firmenEinstellungen(conn, companyId) {
  const firma = await repo.firmaLesen(conn, companyId);
  if (!firma) throw nichtGefunden();
  const settings = await einsetzen(conn, companyId, repo.jsonLesen(firma.settings) ?? {}, PFADE_EINSTELLUNGEN);
  return { firma, settings: settings ?? {} };
}

/**
 * Angebot in einen neuen Rechnungsentwurf umwandeln (eine Transaktion).
 * Zweiter Versuch: 409 'already_converted' mit der vorhandenen invoiceClientId.
 * @returns {Promise<{ invoiceClientId: string }>}
 */
export async function angebotUmwandeln(pool, { companyId, userId = null, clientId, jetzt = new Date() }) {
  return repo.inTransaktion(pool, async (conn) => {
    // Gleiche Sperr-Reihenfolge wie beim Speichern: erst Firma, dann Angebot
    const firma = await repo.firmaLesen(conn, companyId, { sperren: true });
    if (!firma) throw nichtGefunden();
    const angebot = await angebotLesen(conn, companyId, clientId, { sperren: true });
    if (!angebot || angebot.deleted_at) throw nichtGefunden();
    if (angebot.status === 'umgewandelt') {
      throw anfragefehler(409, 'already_converted', 'Dieses Angebot ist schon in eine Rechnung umgewandelt.',
        { invoiceClientId: angebot.invoice_client_id });
    }
    // Abgelehnt heißt: der Kunde will es nicht. Wie in der Oberfläche (angebotAktionen) erst wieder
    // umwandelbar, wenn es als angenommen markiert ist; das geht jederzeit über das Menü.
    if (angebot.status === 'abgelehnt') {
      throw anfragefehler(409, 'offer_declined',
        'Dieses Angebot ist als abgelehnt markiert. Wenn dein Kunde es doch annimmt, markiere es zuerst als angenommen und wandle es dann um.');
    }
    const settings = repo.jsonLesen(firma.settings) ?? {};
    const quelle = await einsetzen(conn, companyId, repo.jsonLesen(angebot.data), PFADE_RECHNUNG);
    const heute = heuteBerlin(jetzt);
    const invoiceClientId = randomUUID();
    const nummer = await nummerVorschlag(conn, {
      companyId, numberFormat: settings.numberFormat ?? DEFAULT_NUMBER_FORMAT, isoDatum: heute,
    });
    const { snapshot, lockedAt, ...rest } = structuredClone(quelle);
    for (const f of NUR_ANGEBOT) delete rest[f];
    const bezug = `Zu unserem Angebot ${angebot.number ?? ''}${angebot.issue_date ? ` vom ${formatDate(tag(angebot.issue_date))}` : ''}`
      .replace(/\s+/g, ' ').trim();
    const intro = typeof rest.intro === 'string' && rest.intro.trim() ? `${bezug}\n\n${rest.intro}` : bezug;
    const data = {
      ...rest,
      id: invoiceClientId,
      number: nummer,
      kind: 'invoice',
      status: 'entwurf',
      date: heute,
      dueDate: rest.paymentDays === 'custom' ? '' : rest.dueDate ?? '',
      intro,
      offerReference: { clientId, number: angebot.number ?? null, date: tag(angebot.issue_date) },
      updatedAt: jetzt.getTime(),
    };
    await rechnungSpeichern(conn, { companyId, userId, clientId: invoiceClientId, data, version: undefined, jetzt });
    await conn.query(
      `UPDATE offers SET status = 'umgewandelt', invoice_client_id = ?, version = version + 1, updated_at = ?
        WHERE id = ? AND company_id = ?`,
      [invoiceClientId, jetzt, angebot.id, companyId],
    );
    await repo.protokoll(conn, {
      companyId, userId, action: 'angebot.umgewandelt', entity: 'offer', entityId: angebot.id,
      details: { clientId, invoiceClientId },
    });
    return { invoiceClientId };
  });
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool, mailer?: { send(n): Promise<{ messageId?: string }> } }} opts
 */
export async function angebotePlugin(app, { pool, mailer = null, schreibDrossel = SCHREIB_DROSSEL, versandDrossel = VERSAND_DROSSEL }) {
  if (!pool) throw new Error('angebotePlugin braucht opts.pool');
  const schreibZaehler = erstelleDrossel(schreibDrossel);
  const versandZaehler = erstelleDrossel(versandDrossel);

  async function schutz(request) {
    await requireKonto(request);
    pruefeFunktion(request.konto.company.plan, 'angebote');
  }
  function drosselnMit(zaehler, meldung) {
    return async (request, reply) => {
      await schutz(request);
      const k = firmaId(request);
      if (!zaehler.versuch(k)) {
        reply.header('Retry-After', String(Math.max(1, zaehler.wartezeit(k))));
        throw anfragefehler(429, 'rate_limited', meldung);
      }
    };
  }
  const lesend = { preHandler: schutz };
  const schreibend = { preHandler: drosselnMit(schreibZaehler, 'Du speicherst gerade sehr oft. Warte bitte einen Moment.') };
  const versendend = { preHandler: drosselnMit(versandZaehler, 'Du hast gerade sehr viele Angebote verschickt. Warte bitte etwas.') };

  app.get('/api/angebote', lesend, async (request) => {
    const [zeilen] = await pool.query(
      `SELECT ${SPALTEN} FROM offers WHERE company_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC, client_id`,
      [firmaId(request)],
    );
    return { angebote: zeilen.map(listenZeile) };
  });

  app.get('/api/angebote/:clientId', lesend, async (request) => {
    const clientId = clientIdAus(request);
    const z = await angebotLesen(pool, firmaId(request), clientId);
    if (!z || z.deleted_at) throw nichtGefunden();
    const data = await einsetzen(pool, firmaId(request), repo.jsonLesen(z.data), PFADE_RECHNUNG);
    return { ...listenZeile(z), data };
  });

  app.put('/api/angebote/:clientId', { ...schreibend, bodyLimit: LIMIT_ANGEBOT }, async (request) => {
    const clientId = clientIdAus(request);
    const body = request.body;
    if (!istObjekt(body)) throw ungueltig('Die Anfrage muss ein JSON-Objekt sein.');
    const data = body.data;
    if (!istObjekt(data)) throw ungueltig('Die Daten fehlen oder sind kein Objekt.');
    if (data.id !== clientId) throw ungueltig('Die ID in den Daten passt nicht zur Adresse.');
    if (data.offerValidUntil !== undefined && data.offerValidUntil !== '' && data.offerValidUntil !== null
      && !isValidIsoDate(data.offerValidUntil)) throw ungueltig('Das Datum "Gültig bis" ist ungültig.');
    const version = versionAus(body);
    const companyId = firmaId(request);
    const userId = nutzerId(request);

    return repo.inTransaktion(pool, async (conn) => {
      const neu = version === undefined;
      const firma = await repo.firmaLesen(conn, companyId, { sperren: neu });
      if (!firma) throw nichtGefunden();
      const vorhanden = await angebotLesen(conn, companyId, clientId, { sperren: true });
      const lebt = vorhanden && !vorhanden.deleted_at;
      const aktuell = async () => ({
        data: await einsetzen(conn, companyId, repo.jsonLesen(vorhanden.data), PFADE_RECHNUNG), version: vorhanden.version,
      });
      // Umgewandelte Angebote bleiben, wie sie sind: auch gelöschte nicht wiederbeleben,
      // sonst ließe sich dasselbe Angebot ein zweites Mal in eine Rechnung umwandeln
      if (vorhanden?.status === 'umgewandelt') throw umgewandeltGesperrt();
      if (neu) {
        if (lebt) throw konflikt(await aktuell());
        const anzahl = await angeboteAnzahl(conn, companyId);
        if (anzahl >= MAX_ANGEBOTE) {
          throw grenzeErreicht('offer_limit', firma.plan,
            `Du hast schon ${MAX_ANGEBOTE} Angebote gespeichert. Lösche zuerst ein paar alte.`, { grenze: MAX_ANGEBOTE, anzahl });
        }
      } else {
        if (!lebt) throw nichtGefunden();
        if (vorhanden.version !== version) throw konflikt(await aktuell());
      }
      const gespeichert = await auslagern(conn, companyId, data, PFADE_RECHNUNG);
      const s = angebotSpalten(data, repo.jsonLesen(firma.settings));
      const jetzt = new Date();
      const werte = [s.number, s.issue_date, s.valid_until, s.customer_name, s.customer_email, s.currency,
        s.total_gross_cents, JSON.stringify(gespeichert), jetzt];
      if (vorhanden) {
        // Ändern oder ein gelöschtes Angebot mit derselben ID wiederbeleben (dann wieder als Entwurf)
        const [r] = await conn.query(
          `UPDATE offers SET number = ?, issue_date = ?, valid_until = ?, customer_name = ?, customer_email = ?, currency = ?,
                  total_gross_cents = ?, data = ?, updated_at = ?, version = version + 1,
                  status = IF(deleted_at IS NULL, status, 'entwurf'),
                  invoice_client_id = IF(deleted_at IS NULL, invoice_client_id, NULL), deleted_at = NULL
            WHERE company_id = ? AND client_id = ? AND version = ?`,
          [...werte, companyId, clientId, vorhanden.version],
        );
        if (r.affectedRows !== 1) throw konflikt();
        const status = lebt ? vorhanden.status : 'entwurf';
        return { clientId, version: vorhanden.version + 1, status };
      }
      try {
        await conn.query(
          `INSERT INTO offers (id, company_id, client_id, number, issue_date, valid_until, customer_name, customer_email, currency,
                               total_gross_cents, data, updated_at, created_by, created_at, status, version)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'entwurf', 1)`,
          [ulid(), companyId, clientId, ...werte, userId, jetzt],
        );
      } catch (err) {
        if (err?.code === 'ER_DUP_ENTRY') throw konflikt();
        throw err;
      }
      return { clientId, version: 1, status: 'entwurf' };
    });
  });

  app.delete('/api/angebote/:clientId', schreibend, async (request) => {
    const clientId = clientIdAus(request);
    const companyId = firmaId(request);
    return repo.inTransaktion(pool, async (conn) => {
      const z = await angebotLesen(conn, companyId, clientId, { sperren: true });
      if (!z || z.deleted_at) throw nichtGefunden();
      // Umgewandelte Angebote gehören zur Rechnung (Bezug im Text, Nachweis): nicht löschen
      if (z.status === 'umgewandelt') {
        throw anfragefehler(409, 'locked',
          'Dieses Angebot ist schon in eine Rechnung umgewandelt. Es bleibt als Nachweis erhalten und kann nicht gelöscht werden.');
      }
      const jetzt = new Date();
      await conn.query(
        'UPDATE offers SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND company_id = ?',
        [jetzt, jetzt, z.id, companyId],
      );
      return { ok: true };
    });
  });

  app.post('/api/angebote/:clientId/status', schreibend, async (request) => {
    const clientId = clientIdAus(request);
    const status = request.body?.status;
    if (!STATUS_WAEHLBAR.includes(status)) {
      throw ungueltig('Der Status muss "entwurf", "gesendet", "angenommen" oder "abgelehnt" sein.');
    }
    const companyId = firmaId(request);
    return repo.inTransaktion(pool, async (conn) => {
      const z = await angebotLesen(conn, companyId, clientId, { sperren: true });
      if (!z || z.deleted_at) throw nichtGefunden();
      if (z.status === 'umgewandelt') throw umgewandeltGesperrt();
      await conn.query('UPDATE offers SET status = ?, version = version + 1, updated_at = ? WHERE id = ? AND company_id = ?',
        [status, new Date(), z.id, companyId]);
      return { clientId, status, version: z.version + 1 };
    });
  });

  app.get('/api/angebote/:clientId/pdf', lesend, async (request, reply) => {
    const clientId = clientIdAus(request);
    const companyId = firmaId(request);
    const z = await angebotLesen(pool, companyId, clientId);
    if (!z || z.deleted_at) throw nichtGefunden();
    const { settings } = await firmenEinstellungen(pool, companyId);
    const data = await einsetzen(pool, companyId, repo.jsonLesen(z.data), PFADE_RECHNUNG);
    const { pdf, dateiname } = await angebotPdf(data, settings);
    return reply.header('Content-Disposition', anhangKopf(dateiname)).header('Content-Length', pdf.length)
      .type('application/pdf').send(pdf);
  });

  // Vorschlag für den Versand-Dialog: Betreff und Nachricht, so wie sie ohne Änderung in der Mail stehen
  app.get('/api/angebote/:clientId/versand-vorlage', lesend, async (request) => {
    const clientId = clientIdAus(request);
    const companyId = firmaId(request);
    const z = await angebotLesen(pool, companyId, clientId);
    if (!z || z.deleted_at) throw nichtGefunden();
    const { firma, settings } = await firmenEinstellungen(pool, companyId);
    const firmenname = String(settings.company?.name || firma.name || '').replace(/[\r\n<>"]/g, ' ').trim();
    const v = {
      sprache: 'de', firma: firmenname, nummer: z.number ?? '', datum: formatDate(tag(z.issue_date)),
      gueltigBis: formatDate(tag(z.valid_until)),
      betrag: z.total_gross_cents === null ? '' : formatMoney(Number(z.total_gross_cents), z.currency),
    };
    return { betreff: angebotMail(v).subject, nachricht: angebotVorlageText(v) };
  });

  app.post('/api/angebote/:clientId/versand', versendend, async (request) => {
    const clientId = clientIdAus(request);
    const body = istObjekt(request.body) ? request.body : {};
    const an = emailPruefen(body.an);
    if (!an) throw anfragefehler(400, 'invalid_email', 'Bitte gib eine gültige E-Mail-Adresse für den Empfänger ein.');
    if (body.betreff !== undefined && body.betreff !== null && (typeof body.betreff !== 'string' || body.betreff.length > 200)) {
      throw ungueltig('Der Betreff darf höchstens 200 Zeichen haben.');
    }
    if (body.nachricht !== undefined && body.nachricht !== null && (typeof body.nachricht !== 'string' || body.nachricht.length > 5000)) {
      throw ungueltig('Die Nachricht darf höchstens 5000 Zeichen haben.');
    }
    const sprache = SPRACHEN.includes(body.sprache) ? body.sprache : 'de';
    const kopie = body.kopieAnMich === true ? emailPruefen(request.konto.user?.email) : null;
    if (!mailer) throw anfragefehler(503, 'mail_unavailable', 'Der E-Mail-Versand ist gerade nicht eingerichtet.');
    const companyId = firmaId(request);
    const userId = nutzerId(request);

    const z = await angebotLesen(pool, companyId, clientId);
    if (!z || z.deleted_at) throw nichtGefunden();
    const { firma, settings } = await firmenEinstellungen(pool, companyId);
    const data = await einsetzen(pool, companyId, repo.jsonLesen(z.data), PFADE_RECHNUNG);
    const { pdf, dateiname } = await angebotPdf(data, settings);
    const firmenname = String(settings.company?.name || firma.name || '').replace(/[\r\n<>"]/g, ' ').trim();
    const betrag = z.total_gross_cents === null ? '' : formatMoney(Number(z.total_gross_cents), z.currency);
    const mail = angebotMail({
      sprache, firma: firmenname, nummer: z.number ?? '', datum: formatDate(tag(z.issue_date)),
      gueltigBis: formatDate(tag(z.valid_until)), betrag, betreff: body.betreff ?? undefined, nachricht: body.nachricht ?? undefined,
    });
    const replyTo = emailPruefen(settings.company?.email ?? '') ?? undefined;
    const fromName = firmenname ? [...`${firmenname} über Saldwell`].slice(0, 120).join('') : undefined;

    let status = 'gesendet';
    let fehler = null;
    let messageId = null;
    try {
      const info = await mailer.send({
        to: an, cc: kopie ?? undefined, replyTo, fromName, subject: mail.subject, text: mail.text, html: mail.html,
        attachments: [{ filename: dateiname, content: pdf, contentType: 'application/pdf' }],
      });
      messageId = info?.messageId ?? null;
    } catch (err) {
      status = 'fehler';
      fehler = String(err?.message ?? err).slice(0, 500);
      request.log.warn({ err }, 'Angebot: E-Mail nicht verschickt');
    }
    const id = ulid();
    await pool.query(
      `INSERT INTO mail_sends (id, company_id, kind, offer_id, recipient, cc, subject, status, error, message_id, automatic, created_by, created_at)
       VALUES (?, ?, 'angebot', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [id, companyId, z.id, an, kopie, mail.subject, status, fehler, messageId, userId, new Date()],
    );
    if (status === 'fehler') {
      throw anfragefehler(502, 'mail_failed', 'Die E-Mail konnte nicht verschickt werden. Versuch es bitte später noch einmal.');
    }
    // Nur ein Entwurf wird zu "gesendet"; angenommene oder abgelehnte Angebote behalten ihren Status
    await pool.query(
      "UPDATE offers SET status = 'gesendet', version = version + 1, updated_at = ? WHERE id = ? AND company_id = ? AND status = 'entwurf'",
      [new Date(), z.id, companyId],
    );
    const [[neu]] = await pool.query('SELECT status, version FROM offers WHERE id = ?', [z.id]);
    return { id, status: 'gesendet', angebotStatus: neu.status, version: neu.version };
  });

  app.post('/api/angebote/:clientId/umwandeln', schreibend, async (request) => {
    const clientId = clientIdAus(request);
    return angebotUmwandeln(pool, { companyId: firmaId(request), userId: nutzerId(request), clientId });
  });
}

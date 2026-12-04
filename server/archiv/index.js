// GoBD-Archiv (Phase E, TP15 und TP16): Routen für Liste, Prüfung, Protokoll,
// Nummernkreis, Originale (PDF, XML) und Export.
// Alle Routen nur angemeldet (requireKonto) und immer auf request.konto.company.id beschränkt.
// CSRF prüft das Konto-Plugin. Der Parser für Rohdaten (PDF, XML) gilt nur in diesem Plugin.
import { requireKonto } from '../auth/guard.js';
import { anfragefehler } from '../lib/fehler.js';
import { CLIENT_ID_MUSTER } from '../daten/spalten.js';
import * as repo from '../daten/repo.js';
import * as kette from './kette.js';
import * as nummernkreis from './nummernkreis.js';
import { nachholen, pruefen } from './festschreiben.js';
import { dateiAblegen, dateiLesen, MAX_DATEI } from './dateien.js';
import { exportZip, rechnungenCsv, rechnungsZeilen, protokollCsv } from './export.js';
import { verfahrensdokuHtml, verfahrensdokuDateiname, firmaFuerDoku } from './verfahrensdoku.js';

export const ROH_TYPEN = ['application/pdf', 'application/xml', 'text/xml', 'application/octet-stream'];
const SPRACHEN = new Set(['de', 'en', 'tr']);
const PROTOKOLL_SEITE = 50;

const nichtGefunden = () => anfragefehler(404, 'not_found', 'Nicht gefunden.');
const firmaId = (request) => request.konto.company.id;
const nutzerId = (request) => request.konto.user?.id ?? null;

function clientIdAus(request) {
  const id = request.params.clientId;
  if (typeof id !== 'string' || !CLIENT_ID_MUSTER.test(id)) {
    throw anfragefehler(400, 'invalid_id', 'Die ID ist ungültig.');
  }
  return id;
}

const spracheAus = (request) => (SPRACHEN.has(request.query?.lang) ? request.query.lang : 'de');

/** Heutiges Datum in Berlin als YYYY-MM-DD. */
export function heuteBerlin(jetzt = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(jetzt);
}

/**
 * Content-Disposition: attachment mit ASCII-Ersatznamen und RFC-5987-Namen (UTF-8).
 * Beispiel: attachment; filename="Rechnung_RE-1.pdf"; filename*=UTF-8''Rechnung%20RE-1.pdf
 */
export function anhangKopf(dateiname) {
  const name = String(dateiname ?? 'datei').replace(/[\u0000-\u001f\u007f]/g, '');
  const ascii = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'datei';
  const kodiert = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${kodiert}`;
}

/** Dateiname aus dem Kopf x-dateiname (Prozent-kodiert, da Kopfzeilen nur ASCII tragen). */
function dateinameAusKopf(wert) {
  if (typeof wert !== 'string' || !wert) return undefined;
  const roh = wert.replace(/^UTF-8''/i, '');
  try { return decodeURIComponent(roh); } catch { return roh; }
}

function senden(reply, { bytes, dateiname, mime }) {
  return reply
    .header('Content-Disposition', anhangKopf(dateiname))
    .header('Content-Length', bytes.length)
    .type(mime)
    .send(bytes);
}

/** Datum als YYYY-MM-DD (DATE-Spalten kommen als Text, siehe server/db/pool.js). */
const tag = (wert) => (wert instanceof Date ? wert.toISOString().slice(0, 10) : wert ?? null);

/**
 * Firmenangaben für die Verfahrensdokumentation aus companies und settings.company
 * (Felder wie in web/js/store.js). Ohne Logo. verfahrensdoku.js liest die deutschen Namen
 * (strasse, plz, ort, land, ustId, steuernummer); die Originalfelder bleiben zusätzlich erhalten.
 */

/**
 * Abgeschlossene Rechnungen der Firma mit ihren Originalen.
 * @returns {Promise<object[]>}
 */
export async function archivListe(conn, companyId) {
  const [zeilen] = await conn.query(
    `SELECT id, client_id, number, final_number, kind, issue_date, customer_name, total_gross_cents, currency,
            finalized_at, content_sha256, source
       FROM invoices
      WHERE company_id = ? AND status = 'erstellt' AND deleted_at IS NULL
      ORDER BY finalized_at IS NULL, finalized_at DESC, id DESC`,
    [companyId],
  );
  const [dokumente] = await conn.query(
    `SELECT invoice_id, kind, filename, mime, size, sha256, created_at FROM invoice_documents
      WHERE company_id = ? ORDER BY invoice_id, FIELD(kind, 'json', 'pdf', 'xml')`,
    [companyId],
  );
  const jeRechnung = new Map();
  for (const d of dokumente) {
    if (!jeRechnung.has(d.invoice_id)) jeRechnung.set(d.invoice_id, []);
    jeRechnung.get(d.invoice_id).push({
      art: d.kind, dateiname: d.filename, mime: d.mime, size: Number(d.size), sha256: d.sha256, createdAt: repo.iso(d.created_at),
    });
  }
  return zeilen.map((z) => ({
    clientId: z.client_id,
    number: z.final_number ?? z.number,
    finalNumber: z.final_number,
    kind: z.kind,
    issueDate: tag(z.issue_date),
    customerName: z.customer_name,
    totalGrossCents: z.total_gross_cents === null ? null : Number(z.total_gross_cents),
    currency: z.currency,
    finalizedAt: repo.iso(z.finalized_at),
    source: z.source,
    sha256: z.content_sha256,
    dokumente: jeRechnung.get(z.id) ?? [],
  }));
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool, schutz?: { aktiv: boolean } }} opts
 *   schutz: Ergebnis von schutzEinrichten (für die Verfahrensdokumentation); fehlt es, gilt aktiv = false.
 */
export async function archivPlugin(app, { pool, schutz } = {}) {
  if (!pool) throw new Error('archivPlugin braucht opts.pool');
  const geschuetzt = { preHandler: requireKonto };
  const schutzAktiv = () => Boolean(schutz?.aktiv);
  // Für den Export: ohne Angabe prüft export.js selbst, ob die Trigger da sind
  const schutzFuerExport = () => (schutz ? Boolean(schutz.aktiv) : undefined);

  // Rohdaten (PDF, XML) als Buffer, nur in diesem Plugin-Kontext
  app.addContentTypeParser(ROH_TYPEN, { parseAs: 'buffer', bodyLimit: MAX_DATEI }, (request, body, done) => done(null, body));

  async function firmaMitEinstellungen(companyId) {
    const firma = await repo.firmaLesen(pool, companyId);
    if (!firma) throw nichtGefunden();
    return { firma, settings: repo.jsonLesen(firma.settings) ?? {} };
  }

  // ---------- Liste und Prüfung ----------

  app.get('/api/archiv', geschuetzt, async (request) => {
    const companyId = firmaId(request);
    await nachholen(pool, companyId); // vor Phase E abgeschlossene Rechnungen festschreiben
    return { rechnungen: await archivListe(pool, companyId) };
  });

  app.get('/api/archiv/pruefung', geschuetzt, async (request) => {
    const companyId = firmaId(request);
    await nachholen(pool, companyId);
    return pruefen(pool, companyId);
  });

  // ---------- Änderungsprotokoll ----------

  app.get('/api/archiv/protokoll', geschuetzt, async (request) => {
    const roh = request.query?.vor;
    let vorSeq;
    if (roh !== undefined && roh !== '') {
      vorSeq = Number(roh);
      if (!Number.isSafeInteger(vorSeq) || vorSeq < 1) throw anfragefehler(400, 'invalid_query', 'Der Parameter "vor" ist ungültig.');
    }
    const eintraege = await kette.liste(pool, firmaId(request), { limit: PROTOKOLL_SEITE, vorSeq });
    const weiter = eintraege.length === PROTOKOLL_SEITE ? eintraege[eintraege.length - 1].seq : null;
    return { eintraege, weiter };
  });

  // ---------- Nummernkreis ----------

  app.get('/api/archiv/luecken', geschuetzt, async (request) => ({
    luecken: await nummernkreis.luecken(pool, firmaId(request)),
  }));

  app.post('/api/archiv/luecken', { ...geschuetzt, bodyLimit: 16 * 1024 }, async (request) => {
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw anfragefehler(400, 'invalid_data', 'Die Anfrage muss ein JSON-Objekt sein.');
    }
    const companyId = firmaId(request);
    const r = await repo.inTransaktion(pool, (conn) => nummernkreis.begruenden(conn, {
      companyId, userId: nutzerId(request), serie: body.serie, seq: body.seq, grund: body.grund, jetzt: new Date(),
    }));
    return { serie: r.serie, seq: r.seq, grund: r.grund };
  });

  app.get('/api/nummern/naechste', geschuetzt, async (request) => {
    const datum = request.query?.datum ?? heuteBerlin();
    if (typeof datum !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(datum)) {
      throw anfragefehler(400, 'invalid_date', 'Bitte gib ein gültiges Datum an (JJJJ-MM-TT).');
    }
    const companyId = firmaId(request);
    const { settings } = await firmaMitEinstellungen(companyId);
    const nummer = await nummernkreis.naechsteNummer(pool, { companyId, numberFormat: settings.numberFormat ?? undefined, isoDatum: datum });
    return { nummer, datum };
  });

  // ---------- Originale (PDF, XML) ----------

  const artAus = (request, erlaubt) => {
    const art = request.params.art;
    if (!erlaubt.includes(art)) throw anfragefehler(400, 'invalid_kind', 'Die Dateiart ist ungültig. Erlaubt sind pdf und xml.');
    return art;
  };

  app.put('/api/archiv/:clientId/dateien/:art', { ...geschuetzt, bodyLimit: MAX_DATEI }, async (request) => {
    const clientId = clientIdAus(request);
    const art = artAus(request, ['pdf', 'xml']);
    const bytes = request.body;
    if (!Buffer.isBuffer(bytes)) {
      throw anfragefehler(415, 'unsupported_type', 'Schick die Datei als application/pdf oder application/xml.');
    }
    const companyId = firmaId(request);
    const ergebnis = await repo.inTransaktion(pool, (conn) => dateiAblegen(conn, {
      companyId, userId: nutzerId(request), clientId, art, bytes,
      sha256: request.headers['x-sha256'], dateiname: dateinameAusKopf(request.headers['x-dateiname']), jetzt: new Date(),
    }));
    return { ok: true, ...ergebnis };
  });

  app.get('/api/archiv/:clientId/dateien/:art', geschuetzt, async (request, reply) => {
    const clientId = clientIdAus(request);
    const art = artAus(request, ['pdf', 'xml', 'json']);
    const datei = await dateiLesen(pool, { companyId: firmaId(request), clientId, art });
    if (!datei) throw nichtGefunden();
    reply.header('x-sha256', datei.sha256);
    return senden(reply, datei);
  });

  // ---------- Export ----------

  app.get('/api/archiv/export.zip', geschuetzt, async (request, reply) => {
    const companyId = firmaId(request);
    await nachholen(pool, companyId);
    const { bytes, dateiname } = await exportZip(pool, {
      companyId, lang: spracheAus(request), jetzt: new Date(), schutzAktiv: schutzFuerExport(),
    });
    return senden(reply, { bytes, dateiname, mime: 'application/zip' });
  });

  app.get('/api/archiv/rechnungen.csv', geschuetzt, async (request, reply) => {
    const companyId = firmaId(request);
    await nachholen(pool, companyId);
    const lang = spracheAus(request);
    const csv = rechnungenCsv(await rechnungsZeilen(pool, companyId, { lang }), { lang });
    return senden(reply, { bytes: Buffer.isBuffer(csv) ? csv : Buffer.from(csv, 'utf8'), dateiname: 'rechnungen.csv', mime: 'text/csv; charset=utf-8' });
  });

  app.get('/api/archiv/protokoll.csv', geschuetzt, async (request, reply) => {
    const eintraege = await kette.liste(pool, firmaId(request), { limit: 100_000 });
    eintraege.reverse(); // älteste zuerst
    const csv = protokollCsv(eintraege, { lang: spracheAus(request) });
    return senden(reply, { bytes: Buffer.isBuffer(csv) ? csv : Buffer.from(csv, 'utf8'), dateiname: 'protokoll.csv', mime: 'text/csv; charset=utf-8' });
  });

  app.get('/api/archiv/verfahrensdokumentation', geschuetzt, async (request, reply) => {
    const lang = spracheAus(request);
    const { firma, settings } = await firmaMitEinstellungen(firmaId(request));
    const html = verfahrensdokuHtml({ firma: firmaFuerDoku(firma, settings), lang, stand: new Date(), schutzAktiv: schutzAktiv() });
    return senden(reply, { bytes: Buffer.from(html, 'utf8'), dateiname: verfahrensdokuDateiname(lang), mime: 'text/html; charset=utf-8' });
  });
}

export { firmaFuerDoku };

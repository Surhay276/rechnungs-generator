// Wiederkehrende Rechnungen (TP19): Serien anlegen, ändern, löschen und sofort eine Rechnung erzeugen.
// Den regelmäßigen Lauf macht der Job serienLauf (lauf.js) über den Zeitplan (server/plus/zeitplan.js).
// Alle Routen nur angemeldet (requireKonto), Tarif 'serien', immer auf die Firma beschränkt.
import { requireKonto } from '../auth/guard.js';
import { erstelleDrossel } from '../auth/drossel.js';
import { anfragefehler } from '../lib/fehler.js';
import { ulid, ULID_MUSTER } from '../lib/ids.js';
import { pruefeFunktion } from '../plus/tarif.js';
import * as repo from '../daten/repo.js';
import { CLIENT_ID_MUSTER, istObjekt } from '../daten/spalten.js';
import { grenzeErreicht, konflikt, nichtGefunden, ungueltig } from '../daten/rechnung-speichern.js';
import { heuteBerlin } from '../archiv/index.js';
import { isValidIsoDate } from '../../shared/dates.js';
import { emailPruefen } from '../angebote/email.js';
import { INTERVALLE, META } from './termine.js';
import { serieLesen, rechnungFuerTermin, nachVersand, empfaengerVon } from './lauf.js';

export { serienLauf, MAX_NACHHOLEN } from './lauf.js';
export { naechsterTermin, plusMonate, rechnungAusVorlage } from './termine.js';

export const MAX_SERIEN = 100;
export const LIMIT_SERIE = 1024 * 1024;
export const SCHREIB_DROSSEL = Object.freeze({ limit: 60, fensterMs: 60_000 });
export const MODI = Object.freeze(['entwurf', 'abschliessen', 'senden']);
const LAEUFE = 10;

const firmaId = (request) => request.konto.company.id;
const nutzerId = (request) => request.konto.user?.id ?? null;
const tag = (w) => (w instanceof Date ? w.toISOString().slice(0, 10) : w ?? null);

function idAus(request) {
  const id = request.params.id;
  if (typeof id !== 'string' || !ULID_MUSTER.test(id)) throw anfragefehler(400, 'invalid_id', 'Die ID ist ungültig.');
  return id;
}

/** Vorlage aus Rechnungsdaten: ohne ID, Nummer, Abschluss und eingefrorene Firmendaten. */
export function vorlageAus(data, wunschtag) {
  const { id, number, status, snapshot, lockedAt, [META]: _alt, ...rest } = structuredClone(data);
  return { ...rest, status: 'entwurf', [META]: { tag: wunschtag } };
}

/** Eingaben prüfen. teilweise = PUT (nur gesetzte Felder). */
function eingabe(body, { teilweise = false } = {}) {
  if (!istObjekt(body)) throw ungueltig('Die Anfrage muss ein JSON-Objekt sein.');
  const e = {};
  const gesetzt = (k) => body[k] !== undefined;
  if (!teilweise || gesetzt('name')) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || [...name].length > 200) throw ungueltig('Bitte gib der Serie einen Namen (höchstens 200 Zeichen).');
    e.name = name;
  }
  if (!teilweise || gesetzt('intervall')) {
    if (!Object.hasOwn(INTERVALLE, body.intervall)) throw ungueltig('Das Intervall muss "monat", "quartal" oder "jahr" sein.');
    e.intervall = body.intervall;
  }
  if (gesetzt('anzahl') || !teilweise) {
    const a = body.anzahl ?? 1;
    if (!Number.isInteger(a) || a < 1 || a > 12) throw ungueltig('Die Anzahl muss zwischen 1 und 12 liegen.');
    e.anzahl = a;
  }
  if (!teilweise || gesetzt('naechstesDatum')) {
    if (!isValidIsoDate(body.naechstesDatum)) throw ungueltig('Bitte gib ein gültiges Datum für die nächste Rechnung an.');
    e.naechstesDatum = body.naechstesDatum;
  }
  if (gesetzt('endDatum')) {
    if (body.endDatum !== null && body.endDatum !== '' && !isValidIsoDate(body.endDatum)) throw ungueltig('Das Enddatum ist ungültig.');
    e.endDatum = body.endDatum || null;
  }
  if (!teilweise || gesetzt('modus')) {
    if (!MODI.includes(body.modus)) throw ungueltig('Der Modus muss "entwurf", "abschliessen" oder "senden" sein.');
    e.modus = body.modus;
  }
  if (gesetzt('empfaenger')) {
    if (body.empfaenger === null || body.empfaenger === '') e.empfaenger = null;
    else {
      e.empfaenger = emailPruefen(body.empfaenger);
      if (!e.empfaenger) throw anfragefehler(400, 'invalid_email', 'Bitte gib eine gültige E-Mail-Adresse für den Empfänger ein.');
    }
  }
  if (gesetzt('aktiv')) {
    if (typeof body.aktiv !== 'boolean') throw ungueltig('aktiv muss true oder false sein.');
    e.aktiv = body.aktiv;
  }
  if (gesetzt('data') && body.data !== null) {
    if (!istObjekt(body.data) || !Array.isArray(body.data.items)) throw ungueltig('Die Vorlage braucht Rechnungsdaten mit Positionen.');
    e.data = body.data;
  }
  return e;
}

const kundeAus = (data) => {
  const n = typeof data?.customer?.name === 'string' ? data.customer.name.trim() : '';
  return n ? [...n].slice(0, 200).join('') : null;
};

async function laeufeFuer(conn, companyId, ids) {
  if (!ids.length) return new Map();
  const [zeilen] = await conn.query(
    `SELECT recurring_id, run_date, status, invoice_client_id, error FROM recurring_runs
      WHERE company_id = ? AND recurring_id IN (?) ORDER BY run_date DESC LIMIT 5000`,
    [companyId, ids],
  );
  const map = new Map();
  for (const z of zeilen) {
    const liste = map.get(z.recurring_id) ?? [];
    if (liste.length < LAEUFE) liste.push({ datum: tag(z.run_date), status: z.status, invoiceClientId: z.invoice_client_id, fehler: z.error });
    map.set(z.recurring_id, liste);
  }
  return map;
}

/** Antwort in camelCase. */
export function serieAntwort(z, laeufe = [], { mitDaten = false } = {}) {
  const a = {
    id: z.id,
    name: z.name,
    customerName: z.customer_name,
    intervall: z.interval_unit,
    anzahl: z.interval_count,
    naechstesDatum: tag(z.next_date),
    endDatum: tag(z.end_date),
    modus: z.mode,
    empfaenger: z.recipient,
    aktiv: Boolean(z.active),
    runCount: z.run_count,
    lastRunAt: repo.iso(z.last_run_at),
    letzterFehler: z.last_error,
    laeufe,
    version: z.version,
  };
  if (mitDaten) {
    const { [META]: _meta, ...data } = repo.jsonLesen(z.data) ?? {};
    a.data = data;
  }
  return a;
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool, versenden?: Function }} opts
 */
export async function serienPlugin(app, { pool, versenden = null, schreibDrossel = SCHREIB_DROSSEL }) {
  if (!pool) throw new Error('serienPlugin braucht opts.pool');
  const zaehler = erstelleDrossel(schreibDrossel);

  async function schutz(request) {
    await requireKonto(request);
    pruefeFunktion(request.konto.company.plan, 'serien');
  }
  async function schreibSchutz(request, reply) {
    await schutz(request);
    const k = firmaId(request);
    if (!zaehler.versuch(k)) {
      reply.header('Retry-After', String(Math.max(1, zaehler.wartezeit(k))));
      throw anfragefehler(429, 'rate_limited', 'Du speicherst gerade sehr oft. Warte bitte einen Moment.');
    }
  }
  const lesend = { preHandler: schutz };
  const schreibend = { preHandler: schreibSchutz, bodyLimit: LIMIT_SERIE };

  async function einzeln(conn, companyId, id) {
    const z = await serieLesen(conn, companyId, id);
    if (!z || z.deleted_at) throw nichtGefunden();
    const laeufe = await laeufeFuer(conn, companyId, [id]);
    return serieAntwort(z, laeufe.get(id) ?? [], { mitDaten: true });
  }

  app.get('/api/serien', lesend, async (request) => {
    const companyId = firmaId(request);
    const [zeilen] = await pool.query(
      'SELECT * FROM recurring_invoices WHERE company_id = ? AND deleted_at IS NULL ORDER BY next_date, name, id', [companyId],
    );
    const laeufe = await laeufeFuer(pool, companyId, zeilen.map((z) => z.id));
    return { serien: zeilen.map((z) => serieAntwort(z, laeufe.get(z.id) ?? [])) };
  });

  app.get('/api/serien/:id', lesend, async (request) => einzeln(pool, firmaId(request), idAus(request)));

  app.post('/api/serien', schreibend, async (request) => {
    const body = request.body;
    const e = eingabe(body);
    if (e.endDatum && e.endDatum < e.naechstesDatum) throw ungueltig('Das Enddatum liegt vor der ersten Rechnung.');
    const companyId = firmaId(request);
    const wunschtag = Number(e.naechstesDatum.slice(8, 10));
    let quelle = e.data;
    if (body.vonRechnung !== undefined) {
      if (typeof body.vonRechnung !== 'string' || !CLIENT_ID_MUSTER.test(body.vonRechnung)) {
        throw anfragefehler(400, 'invalid_id', 'Die ID der Rechnung ist ungültig.');
      }
      const r = await repo.rechnungLesen(pool, companyId, body.vonRechnung);
      if (!r || r.deleted_at) throw anfragefehler(404, 'not_found', 'Die Rechnung gibt es nicht.');
      quelle = repo.jsonLesen(r.data);
    }
    if (!istObjekt(quelle)) throw ungueltig('Gib eine Rechnung als Vorlage an.');
    const vorlage = vorlageAus(quelle, wunschtag);
    if (e.modus === 'senden' && !e.empfaenger && !emailPruefen(vorlage.customer?.email ?? '')) {
      throw anfragefehler(400, 'recipient_missing', 'Für den Versand fehlt eine E-Mail-Adresse. Trag sie bei der Serie oder beim Kunden ein.');
    }
    const id = ulid();
    await repo.inTransaktion(pool, async (conn) => {
      const firma = await repo.firmaLesen(conn, companyId, { sperren: true });
      if (!firma) throw nichtGefunden();
      const [[z]] = await conn.query('SELECT COUNT(*) AS n FROM recurring_invoices WHERE company_id = ? AND deleted_at IS NULL', [companyId]);
      if (Number(z.n) >= MAX_SERIEN) {
        throw grenzeErreicht('series_limit', firma.plan, `Du hast schon ${MAX_SERIEN} Serien angelegt.`, { grenze: MAX_SERIEN, anzahl: Number(z.n) });
      }
      await conn.query(
        `INSERT INTO recurring_invoices (id, company_id, name, customer_name, data, interval_unit, interval_count, next_date, end_date,
                                         mode, recipient, active, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        [id, companyId, e.name, kundeAus(vorlage), JSON.stringify(vorlage), e.intervall, e.anzahl, e.naechstesDatum, e.endDatum ?? null,
          e.modus, e.empfaenger ?? null, nutzerId(request), new Date(), new Date()],
      );
    });
    return einzeln(pool, companyId, id);
  });

  app.put('/api/serien/:id', schreibend, async (request) => {
    const id = idAus(request);
    const body = request.body;
    const e = eingabe(body, { teilweise: true });
    const version = body?.version;
    if (!Number.isSafeInteger(version) || version < 1) throw ungueltig('Die Version fehlt oder ist ungültig.');
    const companyId = firmaId(request);
    await repo.inTransaktion(pool, async (conn) => {
      const z = await serieLesen(conn, companyId, id, { sperren: true });
      if (!z || z.deleted_at) throw nichtGefunden();
      if (z.version !== version) throw konflikt({ serie: serieAntwort(z), version: z.version });
      const alt = repo.jsonLesen(z.data) ?? {};
      const wunschtag = e.naechstesDatum ? Number(e.naechstesDatum.slice(8, 10)) : alt[META]?.tag ?? Number(tag(z.next_date).slice(8, 10));
      const vorlage = vorlageAus(e.data ?? alt, wunschtag);
      const neu = {
        name: e.name ?? z.name,
        intervall: e.intervall ?? z.interval_unit,
        anzahl: e.anzahl ?? z.interval_count,
        naechstesDatum: e.naechstesDatum ?? tag(z.next_date),
        endDatum: e.endDatum !== undefined ? e.endDatum : tag(z.end_date),
        modus: e.modus ?? z.mode,
        empfaenger: e.empfaenger !== undefined ? e.empfaenger : z.recipient,
        aktiv: e.aktiv ?? Boolean(z.active),
      };
      if (neu.endDatum && neu.endDatum < neu.naechstesDatum && (e.endDatum !== undefined || e.naechstesDatum)) {
        throw ungueltig('Das Enddatum liegt vor der nächsten Rechnung.');
      }
      if (neu.modus === 'senden' && !neu.empfaenger && !emailPruefen(vorlage.customer?.email ?? '')) {
        throw anfragefehler(400, 'recipient_missing', 'Für den Versand fehlt eine E-Mail-Adresse. Trag sie bei der Serie oder beim Kunden ein.');
      }
      await conn.query(
        `UPDATE recurring_invoices SET name = ?, customer_name = ?, data = ?, interval_unit = ?, interval_count = ?, next_date = ?,
                end_date = ?, mode = ?, recipient = ?, active = ?, version = version + 1, updated_at = ?
          WHERE id = ? AND company_id = ? AND version = ?`,
        [neu.name, kundeAus(vorlage), JSON.stringify(vorlage), neu.intervall, neu.anzahl, neu.naechstesDatum, neu.endDatum,
          neu.modus, neu.empfaenger, neu.aktiv ? 1 : 0, new Date(), id, companyId, version],
      );
    });
    return einzeln(pool, companyId, id);
  });

  app.delete('/api/serien/:id', { preHandler: schreibSchutz }, async (request) => {
    const id = idAus(request);
    const jetzt = new Date();
    const [r] = await pool.query(
      `UPDATE recurring_invoices SET deleted_at = ?, active = 0, version = version + 1, updated_at = ?
        WHERE id = ? AND company_id = ? AND deleted_at IS NULL`,
      [jetzt, jetzt, id, firmaId(request)],
    );
    if (r.affectedRows !== 1) throw nichtGefunden();
    return { ok: true };
  });

  // Eine Rechnung sofort erzeugen: zählt als Termin heute (der Lauf überspringt den Tag dann)
  app.post('/api/serien/:id/jetzt', { preHandler: schreibSchutz }, async (request) => {
    const id = idAus(request);
    const companyId = firmaId(request);
    const jetzt = new Date();
    const heute = heuteBerlin(jetzt);
    const { serie, clientId } = await repo.inTransaktion(pool, async (conn) => {
      const firma = await repo.firmaLesen(conn, companyId, { sperren: true });
      const s = await serieLesen(conn, companyId, id, { sperren: true });
      if (!firma || !s || s.deleted_at) throw nichtGefunden();
      try {
        await conn.query(
          "INSERT INTO recurring_runs (recurring_id, run_date, company_id, status, created_at) VALUES (?, ?, ?, 'erstellt', ?)",
          [id, heute, companyId, jetzt],
        );
      } catch (err) {
        if (err?.code === 'ER_DUP_ENTRY') {
          throw anfragefehler(409, 'already_run', 'Aus dieser Serie gibt es heute schon eine Rechnung.');
        }
        throw err;
      }
      const neu = await rechnungFuerTermin(conn, { serie: s, termin: heute, firma, jetzt });
      await conn.query('UPDATE recurring_runs SET invoice_client_id = ? WHERE recurring_id = ? AND run_date = ?', [neu, id, heute]);
      await conn.query(
        'UPDATE recurring_invoices SET run_count = run_count + 1, last_run_at = ?, last_error = NULL WHERE id = ?', [jetzt, id],
      );
      return { serie: s, clientId: neu };
    });
    let versandFehler = null;
    if (serie.mode === 'senden') {
      versandFehler = await nachVersand(pool, { serie, termin: heute, clientId, versenden, log: request.log });
    }
    return {
      invoiceClientId: clientId,
      status: serie.mode === 'entwurf' ? 'entwurf' : 'erstellt',
      versendet: serie.mode === 'senden' && !versandFehler,
      empfaenger: serie.mode === 'senden' ? empfaengerVon(serie) : null,
      versandFehler,
    };
  });
}

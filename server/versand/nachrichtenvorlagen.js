// Nachrichtenvorlagen für den Rechnungsversand (wie Qonto): Betreff und Text speichern und beim
// Versand auswählen. Gespeichert wird mit Platzhaltern ({nummer}, {kunde}, {betrag}, {faellig}, {firma}),
// ersetzt werden sie erst im Browser (konto/js/nachrichtenvorlagen-logik.js).
// Alle Routen nur angemeldet (requireKonto), Tarif 'versand', immer auf die aktive Firma beschränkt.
// Steuerberater (accountant) dürfen nur lesen: der Rollen-Hook der App sperrt schreibende Anfragen,
// requireSchreiben prüft es hier noch einmal (auch wenn das Plugin allein registriert ist).
import { requireKonto } from '../auth/guard.js';
import { erstelleDrossel } from '../auth/drossel.js';
import { anfragefehler } from '../lib/fehler.js';
import { ulid, ULID_MUSTER } from '../lib/ids.js';
import { pruefeFunktion } from '../plus/tarif.js';
import { requireSchreiben } from '../firmen/rollen.js';
import { inTransaktion, firmaLesen, iso } from '../daten/repo.js';

export const MAX_VORLAGEN = 20;
export const MAX_NAME = 60;
export const MAX_BETREFF = 200;
export const MAX_TEXT = 5000;
export const SCHREIB_DROSSEL = Object.freeze({ limit: 60, fensterMs: 60_000 });

const ungueltig = (code, meldung) => anfragefehler(400, code, meldung);
const nichtGefunden = () => anfragefehler(404, 'not_found', 'Die Vorlage gibt es nicht.');
const laenge = (s) => [...s].length;

function nameAus(wert) {
  const n = typeof wert === 'string' ? wert.trim().replace(/\s+/g, ' ') : '';
  if (!n) throw ungueltig('invalid_name', 'Bitte gib der Vorlage einen Namen.');
  if (laenge(n) > MAX_NAME) throw ungueltig('invalid_name', `Der Name ist zu lang (höchstens ${MAX_NAME} Zeichen).`);
  if (/[\u0000-\u001f\u007f]/.test(n)) throw ungueltig('invalid_name', 'Der Name enthält ungültige Zeichen.');
  return n;
}

function betreffAus(wert) {
  if (wert === undefined || wert === null) return '';
  if (typeof wert !== 'string') throw ungueltig('invalid_subject', 'Der Betreff muss ein Text sein.');
  const b = wert.trim();
  if (/[\u0000-\u001f\u007f\u2028\u2029]/.test(b)) throw ungueltig('invalid_subject', 'Der Betreff darf keine Zeilenumbrüche enthalten.');
  if (laenge(b) > MAX_BETREFF) throw ungueltig('invalid_subject', `Der Betreff ist zu lang (höchstens ${MAX_BETREFF} Zeichen).`);
  return b;
}

function textAus(wert) {
  if (wert === undefined || wert === null) return '';
  if (typeof wert !== 'string') throw ungueltig('invalid_message', 'Die Nachricht muss ein Text sein.');
  const t = wert.replace(/\r\n?/g, '\n').trim();
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(t)) throw ungueltig('invalid_message', 'Die Nachricht enthält ungültige Zeichen.');
  if (laenge(t) > MAX_TEXT) throw ungueltig('invalid_message', `Die Nachricht ist zu lang (höchstens ${MAX_TEXT} Zeichen).`);
  return t;
}

/** Eingabe prüfen. teilweise = PUT (nur gesetzte Felder). */
export function vorlageEingabe(body, { teilweise = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw ungueltig('invalid_data', 'Die Anfrage muss ein JSON-Objekt sein.');
  const e = {};
  if (!teilweise || body.name !== undefined) e.name = nameAus(body.name);
  if (!teilweise || body.betreff !== undefined) e.betreff = betreffAus(body.betreff);
  if (!teilweise || body.nachricht !== undefined) e.nachricht = textAus(body.nachricht);
  if (!teilweise && !e.betreff && !e.nachricht) throw ungueltig('empty_template', 'Die Vorlage braucht einen Betreff oder eine Nachricht.');
  return e;
}

const antwort = (z) => ({
  id: z.id, name: z.name, betreff: z.subject, nachricht: z.body,
  angelegtAm: iso(z.created_at), aktualisiertAm: iso(z.updated_at),
});

const doppelt = () => anfragefehler(409, 'name_taken', 'Eine Vorlage mit diesem Namen gibt es schon.');

/**
 * Fastify-Plugin: GET/POST /api/versand/vorlagen, PUT/DELETE /api/versand/vorlagen/:id.
 * @param opts.pool
 * @param opts.schreibDrossel optional { limit, fensterMs }
 */
export async function nachrichtenvorlagenPlugin(app, { pool, schreibDrossel = SCHREIB_DROSSEL } = {}) {
  if (!pool) throw new Error('nachrichtenvorlagenPlugin braucht opts.pool');
  const zaehler = erstelleDrossel(schreibDrossel);
  const firmaId = (request) => request.konto.company.id;

  function idAus(request) {
    const id = request.params.id;
    if (typeof id !== 'string' || !ULID_MUSTER.test(id)) throw ungueltig('invalid_id', 'Die ID ist ungültig.');
    return id;
  }

  async function schutz(request) {
    await requireKonto(request);
    pruefeFunktion(request.konto.company.plan, 'versand');
  }
  async function schreibSchutz(request, reply) {
    await schutz(request);
    await requireSchreiben(request);
    const k = firmaId(request);
    if (!zaehler.versuch(k)) {
      reply.header('Retry-After', String(Math.max(1, zaehler.wartezeit(k))));
      throw anfragefehler(429, 'rate_limited', 'Du speicherst gerade sehr oft. Warte bitte einen Moment.');
    }
  }
  const schreibend = { preHandler: schreibSchutz, bodyLimit: 32 * 1024 };

  const lesen = async (conn, companyId, id) => {
    const [[z]] = await conn.query('SELECT * FROM message_templates WHERE id = ? AND company_id = ?', [id, companyId]);
    return z ?? null;
  };

  app.get('/api/versand/vorlagen', { preHandler: schutz }, async (request) => {
    const [zeilen] = await pool.query(
      'SELECT * FROM message_templates WHERE company_id = ? ORDER BY name, id', [firmaId(request)],
    );
    return { vorlagen: zeilen.map(antwort), max: MAX_VORLAGEN };
  });

  app.post('/api/versand/vorlagen', schreibend, async (request, reply) => {
    const e = vorlageEingabe(request.body);
    const companyId = firmaId(request);
    const id = ulid();
    const jetzt = new Date();
    await inTransaktion(pool, async (conn) => {
      // Firma sperren, damit zwei gleichzeitige Anfragen die Grenze nicht überschreiten
      if (!(await firmaLesen(conn, companyId, { sperren: true }))) throw anfragefehler(404, 'not_found', 'Nicht gefunden.');
      const [[z]] = await conn.query('SELECT COUNT(*) AS n FROM message_templates WHERE company_id = ?', [companyId]);
      if (Number(z.n) >= MAX_VORLAGEN) {
        throw anfragefehler(409, 'limit_reached', `Du hast schon ${MAX_VORLAGEN} Vorlagen. Lösch eine, um eine neue zu speichern.`,
          { grenze: MAX_VORLAGEN, anzahl: Number(z.n) });
      }
      try {
        await conn.query(
          `INSERT INTO message_templates (id, company_id, name, subject, body, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, companyId, e.name, e.betreff, e.nachricht, request.konto.user?.id ?? null, jetzt, jetzt],
        );
      } catch (err) {
        if (err?.code === 'ER_DUP_ENTRY') throw doppelt();
        throw err;
      }
    });
    reply.code(201);
    return { vorlage: antwort(await lesen(pool, companyId, id)) };
  });

  app.put('/api/versand/vorlagen/:id', schreibend, async (request) => {
    const id = idAus(request);
    const e = vorlageEingabe(request.body, { teilweise: true });
    const companyId = firmaId(request);
    const alt = await lesen(pool, companyId, id);
    if (!alt) throw nichtGefunden();
    const neu = {
      name: e.name ?? alt.name,
      betreff: e.betreff ?? alt.subject,
      nachricht: e.nachricht ?? alt.body,
    };
    if (!neu.betreff && !neu.nachricht) throw ungueltig('empty_template', 'Die Vorlage braucht einen Betreff oder eine Nachricht.');
    try {
      const [r] = await pool.query(
        'UPDATE message_templates SET name = ?, subject = ?, body = ?, updated_at = ? WHERE id = ? AND company_id = ?',
        [neu.name, neu.betreff, neu.nachricht, new Date(), id, companyId],
      );
      if (r.affectedRows !== 1) throw nichtGefunden();
    } catch (err) {
      if (err?.code === 'ER_DUP_ENTRY') throw doppelt();
      throw err;
    }
    return { vorlage: antwort(await lesen(pool, companyId, id)) };
  });

  app.delete('/api/versand/vorlagen/:id', { preHandler: schreibSchutz }, async (request) => {
    const id = idAus(request);
    const [r] = await pool.query('DELETE FROM message_templates WHERE id = ? AND company_id = ?', [id, firmaId(request)]);
    if (r.affectedRows !== 1) throw nichtGefunden();
    return { ok: true };
  });
}
